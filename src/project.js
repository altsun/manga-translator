import { snapshotOcrRegions, admitPageOcrEvidence, admitProjectOcrEvidence } from "./ocr-evidence.js";
import { loadJSZip } from "./browser-deps.js";
import { uid, loadImage, normalizeToolsPosition, normalizeHexColor } from "./util.js";
import { makeThumb } from "./render.js";
import { defaultStyle, rectangleDimensions, validTranslationPosition } from "./regions.js";
import { normalizeKeepOriginal } from "./page-policy.js";
import { defaultTranslationProfile, normalizeTranslationProfile } from "./translation-profile.js";
import {
  migrateRegionTypographyPolicy,
  normalizeTypographyMetadata,
} from "./typography-policy.js";
import { uiTextIn, uiTemplate } from "./ui-locale.js";

const DB_NAME = "manga-translator";
const DB_VERSION = 1;
const STORE_PAGES = "pages";
const STORE_META = "meta";

export function createState() {
  return {
    name: "",
    pages: [],
    activeId: null,
    glossary: [],
    tm: [],
    styles: [],
    palette: [],
    translationProfile: defaultTranslationProfile(),
    profileHistory: [],
    settings: { ocrLang: "jpn", ocrMode: "region", threshold: 0.4, transDir: "en-vi", transProvider: "gemini", geminiModel: "gemini-3.1-flash-lite", geminiLimits: { rpm: 15, tpm: 250000, rpd: 500 }, useTM: true, autoFont: true, webgpu: true, toolsPos: "center", style: defaultStyle(24) },
    display: { scale: 1, fit: true, showBoxes: true, compare: true, filter: null },
  };
}

export function normalizeStoredStyle(style, size) {
  const defaults = defaultStyle(size);
  if (!style || typeof style !== "object" || Array.isArray(style)) return defaults;
  const normalized = {
    ...defaults,
    ...Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined)),
    autoUppercase: typeof style.autoUppercase === "boolean"
      ? style.autoUppercase
      : style.textTransform == null || style.textTransform === "none",
  };
  normalizeTypographyMetadata(normalized);
  if (typeof style.styleMatchSource !== "string") delete normalized.styleMatchSource;
  return normalized;
}

let dbPromise = null;
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PAGES)) db.createObjectStore(STORE_PAGES, { keyPath: "id" });
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let savedRevision;
let writeTail = Promise.resolve();

export function persist(state) {
  const pending = writeTail.then(() => writeProject(state));
  writeTail = pending.catch(() => {});
  return pending;
}

async function writeProject(state) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction([STORE_PAGES, STORE_META], "readwrite");
    const pages = t.objectStore(STORE_PAGES);
    const meta = t.objectStore(STORE_META);
    let requestError;
    let nextRevision;
    const versionReq = meta.get("state");
    versionReq.onsuccess = () => {
      const actualRevision = versionReq.result?.revision ?? null;
      if (actualRevision !== savedRevision) {
        requestError = new DOMException(
          uiTextIn(null, "ban-luu-da-thay-doi-o-tab-khac-hoac-chua-doc-duo"),
          "ProjectRevisionConflict",
        );
        t.abort();
        return;
      }
      // getRandomValues is also available when the editor is served over HTTP on a LAN.
      nextRevision = Array.from(crypto.getRandomValues(new Uint8Array(16)),
        (byte) => byte.toString(16).padStart(2, "0")).join("");
      const keysReq = pages.getAllKeys();
      keysReq.onsuccess = () => {
        const ids = new Set(state.pages.map((p) => p.id));
        for (const key of keysReq.result) if (!ids.has(key)) pages.delete(key);
        for (const page of state.pages) {
          pages.put({
            id: page.id,
            name: page.name,
            width: page.width,
            height: page.height,
            mime: page.mime,
            thumb: page.thumb,
            imageBlob: page.imageBlob,
            cleanBlob: page.cleanBlob || null,
            sourceUrl: page.sourceUrl || null,
            brushMask: page.brushMask || null,
            ...(page.cleanManualStrokes ? { cleanManualStrokes: page.cleanManualStrokes } : {}),
            keepOriginal: normalizeKeepOriginal(page.keepOriginal),
            regions: snapshotOcrRegions(page, state.settings),
          });
        }
        meta.put({ revision: nextRevision, name: state.name || "", order: state.pages.map((p) => p.id), activeId: state.activeId, settings: state.settings, glossary: state.glossary || [], tm: state.tm || [], styles: state.styles || [], palette: state.palette || [], translationProfile: normalizeTranslationProfile(state.translationProfile), profileHistory: Array.isArray(state.profileHistory) ? state.profileHistory.slice(-10) : [] }, "state");
      };
    };
    t.oncomplete = () => {
      savedRevision = nextRevision;
      resolve();
    };
    t.onerror = (event) => {
      // The request error bubbles before IDBTransaction.error is populated.
      requestError ??= event.target?.error ?? t.error;
    };
    t.onabort = () => reject(requestError ?? t.error ?? new Error(uiTextIn(null, "khong-luu-duoc-project-2")));
  });
}

