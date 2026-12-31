import { admitProjectOcrEvidence, reconcileWorkspaceOcrEvidence } from "./ocr-evidence.js";
import { loadJSZip } from "./browser-deps.js";
import { uid } from "./util.js";
import { distrustImportedCleanupReview } from "./cleanup-review.js";
import {
  createState,
  archiveDecodeBudget,
  decodeArchiveImage,
  exportProject as exportLegacyProject,
  preflightProjectExportPages,
  importProject as importLegacyProject,
  restore as restoreLegacyProject,
} from "./project.js";
import {
  assertUniqueWorkspacePageIds,
  hydrateProject,
  migrateLegacyProject,
  projectAssets,
  projectMetadata,
  projectSummary,
  withLegacyPendingExportIds,
} from "./workspace-model.js";
import { uiTextIn, uiTemplate } from "./ui-locale.js";

const DB_NAME = "manga-translator-v2";
// Version 2 is also a compatibility gate: older editors open version 1 and
// must not hydrate or export a workspace that may contain pending cleanup
// candidates without the review obligation.
const DB_VERSION = 2;
const WORKSPACE_FORMAT_VERSION = 3;
const STORE_META = "meta";
const STORE_PROJECTS = "projects";
const STORE_ASSETS = "assets";
const LAST_PROJECT = "lastProjectId";

let dbPromise = null;
const revisions = new WeakMap();
const assetSignatures = new WeakMap();
let writeTail = Promise.resolve();

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_ASSETS)) {
        const assets = db.createObjectStore(STORE_ASSETS, { keyPath: "key" });
        assets.createIndex("projectId", "projectId", { unique: false });
      }
    };
    request.onblocked = () => {
      globalThis.dispatchEvent?.(new CustomEvent("workspace-upgrade-blocked"));
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function nextRevision() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function writeProject(project) {
  // Validate before touching storage, then again after the async open in
  // case a caller changed the project while the DB was being opened.
  assertUniqueWorkspacePageIds(project.chapters);
  const db = await openDB();
  assertUniqueWorkspacePageIds(project.chapters);
  const expected = revisions.get(project) ?? null;
  const revision = nextRevision();
  const updatedAt = new Date().toISOString();
  const stored = structuredClone({ ...projectMetadata(project), updatedAt, revision });
  const assets = projectAssets(project);
  const pagesById = new Map(project.chapters.flatMap((chapter) => chapter.pages).map((page) => [page.id, page]));
  const changedAssets = assets.filter((asset) => {
    const page = pagesById.get(asset.pageId);
    const previous = assetSignatures.get(page);
    return !previous || previous.imageBlob !== asset.imageBlob || previous.cleanBlob !== asset.cleanBlob
      || previous.thumb !== asset.thumb;
  });
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_META, STORE_PROJECTS, STORE_ASSETS], "readwrite");
    let failure = null;
    tx.onerror = () => { failure ??= tx.error; };
    tx.onabort = () => reject(failure ?? tx.error ?? new Error(uiTextIn(null, "khong-luu-duoc-project-3")));
    tx.oncomplete = () => {
      revisions.set(project, revision);
      for (const asset of changedAssets) {
        const page = pagesById.get(asset.pageId);
        if (page) assetSignatures.set(page, {
          imageBlob: asset.imageBlob,
          cleanBlob: asset.cleanBlob,
          thumb: asset.thumb,
        });
      }
      project.updatedAt = updatedAt;
      resolve(project);
    };
    try {
      const meta = tx.objectStore(STORE_META);
      const projects = tx.objectStore(STORE_PROJECTS);
      const assetStore = tx.objectStore(STORE_ASSETS);
      const currentRequest = projects.get(project.id);
      currentRequest.onerror = () => {
        failure ??= currentRequest.error;
        tx.abort();
      };
      currentRequest.onsuccess = () => {
        try {
          const actual = currentRequest.result?.revision ?? null;
          if (actual !== expected) {
            failure = new DOMException(
              uiTextIn(null, "ban-luu-da-thay-doi-o-tab-khac-hoac-chua-doc-duo-2"),
              "ProjectRevisionConflict",
            );
            tx.abort();
            return;
          }
          const keysRequest = assetStore.index("projectId").getAllKeys(IDBKeyRange.only(project.id));
          keysRequest.onerror = () => {
            failure ??= keysRequest.error;
            tx.abort();
          };
          keysRequest.onsuccess = () => {
            try {
              const keep = new Set(assets.map((asset) => asset.key));
              for (const key of keysRequest.result) {
                if (!keep.has(key)) assetStore.delete(key);
              }
              for (const asset of changedAssets) assetStore.put(asset);
              projects.put(stored);
              meta.put(project.id, LAST_PROJECT);
            } catch (err) {
              failure ??= err;
              tx.abort();
            }
          };
        } catch (err) {
          failure ??= err;
          tx.abort();
        }
      };
    } catch (err) {
      failure ??= err;
      try { tx.abort(); } catch { /* already aborted */ }
    }
  });
}

/** Lưu một project và toàn bộ ảnh của nó; tuần tự hóa các lần ghi trong tab. */
export function persistProject(project) {
  const pending = writeTail.then(() => writeProject(project));
  writeTail = pending.catch(() => {});
  return pending;
}

export async function loadProjectById(id) {
  if (!id) return null;
  const db = await openDB();
  const tx = db.transaction([STORE_PROJECTS, STORE_ASSETS], "readonly");
  const projects = tx.objectStore(STORE_PROJECTS);
  const assets = tx.objectStore(STORE_ASSETS);
  const [stored, records] = await Promise.all([
    requestResult(projects.get(id)),
    requestResult(assets.index("projectId").getAll(IDBKeyRange.only(id))),
  ]);
  if (!stored) return null;
  // An older app may already have collapsed two originals to one key.
  // Do not silently show the surviving bytes as both originals.
  assertUniqueWorkspacePageIds(stored.chapters || []);
  const project = hydrateProject(stored, records);
  project.sourceKey = stored.sourceKey || project.sourceKey;
  const assetsByPage = new Map(records.map((record) => [record.pageId, record]));
  for (const chapter of project.chapters) {
    for (const page of chapter.pages) {
      if (page.pending || !page.imageBlob) continue;
      const asset = assetsByPage.get(page.id);
      assetSignatures.set(page, {
        imageBlob: asset?.imageBlob || page.imageBlob,
        cleanBlob: asset?.cleanBlob || null,
        thumb: asset?.thumb || null,
      });
    }
  }
  revisions.set(project, stored.revision ?? null);
  await admitProjectOcrEvidence(project);
  return project;
}

export async function listProjectSummaries() {
  const db = await openDB();
  const tx = db.transaction(STORE_PROJECTS, "readonly");
  const rows = await requestResult(tx.objectStore(STORE_PROJECTS).getAll());
  return rows.map((row) => projectSummary(row))
    .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
}