export async function restore() {
  const db = await openDB();
  // Restore pages and revision from the same consistent snapshot.
  const t = db.transaction([STORE_PAGES, STORE_META], "readonly");
  const [pages, meta] = await Promise.all([
    reqToPromise(t.objectStore(STORE_PAGES).getAll()),
    reqToPromise(t.objectStore(STORE_META).get("state")),
  ]);
  savedRevision = meta?.revision ?? null;
  const hasGlossary = (meta?.glossary || []).length || (meta?.tm || []).length || !!meta?.name;
  const hasProfile = !!meta?.translationProfile &&
    (JSON.stringify(normalizeTranslationProfile(meta.translationProfile)) !== JSON.stringify(defaultTranslationProfile()) ||
      (meta?.profileHistory || []).length > 0);
  if (!pages.length && !hasGlossary && !hasProfile) return null;
  const state = createState();
  const byId = new Map(pages.map((p) => [p.id, p]));
  const order = meta?.order || pages.map((p) => p.id);
  state.pages = order.filter((id) => byId.has(id)).map((id) => byId.get(id));
  for (const p of pages) if (!byId.has(p.id)) state.pages.push(p);
  state.pages.forEach((p) => {
    p.keepOriginal = normalizeKeepOriginal(p.keepOriginal);
    p.regions = p.regions || [];
    for (const r of p.regions) r.style = normalizeStoredStyle(r.style, r.h);
  });
  state.activeId = meta?.activeId && byId.has(meta.activeId) ? meta.activeId : state.pages[0]?.id || null;
  state.name = meta?.name || "";
  state.glossary = meta?.glossary || [];
  state.tm = meta?.tm || [];
  state.styles = meta?.styles || [];
  state.palette = meta?.palette || [];
  state.translationProfile = normalizeTranslationProfile(meta?.translationProfile);
  state.profileHistory = Array.isArray(meta?.profileHistory) ? meta.profileHistory.slice(-10).map((entry) => ({
    id: typeof entry?.id === "string" ? entry.id : uid("rev"),
    at: typeof entry?.at === "string" ? entry.at : "",
    reason: typeof entry?.reason === "string" ? entry.reason : "",
    profile: normalizeTranslationProfile(entry?.profile),
  })) : [];
  if (meta?.settings) Object.assign(state.settings, meta.settings);
  state.settings.autoFont = state.settings.autoFont !== false;
  state.settings.style = normalizeStoredStyle(state.settings.style, 24);
  for (const page of state.pages) {
    for (const region of page.regions) {
      migrateRegionTypographyPolicy(region, {
        appDefault: defaultStyle(region.h || 24),
        projectDefault: state.settings.style,
      });
    }
  }
  await admitProjectOcrEvidence(state);
  return state;
}