export async function setLastProjectId(id) {
  const db = await openDB();
  const tx = db.transaction(STORE_META, "readwrite");
  if (id) tx.objectStore(STORE_META).put(id, LAST_PROJECT);
  else tx.objectStore(STORE_META).delete(LAST_PROJECT);
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function restoreWorkspace() {
  const db = await openDB();
  const tx = db.transaction([STORE_META, STORE_PROJECTS], "readonly");
  const [lastId, projects] = await Promise.all([
    requestResult(tx.objectStore(STORE_META).get(LAST_PROJECT)),
    requestResult(tx.objectStore(STORE_PROJECTS).getAllKeys()),
  ]);
  if (projects.length) {
    const id = lastId && projects.includes(lastId) ? lastId : projects.at(-1);
    return loadProjectById(id);
  }

  // Lần đầu nâng cấp: chuyển project phẳng của bản cũ sang project một chương.
  let legacy = null;
  try {
    legacy = await restoreLegacyProject();
  } catch (err) {
    console.warn(uiTextIn(null, "khong-doc-duoc-project-phien-ban-cu"), err);
  }
  if (!legacy) return null;
  const migrated = migrateLegacyProject(legacy);
  await persistProject(migrated);
  return migrated;
}

export async function deleteProjectById(id) {
  const db = await openDB();
  const tx = db.transaction([STORE_META, STORE_PROJECTS, STORE_ASSETS], "readwrite");
  const projects = tx.objectStore(STORE_PROJECTS);
  const assets = tx.objectStore(STORE_ASSETS);
  const meta = tx.objectStore(STORE_META);
  const current = await requestResult(projects.get(id));
  if (!current) return false;
  const keys = await requestResult(assets.index("projectId").getAllKeys(IDBKeyRange.only(id)));
  for (const key of keys) assets.delete(key);
  projects.delete(id);
  const lastId = await requestResult(meta.get(LAST_PROJECT));
  if (lastId === id) {
    const remaining = (await requestResult(projects.getAll())).filter((row) => row.id !== id);
    remaining.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    if (remaining[0]) meta.put(remaining[0].id, LAST_PROJECT);
    else meta.delete(LAST_PROJECT);
  }
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return true;
}

async function archiveFormat(file) {
  const zip = await (await loadJSZip()).loadAsync(file);
  const metaFile = zip.file("project.json");
  if (!metaFile) throw new Error(uiTextIn(null, "file-project-khong-hop-le-thieu-project-json-2"));
  return JSON.parse(await metaFile.async("string"));
}

/**
 * Sao lưu toàn bộ project. Mỗi chương dùng lại định dạng kiểm tra ảnh của v1,
 * bọc trong một kho lưu v2 để vẫn đọc được project cũ mà không nới lỏng kiểm tra.
 */
async function validateWorkspaceExportRasters(chapters) {
  if (typeof document === "undefined" || typeof Image === "undefined") return;
  for (const [chapterIndex, chapter] of chapters.entries()) {
    const decodeWithinBudget = archiveDecodeBudget(decodeArchiveImage);
    for (const [pageIndex, page] of chapter.entries()) {
      if (!page.cleanBlob) continue;
      const hasPendingReview = (page.regions || []).some((region) =>
        region.cleanupReview?.status === "pending");
      if (!hasPendingReview) continue;
      let cleanSize;
      try {
        cleanSize = await decodeWithinBudget(page.cleanBlob);
      } catch (err) {
        if (err?.name === "TimeoutError") continue;
        throw new Error(uiTemplate("nen-da-xoa-cua-trang-0-o-chuong-1-khong-doc-duoc", undefined, pageIndex + 1, chapterIndex + 1));
      }
      let width = page.width, height = page.height;
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)) {
        try {
          const originalSize = await decodeWithinBudget(page.imageBlob);
          width = originalSize.width; height = originalSize.height;
        } catch (err) {
          if (err?.name !== "TimeoutError") {
            throw new Error(uiTemplate("anh-goc-cua-trang-0-o-chuong-1-khong-doc-duoc-ch", undefined, pageIndex + 1, chapterIndex + 1));
          }
        }
      }
      if (![cleanSize?.width, cleanSize?.height].every((value) => Number.isSafeInteger(value) && value > 0) ||
          (Number.isSafeInteger(width) && cleanSize.width !== width) ||
          (Number.isSafeInteger(height) && cleanSize.height !== height)) {
        throw new Error(uiTemplate("nen-da-xoa-cua-trang-0-o-chuong-1-co-kich-thuoc-", undefined, pageIndex + 1, chapterIndex + 1));
      }
    }
  }
}