export async function createPageFromBlob(blob, name, sourceUrl = null) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    return {
      id: uid("p"),
      name: name || "page",
      width: img.naturalWidth,
      height: img.naturalHeight,
      mime: blob.type || "image/png",
      imageBlob: blob,
      cleanBlob: null,
      sourceUrl,
      brushMask: null,
      keepOriginal: false,
      thumb: makeThumb(img),
      regions: [],
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const zipExt = (mime) => (mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png");

// Validate archive inputs before initializing JSZip or writing any entries.
// Page IDs are opaque metadata; they never form a ZIP filename.
export function preflightProjectExportPages(pages, { chapter = null, allowPending = false, ocrSettings } = {}) {
  const fail = (code, message, index = null) => {
    const location = index == null ? "" : uiTemplate("trang-0-location", undefined, index + 1);
    const chapterLabel = chapter == null ? "" : uiTextIn(null, "chuong-3") + chapter + ")";
    const error = new Error(uiTextIn(null, "khong-the-xuat-project") + location + chapterLabel + ": " + message + ".");
    error.code = code;
    throw error;
  };
  if (!Array.isArray(pages)) fail("export-pages-format", uiTextIn(null, "danh-sach-trang-khong-hop-le"));
  const ids = new Set();
  const ready = [];
  for (const [index, page] of pages.entries()) {
    if (!page || typeof page.id !== "string" || page.id.length === 0 || ids.has(page.id)) {
      fail("export-page-id", uiTextIn(null, "ma-trang-khong-hop-le-hoac-bi-trung"), index);
    }
    ids.add(page.id);
    if (allowPending && page.pending === true) continue;
    if (!(page.imageBlob instanceof Blob) || page.imageBlob.size === 0) {
      fail("export-original-blob", uiTextIn(null, "thieu-anh-goc-hoac-anh-goc-khong-hop-le"), index);
    }
    if (page.cleanBlob != null && (!(page.cleanBlob instanceof Blob) || page.cleanBlob.size === 0)) {
      fail("export-clean-blob", uiTextIn(null, "anh-da-xoa-chu-khong-hop-le"), index);
    }
    // Capture identity and blob references before the first asynchronous wait.
    const snapshot = { ...page };
    if (Array.isArray(page.regions)) snapshot.regions = snapshotOcrRegions(page, ocrSettings);
    if (page.brushMask) snapshot.brushMask = structuredClone(page.brushMask);
    if (page.cleanManualStrokes) snapshot.cleanManualStrokes = structuredClone(page.cleanManualStrokes);
    ready.push(snapshot);
  }
  return ready;
}

export async function exportProject(state) {
  const settings = structuredClone(state.settings);
  const ready = preflightProjectExportPages(state.pages, { ocrSettings: settings });
  const JSZip = await loadJSZip();
  const zip = new JSZip();
  const pages = [];
  for (const [index, page] of ready.entries()) {
    const mime = (typeof page.mime === "string" && page.mime) || page.imageBlob.type || "image/png";
    const stem = "images/page-" + String(index + 1).padStart(6, "0");
    const imageFile = stem + ".original." + zipExt(mime);
    zip.file(imageFile, page.imageBlob);
    let cleanFile = null;
    if (page.cleanBlob) {
      cleanFile = stem + ".clean.png";
      zip.file(cleanFile, page.cleanBlob);
    }
    pages.push({
      id: page.id,
      name: page.name,
      width: page.width,
      height: page.height,
      mime,
      imageFile,
      cleanFile,
      sourceUrl: page.sourceUrl || null,
      brushMask: page.brushMask || null,
      keepOriginal: normalizeKeepOriginal(page.keepOriginal),
      regions: page.regions,
    });
  }
  zip.file(
    "project.json",
    JSON.stringify({ version: 1, app: "manga-translator", name: state.name || "", activeId: state.activeId, settings, glossary: state.glossary || [], tm: state.tm || [], styles: state.styles || [], palette: state.palette || [], translationProfile: normalizeTranslationProfile(state.translationProfile), profileHistory: Array.isArray(state.profileHistory) ? state.profileHistory.slice(-10) : [], pages }, null, 2),
  );
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
}

const ARCHIVE_DECODE_LIMIT_MS = 180_000;
const IMAGE_DECODE_LIMIT_MS = 20_000;
const archiveDecodeTimeout = () => new DOMException(uiTextIn(null, "doc-anh-qua-thoi-gian-thu-mo-mot-project-nho-hon"), "TimeoutError");

export function archiveDecodeBudget(decode, { total = ARCHIVE_DECODE_LIMIT_MS,
    perImage = IMAGE_DECODE_LIMIT_MS, now = () => performance.now() } = {}) {
  let spent = 0;
  const decodeWithinBudget = async (blob) => {
    const budget = Math.min(perImage, total - spent);
    if (budget <= 0) {
      const error = archiveDecodeTimeout();
      Object.defineProperty(error, "unattempted", { value: true });
      throw error;
    }
    const start = now();
    let size;
    try {
      size = await decode(blob, budget);
    } catch (err) {
      spent += now() - start;
      if (err?.name === "TimeoutError" && budget < perImage) {
        Object.defineProperty(err, "shortened", { value: true });
      }
      throw err;
    }
    const elapsed = now() - start;
    spent += elapsed;
    if (elapsed > budget) {
      const error = archiveDecodeTimeout();
      if (budget < perImage) Object.defineProperty(error, "shortened", { value: true });
      throw error;
    }
    return size;
  };
  Object.defineProperty(decodeWithinBudget, "remaining", {
    get: () => Math.max(0, total - spent),
  });
  return decodeWithinBudget;
}

export async function decodeArchiveImage(blob, timeoutMs) {
  const image = new Image();
  const url = URL.createObjectURL(blob);
  let timeout;
  try {
    image.src = url;
    await Promise.race([
      image.decode(),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(archiveDecodeTimeout()), timeoutMs); }),
    ]);
    return { width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    clearTimeout(timeout);
    image.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

function archiveObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function decodeArchiveRegion(region, pageLabel) {
  const fail = () => { throw new Error(uiTemplate("vung-chu-cua-trang-0-khong-hop-le", undefined, pageLabel)); };
  if (!archiveObject(region) || ![region.x, region.y, region.w, region.h].every(Number.isFinite) ||
      region.w < 0 || region.h < 0) fail();
  const shape = region.shape ?? "rect";
  if (!["rect", "quad"].includes(shape) || (region.rot != null && !Number.isFinite(region.rot))) fail();
  // A dragged polygon can collapse to a line or point. Keep its vertices
  // (and text) as exported; unlike rectangles, its path uses the vertices.
  if (shape === "quad" && (!Array.isArray(region.quad) || region.quad.length < 3 ||
      !region.quad.every((pt) => Array.isArray(pt) && pt.length === 2 && pt.every(Number.isFinite)))) fail();
  if (region.bubble != null && (!archiveObject(region.bubble) ||
      ![region.bubble.x, region.bubble.y, region.bubble.w, region.bubble.h].every(Number.isFinite))) fail();
  for (const key of ["id", "cls", "text", "source"]) {
    if (region[key] != null && typeof region[key] !== "string") fail();
  }
  const style = archiveStyle(region.style, region.h, fail);
  const dimensions = shape === "rect" ? rectangleDimensions(region.w, region.h) : {};
  // Older v1 editors round-tripped extension fields verbatim. An unrelated
  // legacy value under this newly reserved name must not block recovery.
  const { translationPosition, ...rest } = region;
  const anchor = validTranslationPosition(translationPosition)
    ? { translationPosition: { x: translationPosition.x, y: translationPosition.y } } : {};
  return { ...rest, ...dimensions, ...anchor, id: region.id || uid("r"), shape, text: region.text ?? "",
    source: region.source ?? "", rot: region.rot ?? 0, style };
}

function archiveStyle(value, size, fail) {
  if (value != null && !archiveObject(value)) fail();
  const defaults = defaultStyle(size);
  const style = { ...defaults, ...value };
  if (value && typeof value.autoUppercase !== "boolean") {
    style.autoUppercase = value.textTransform == null || value.textTransform === "none";
  }
  for (const key of ["color", "fillColor", "outlineColor"]) {
    style[key] = normalizeHexColor(style[key], defaults[key]);
  }
  for (const key of ["family", "prefix", "suffix", "textTransform"]) {
    if (typeof style[key] !== "string") fail();
  }
  for (const key of ["size", "lineHeight", "feather", "eraseInset", "outlineWidth"]) {
    if (!Number.isFinite(style[key])) fail();
  }
  if (typeof style.autoUppercase !== "boolean") fail();
  normalizeTypographyMetadata(style);
  if (typeof style.styleMatchSource !== "string") delete style.styleMatchSource;
  return style;
}

function archiveList(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error(uiTextIn(null, "du-lieu-project-khong-hop-le"));
  return value;
}

// Validate into a detached candidate before the caller changes the editor
// or writes anything to IndexedDB. Decode sequentially for large archives.
export async function importProject(file, decodeImage = decodeArchiveImage, { onProgress, decodeBudget } = {}) {
  const decodeWithinBudget = decodeBudget ?? archiveDecodeBudget(decodeImage);
  const zip = await (await loadJSZip()).loadAsync(file);
  const metaFile = zip.file("project.json");
  if (!metaFile) throw new Error(uiTextIn(null, "file-project-khong-hop-le-thieu-project-json"));
  const data = JSON.parse(await metaFile.async("string"));
  const state = createState();
  if (!archiveObject(data) || (data.settings != null && !archiveObject(data.settings))) {
    throw new Error(uiTextIn(null, "du-lieu-project-khong-hop-le-2"));
  }
  state.name = typeof data.name === "string" ? data.name : "";
  state.glossary = archiveList(data.glossary);
  state.tm = archiveList(data.tm);
  state.styles = archiveList(data.styles);
  state.palette = [...new Set(archiveList(data.palette)
    .map((color) => normalizeHexColor(color, null)).filter(Boolean))];
  state.translationProfile = normalizeTranslationProfile(data.translationProfile);
  state.profileHistory = archiveList(data.profileHistory).filter(archiveObject).slice(-10).map((entry) => ({
    id: typeof entry.id === "string" ? entry.id : uid("rev"),
    at: typeof entry.at === "string" ? entry.at : "",
    reason: typeof entry.reason === "string" ? entry.reason : "",
    profile: normalizeTranslationProfile(entry.profile),
  }));
  if (![...state.glossary, ...state.tm, ...state.styles].every(archiveObject)) {
    throw new Error(uiTextIn(null, "du-lieu-project-khong-hop-le-3"));
  }
  Object.assign(state.settings, data.settings || {});
  state.settings.autoFont = state.settings.autoFont !== false;
  state.settings.toolsPos = normalizeToolsPosition(state.settings.toolsPos);
  const invalidStyle = () => { throw new Error(uiTextIn(null, "kieu-chu-trong-project-khong-hop-le")); };
  state.settings.style = archiveStyle(state.settings.style, 24, invalidStyle);
  state.styles = state.styles.map((preset) => ({
    ...preset, style: archiveStyle(preset.style, 24, invalidStyle),
  }));
  const ids = new Set();
  const importedPages = archiveList(data.pages);
  for (const p of importedPages) {
    const pageLabel = state.pages.length + 1;
    onProgress?.(pageLabel, importedPages.length);
    if (!archiveObject(p) || typeof p.imageFile !== "string" ||
        (p.cleanFile != null && typeof p.cleanFile !== "string") ||
        (p.id != null && typeof p.id !== "string") ||
        (p.keepOriginal != null && typeof p.keepOriginal !== "boolean")) {
      throw new Error(uiTemplate("trang-0-khong-hop-le", undefined, pageLabel));
    }
    const id = p.id || uid("p");
    if (ids.has(id)) throw new Error(uiTemplate("ma-trang-0-bi-trung", undefined, pageLabel));
    ids.add(id);
    const regions = archiveList(p.regions).map((region) => decodeArchiveRegion(region, pageLabel));
    for (const region of regions) {
      migrateRegionTypographyPolicy(region, {
        appDefault: defaultStyle(region.h || 24),
        projectDefault: state.settings.style,
      });
    }
    if (new Set(regions.map((r) => r.id)).size !== regions.length) {
      throw new Error(uiTemplate("ma-vung-chu-cua-trang-0-bi-trung", undefined, pageLabel));
    }
    if (p.brushMask != null && (!archiveObject(p.brushMask) ||
        !archiveList(p.brushMask.strokes).every((stroke) => archiveObject(stroke) &&
          Number.isFinite(stroke.size) && Array.isArray(stroke.pts) &&
          stroke.pts.every((pt) => Array.isArray(pt) && pt.length === 2 && pt.every(Number.isFinite))))) {
      throw new Error(uiTemplate("net-co-cua-trang-0-khong-hop-le", undefined, pageLabel));
    }
    const imgEntry = zip.file(p.imageFile);
    if (!imgEntry) throw new Error(uiTemplate("thieu-anh-goc-cua-trang-0", undefined, pageLabel));
    const blob = await imgEntry.async("blob");
    const typed = blob.slice(0, blob.size, p.mime || blob.type || "image/png");
    let cleanBlob = null;
    if (p.cleanFile) {
      const cleanEntry = zip.file(p.cleanFile);
      if (!cleanEntry) throw new Error(uiTemplate("thieu-anh-da-xoa-chu-cua-trang-0", undefined, pageLabel));
      cleanBlob = await cleanEntry.async("blob");
    }
    let size;
    try {
      size = await decodeWithinBudget(typed);
      if (![size?.width, size?.height].every((value) => Number.isSafeInteger(value) && value > 0)) {
        throw new Error("Invalid decoded image dimensions");
      }
      if (cleanBlob) await decodeWithinBudget(cleanBlob);
    } catch (err) {
      if (err?.name === "TimeoutError") throw err;
      throw new Error(uiTemplate("anh-cua-trang-0-khong-doc-duoc", undefined, pageLabel));
    }
    state.pages.push({
      id,
      name: typeof p.name === "string" ? p.name : "page",
      width: size.width,
      height: size.height,
      mime: p.mime || typed.type,
      imageBlob: typed,
      cleanBlob,
      sourceUrl: p.sourceUrl || null,
      brushMask: p.brushMask || null,
      keepOriginal: normalizeKeepOriginal(p.keepOriginal),
      thumb: null,
      regions,
    });
    await admitPageOcrEvidence(state.pages.at(-1), state.settings);
  }
  state.activeId = state.pages.find((p) => p.id === data.activeId)?.id || state.pages[0]?.id || null;
  return state;
}