export async function exportWorkspaceProject(project) {
  // Check every chapter before allocating a ZIP or serializing chapter 1.
  const chapters = withLegacyPendingExportIds(project.chapters);
  const meta = structuredClone(projectMetadata({ ...project, chapters }));
  const readyChapters = chapters.map((chapter, index) =>
    preflightProjectExportPages(chapter.pages, { chapter: index + 1, allowPending: true, ocrSettings: meta.settings }));
  await validateWorkspaceExportRasters(readyChapters);
  const JSZip = await loadJSZip();
  const zip = new JSZip();
  for (const [index, chapter] of meta.chapters.entries()) {
    const pages = readyChapters[index];
    if (pages.length) {
      const legacy = createState();
      legacy.name = chapter.title || meta.name || "";
      legacy.settings.ocrMode = meta.settings?.ocrMode ?? "region";
      legacy.settings.ocrLang = meta.settings?.ocrLang ?? "jpn";
      for (const metaPage of meta.chapters[index].pages) delete metaPage.reviewCleanFile;
      legacy.pages = pages.map((page, pageIndex) => {
        const hasPendingReview = (page.regions || []).some((region) =>
          region.cleanupReview?.status === "pending");
        const hasKeptReview = (page.regions || []).some((region) =>
          region.cleanupReview?.status === "kept");
        if (!hasPendingReview && !hasKeptReview) return page;
        const manifestPage = meta.chapters[index].pages.find((item) => item.id === page.id);
        if (!manifestPage) throw new Error(uiTextIn(null, "khong-tim-thay-trang-trong-manifest-cua-project"));
        for (const region of manifestPage.regions || []) {
          const mode = region.style?.eraseMode;
          region.style = {
            ...region.style,
            eraseMode: ["text", "bubble", "none"].includes(mode) ? mode : "text",
          };
        }
        if (hasPendingReview && page.cleanBlob) {
          const cleanFile = `review-clean/${String(index + 1).padStart(4, "0")}-${String(pageIndex + 1).padStart(4, "0")}.png`;
          zip.file(cleanFile, page.cleanBlob);
          manifestPage.reviewCleanFile = cleanFile;
        }
        const safe = {
          ...page,
          ...(hasPendingReview ? { cleanBlob: null } : {}),
          regions: (page.regions || []).map((region) => {
            // These are already detached, bound preflight snapshot regions.
            region.style = { ...region.style, eraseMode: "none" };
            return region;
          }),
        };
        delete safe.cleanManualStrokes;
        return safe;
      });
      legacy.activeId = chapter.activePageId || pages[0].id;
      const blob = await exportLegacyProject(legacy);
      zip.file(`chapters/${String(index + 1).padStart(4, "0")}.mtproj`, blob);
    }
    meta.chapters[index].chapterFile = pages.length
      ? `chapters/${String(index + 1).padStart(4, "0")}.mtproj`
      : null;
  }
  zip.file("project.json", JSON.stringify({
    ...meta,
    version: WORKSPACE_FORMAT_VERSION,
    app: "manga-translator",
    // A version-1 standalone reader treats non-v2 workspaces as legacy
    // projects. This non-array sentinel makes that reader reject v3 instead
    // of reporting a successful open with zero pages.
    pages: { workspaceFormat: WORKSPACE_FORMAT_VERSION },
  }, null, 2));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

export async function importWorkspaceProject(file, decodeImage, options = {}) {
  const data = await archiveFormat(file);
  if (data?.version !== 2 && data?.version !== 3) {
    const legacy = await importLegacyProject(file, decodeImage, options);
    const migrated = distrustImportedCleanupReview(migrateLegacyProject(legacy));
    await admitProjectOcrEvidence(migrated);
    return migrated;
  }
  if (!Array.isArray(data.chapters)) throw new Error(uiTextIn(null, "du-lieu-project-khong-hop-le-4"));
  // A ZIP can carry same-ID pages in separate nested archives safely. The
  // editor opts in to local-storage admission before it checkpoints its
  // currently open project or decompresses any nested chapter images.
  if (options.forLocalStorage === true) assertUniqueWorkspacePageIds(data.chapters);
  const zip = await (await loadJSZip()).loadAsync(file);
  const candidate = hydrateProject(data, []);
  candidate.id = uid("project");
  candidate.sourceKey = `local:${candidate.id}`;
  const recoveryWarnings = [];
  const deferredRecovery = [];
  const markRecoveryMissing = (chapterIndex, pageIndex, page) => {
    page.cleanupReviewRecoveryMissing = true;
    page.cleanupReviewRecoveryOmitted = true;
    delete page.cleanupReviewRecoveryDeferred;
    recoveryWarnings.push(uiTemplate("chuong-0-trang-1-chua-khoi-phuc-duoc-nen-da-xoa-", undefined, chapterIndex + 1, pageIndex + 1));
  };
  const markRecoveryDeferred = (chapterIndex, pageIndex, page) => {
    page.cleanupReviewRecoveryDeferred = true;
    page.cleanupReviewRecoveryOmitted = true;
    recoveryWarnings.push(uiTemplate("chuong-0-trang-1-nen-da-xoa-chua-duoc-khoi-phuc-", undefined, chapterIndex + 1, pageIndex + 1));
  };
  for (const [index, chapter] of candidate.chapters.entries()) {
    const chapterDecodeBudget = archiveDecodeBudget(decodeImage ?? decodeArchiveImage);
    const chapterFile = data.chapters[index]?.chapterFile;
    let imported = [];
    if (chapterFile) {
      const entry = zip.file(chapterFile);
      if (!entry) throw new Error(uiTemplate("thieu-du-lieu-cua-chuong-0", undefined, index + 1));
      const blob = await entry.async("blob");
      const result = await importLegacyProject(blob, decodeImage, {
        ...options,
        decodeBudget: chapterDecodeBudget,
      });
      imported = result.pages;
    }
    const byId = new Map(imported.map((page) => [page.id, page]));
    chapter.pages = chapter.pages.map((page) => {
      if (page.pending) return page;
      const found = byId.get(page.id);
      if (!found) throw new Error(uiTemplate("thieu-anh-goc-cua-chuong-0", undefined, index + 1));
      const merged = { ...page, ...found, pending: false };
      const protectedOuter = (page.regions || []).filter((region) =>
        region.cleanupReview?.status === "pending" || region.cleanupReview?.status === "kept");
      if (protectedOuter.length) {
        const outerById = new Map((page.regions || []).map((region) => [region.id, region]));
        merged.regions = (found.regions || []).map((region) => {
          const outer = outerById.get(region.id);
          if (!outer) return region;
          let eraseMode = region.style.eraseMode;
          if (outer.style && Object.hasOwn(outer.style, "eraseMode")) {
            if (!["text", "bubble", "none"].includes(outer.style.eraseMode)) {
              throw new Error(uiTextIn(null, "che-do-xoa-chu-trong-project-khong-hop-le"));
            }
            eraseMode = outer.style.eraseMode;
          }
          return { ...region, style: { ...region.style, eraseMode } };
        });
      }
      reconcileWorkspaceOcrEvidence(merged.regions, page.regions);
      return merged;
    });
    const recoveryPages = data.chapters[index]?.pages || [];
    for (const [pageIndex, page] of chapter.pages.entries()) {
      const reviewCleanFile = recoveryPages[pageIndex]?.reviewCleanFile;
      delete page.reviewCleanFile;
      if (!reviewCleanFile) continue;
      const pendingReview = (page.regions || []).some((region) =>
        region.cleanupReview?.status === "pending");
      if (!pendingReview) {
        throw new Error(uiTemplate("du-lieu-nen-da-xoa-cua-trang-0-o-chuong-1-khong-", undefined, pageIndex + 1, index + 1));
      }
      const entry = zip.file(reviewCleanFile);
      if (!entry) throw new Error(uiTemplate("thieu-du-lieu-nen-da-xoa-cua-trang-0-o-chuong-1", undefined, pageIndex + 1, index + 1));
      // Capture provenance before deferral can set the public omission flag.
      const hadHistoricalOmission = page.cleanupReviewRecoveryOmitted === true;
      if (chapterDecodeBudget.remaining <= 0) {
        deferredRecovery.push({ index, pageIndex, page, entry, hadHistoricalOmission });
        continue;
      }
      const bytes = await entry.async("uint8array");
      const blob = new Blob([bytes], { type: "image/png" });
      try {
        const size = await chapterDecodeBudget(blob);
        if (![size?.width, size?.height].every((value) => Number.isSafeInteger(value) && value > 0) ||
            size.width !== page.width || size.height !== page.height) {
          throw new Error("Invalid decoded image dimensions");
        }
      } catch (err) {
        if (err?.name === "TimeoutError") {
          if (err.unattempted || err.shortened) {
            deferredRecovery.push({ index, pageIndex, page, entry, hadHistoricalOmission });
          } else {
            markRecoveryMissing(index, pageIndex, page);
          }
          continue;
        }
        throw new Error(uiTemplate("anh-nen-da-xoa-cua-trang-0-o-chuong-1-khong-doc-", undefined, pageIndex + 1, index + 1));
      }
      page.cleanBlob = blob;
      delete page.cleanupReviewRecoveryMissing;
      delete page.cleanupReviewRecoveryDeferred;
    }
  }
  if (deferredRecovery.length) {
    const retryBudget = archiveDecodeBudget(decodeImage ?? decodeArchiveImage, {
      total: 20_000, perImage: 20_000,
    });
    for (const deferred of deferredRecovery) {
      const { index: chapterIndex, pageIndex, page, entry } = deferred;
      if (retryBudget.remaining <= 0) {
        markRecoveryDeferred(chapterIndex, pageIndex, page);
        continue;
      }
      let blob = deferred.blob;
      try {
        if (!blob) {
          const bytes = await entry.async("uint8array");
          blob = new Blob([bytes], { type: "image/png" });
        }
        const size = await retryBudget(blob);
        if (![size?.width, size?.height].every((value) => Number.isSafeInteger(value) && value > 0) ||
            size.width !== page.width || size.height !== page.height) {
          throw new Error("Invalid decoded image dimensions");
        }
      } catch (err) {
        if (err?.name === "TimeoutError") {
          if (err.unattempted || err.shortened) markRecoveryDeferred(chapterIndex, pageIndex, page);
          else markRecoveryMissing(chapterIndex, pageIndex, page);
          continue;
        }
        throw new Error(uiTemplate("anh-nen-da-xoa-cua-trang-0-o-chuong-1-khong-doc--2", undefined, pageIndex + 1, chapterIndex + 1));
      }
      page.cleanBlob = blob;
      delete page.cleanupReviewRecoveryMissing;
      delete page.cleanupReviewRecoveryDeferred;
    }
  }
  const result = distrustImportedCleanupReview(candidate);
  await admitProjectOcrEvidence(result);
  Object.defineProperty(result, "importWarnings", { value: recoveryWarnings, enumerable: false });
  Object.defineProperty(result, "deferredRecovery", {
    value: deferredRecovery
      .filter(({ page }) => page.cleanupReviewRecoveryDeferred)
      .map(({ index, pageIndex, page, entry, hadHistoricalOmission }) => ({
        chapterIndex: index, pageIndex, pageId: page.id, entry, hadHistoricalOmission,
      })),
    enumerable: false,
  });
  return result;
}
