import { snapshotOcrRegions } from "./ocr-evidence.js";
import { createState } from "./project.js";
import { uid } from "./util.js";
import { normalizeKeepOriginal } from "./page-policy.js";
import { normalizeTranslationProfile } from "./translation-profile.js";
import { uiTextCanonical, uiTemplateCanonical, uiTextIn, uiTemplate } from "./ui-locale.js";

export const READER_SOURCE = "manga-reader";
const CHAPTER_KINDS = new Set(["manual", "reader"]);

function cleanLanguage(value) {
  return value === "vi" || value === "en" || value === "und" ? value : "und";
}

export function normalizeReaderOrigin(raw) {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(uiTextIn(null, "dia-chi-manga-reader-khong-hop-le"));
  return url.origin;
}

/** Khóa ổn định của project: manga-reader + truyện + ngôn ngữ. */
export function readerProjectKey({ readerUrl, mangaSlug, language }) {
  const slug = String(mangaSlug || "").trim();
  if (!slug) throw new Error(uiTextIn(null, "thieu-ma-truyen-manga-reader"));
  const lang = cleanLanguage(language);
  return `${READER_SOURCE}:${normalizeReaderOrigin(readerUrl)}:${encodeURIComponent(slug)}:${lang}`;
}

export function projectSourceKey(project) {
  if (project?.sourceKey) return project.sourceKey;
  if (project?.source?.kind === "reader") {
    return readerProjectKey({
      readerUrl: project.source.readerUrl,
      mangaSlug: project.source.mangaSlug,
      language: project.source.language,
    });
  }
  return `local:${project?.id || ""}`;
}

export function makeChapter({
  id = uid("c"), kind = "manual", sourceId = null, number = null, title = "",
  readerPages = null, fingerprint = null, createdAt = new Date().toISOString(),
} = {}) {
  if (!CHAPTER_KINDS.has(kind)) throw new Error(uiTextIn(null, "loai-chuong-khong-hop-le"));
  return {
    id,
    kind,
    sourceId,
    number: Number.isFinite(number) ? number : null,
    title: title || (number != null ? uiTemplateCanonical("chuong-0-6", number) : uiTextCanonical("chuong-nhap-tay-2")),
    createdAt,
    importedAt: null,
    fingerprint,
    readerComplete: kind === "reader" ? false : null,
    readerPageIds: Array.isArray(readerPages) ? [...readerPages] : [],
    pages: [],
    activePageId: null,
  };
}

export function bindActivePages(project) {
  Object.defineProperty(project, "pages", {
    enumerable: true,
    configurable: true,
    get() {
      const chapter = activeChapter(project);
      return chapter ? chapter.pages : [];
    },
    set(value) {
      let chapter = activeChapter(project);
      if (!chapter) chapter = ensureManualChapter(project);
      chapter.pages = Array.isArray(value) ? value : [];
    },
  });
  return project;
}

export function activeChapter(project) {
  if (!project || !Array.isArray(project.chapters)) return null;
  return project.chapters.find((chapter) => chapter.id === project.activeChapterId) || null;
}

export function makeProject({
  id = null, name = "", source = { kind: "local" }, chapters = null,
  createdAt = new Date().toISOString(), updatedAt = createdAt,
} = {}) {
  const suppliedChapters = Array.isArray(chapters);
  const base = createState();
  base.id = id || uid("project");
  base.name = name;
  base.source = source?.kind === "reader"
    ? {
        kind: "reader",
        readerUrl: normalizeReaderOrigin(source.readerUrl),
        mangaSlug: String(source.mangaSlug || ""),
        language: cleanLanguage(source.language),
      }
    : { kind: "local" };
  base.sourceKey = projectSourceKey(base);
  base.createdAt = createdAt;
  base.updatedAt = updatedAt;
  base.chapters = suppliedChapters ? chapters : [];
  base.activeChapterId = base.chapters[0]?.id || null;
  base.activeId = base.chapters[0]?.activePageId
    || base.chapters[0]?.pages.find((page) => !page.pending)?.id
    || null;
  delete base.pages;
  bindActivePages(base);
  if (!base.chapters.length && !suppliedChapters) ensureManualChapter(base, uiTextCanonical("chuong-1-2"));
  return base;
}

export function createReaderProject({ readerUrl, mangaSlug, language, name = "" }) {
  const source = {
    kind: "reader",
    readerUrl: normalizeReaderOrigin(readerUrl),
    mangaSlug: String(mangaSlug || "").trim(),
    language: cleanLanguage(language),
  };
  return makeProject({ id: readerProjectKey(source), name, source, chapters: [] });
}

export function ensureManualChapter(project, title = uiTextCanonical("chuong-nhap-tay-3")) {
  let chapter = activeChapter(project);
  if (chapter?.kind === "manual") return chapter;
  chapter = project.chapters.find((item) => item.kind === "manual");
  if (!chapter) {
    chapter = makeChapter({ kind: "manual", title });
    project.chapters.push(chapter);
  }
  switchChapter(project, chapter.id);
  return chapter;
}

export function addManualChapter(project, title = uiTextCanonical("chuong-nhap-tay-4"), opts = {}) {
  const chapter = makeChapter({ kind: "manual", title, ...opts });
  project.chapters.push(chapter);
  switchChapter(project, chapter.id);
  return chapter;
}

export function switchChapter(project, chapterId) {
  const next = project.chapters.find((chapter) => chapter.id === chapterId);
  if (!next) throw new Error(uiTextIn(null, "khong-tim-thay-chuong"));
  const previous = activeChapter(project);
  if (previous) previous.activePageId = project.activeId || null;
  project.activeChapterId = next.id;
  project.activeId = next.activePageId
    || next.pages.find((page) => !page.pending)?.id
    || next.pages[0]?.id
    || null;
  return next;
}

export function sanitizePageForStorage(page, settings) {
  const { imageBlob, cleanBlob, thumb, ...meta } = page;
  if (Array.isArray(page.regions)) meta.regions = snapshotOcrRegions(page, settings);
  return meta;
}

// Old v2 metadata may contain pending slots without IDs. Repair only the
// archive snapshot, never the source workspace. Reserve all existing IDs
// (including later chapters) because IndexedDB keys are project-wide.
export function withLegacyPendingExportIds(chapters) {
  const used = new Set();
  for (const chapter of chapters) {
    if (!Array.isArray(chapter.pages)) continue;
    for (const page of chapter.pages) {
      if (typeof page?.id === "string" && page.id.length) used.add(page.id);
    }
  }
  return chapters.map((chapter, chapterIndex) => {
    if (!Array.isArray(chapter.pages)) return chapter;
    const pages = chapter.pages.map((page, pageIndex) => {
      // Keep all explicit IDs, and let preflight reject invalid identities
      // on real pages, non-string IDs, and ID-less rows with image assets.
      if (page?.pending !== true || (page.id != null && page.id !== "")
          || page.imageBlob != null || page.cleanBlob != null) return page;
      const stem = `legacy-pending:${chapterIndex + 1}:${pageIndex + 1}`;
      let id = stem;
      for (let suffix = 1; used.has(id); suffix++) id = `${stem}:${suffix}`;
      used.add(id);
      return { ...page, id };
    });
    return { ...chapter, pages };
  });
}

export function projectMetadata(project) {
  const chapters = project.chapters.map((chapter) => ({
    ...chapter,
    pages: chapter.pages.map(page => sanitizePageForStorage(page, project.settings)),
  }));
  return {
    id: project.id,
    name: project.name || "",
    source: project.source,
    sourceKey: project.sourceKey,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    activeChapterId: project.activeChapterId,
    activeId: project.activeId,
    glossary: project.glossary || [],
    tm: project.tm || [],
    styles: project.styles || [],
    palette: project.palette || [],
    translationProfile: normalizeTranslationProfile(project.translationProfile),
    profileHistory: Array.isArray(project.profileHistory) ? project.profileHistory.slice(-10) : [],
    settings: project.settings,
    display: project.display,
    chapters,
  };
}

// IndexedDB asset keys and restore lookups share one page-ID namespace per
// project. Keep ID-less legacy placeholders, but never alias explicit IDs.
export function assertUniqueWorkspacePageIds(chapters) {
  const firstById = new Map();
  for (const [chapterIndex, chapter] of chapters.entries()) {
    if (!Array.isArray(chapter?.pages)) continue;
    for (const [pageIndex, page] of chapter.pages.entries()) {
      const id = page?.id;
      if (typeof id !== "string" || !id) continue;
      const where = uiTemplate("chuong-0-trang-1", undefined, chapterIndex + 1, pageIndex + 1);
      const first = firstById.get(id);
      if (first) {
        const error = new Error(uiTemplate("ma-trang-bi-trung-0-1-khong-the-dung-project-nay", undefined, first, where));
        error.code = "workspace-duplicate-page-id";
        throw error;
      }
      firstById.set(id, where);
    }
  }
}

export function projectAssets(project) {
  const assets = [];
  for (const chapter of project.chapters) {
    for (const page of chapter.pages) {
      if (page.pending || !page.imageBlob) continue;
      assets.push({
        key: `${project.id}::${page.id}`,
        projectId: project.id,
        pageId: page.id,
        imageBlob: page.imageBlob,
        cleanBlob: page.cleanBlob || null,
        thumb: page.thumb || null,
      });
    }
  }
  return assets;
}

export function hydrateProject(metadata, assets = []) {
  const project = makeProject({
    id: metadata.id,
    name: metadata.name || "",
    source: metadata.source?.kind === "reader" ? metadata.source : { kind: "local" },
    chapters: [],
    createdAt: metadata.createdAt,
    updatedAt: metadata.updatedAt,
  });
  project.glossary = Array.isArray(metadata.glossary) ? metadata.glossary : [];
  project.tm = Array.isArray(metadata.tm) ? metadata.tm : [];
  project.styles = Array.isArray(metadata.styles) ? metadata.styles : [];
  project.palette = Array.isArray(metadata.palette) ? metadata.palette : [];
  project.translationProfile = normalizeTranslationProfile(metadata.translationProfile);
  project.profileHistory = Array.isArray(metadata.profileHistory) ? metadata.profileHistory.slice(-10).map((entry) => ({
    id: typeof entry?.id === "string" ? entry.id : uid("rev"),
    at: typeof entry?.at === "string" ? entry.at : "",
    reason: typeof entry?.reason === "string" ? entry.reason : "",
    profile: normalizeTranslationProfile(entry?.profile),
  })) : [];
  if (metadata.settings) Object.assign(project.settings, metadata.settings);
  project.settings.autoFont = project.settings.autoFont !== false;
  if (metadata.display) Object.assign(project.display, metadata.display);
  const byPage = new Map(assets.map((asset) => [asset.pageId, asset]));
  project.chapters = (metadata.chapters || []).map((chapter) => {
    const hydrated = makeChapter({
      id: chapter.id,
      kind: chapter.kind === "reader" ? "reader" : "manual",
      sourceId: chapter.sourceId ?? null,
      number: chapter.number,
      title: chapter.title,
      readerPages: chapter.readerPageIds || [],
      fingerprint: chapter.fingerprint || null,
      createdAt: chapter.createdAt,
    });
    hydrated.importedAt = chapter.importedAt || null;
    hydrated.readerComplete = chapter.readerComplete ?? (hydrated.kind === "reader" ? false : null);
    hydrated.activePageId = chapter.activePageId || null;
    hydrated.pages = (chapter.pages || []).map((page) => {
      const asset = byPage.get(page.id);
      return {
        ...page,
        // Older archives and local metadata used truthiness for placeholders.
        pending: Boolean(page.pending),
        keepOriginal: normalizeKeepOriginal(page.keepOriginal),
        regions: Array.isArray(page.regions) ? page.regions : [],
        imageBlob: asset?.imageBlob || null,
        cleanBlob: asset?.cleanBlob || null,
        thumb: asset?.thumb || null,
      };
    });
    return hydrated;
  });
  if (!project.chapters.length) ensureManualChapter(project, uiTextCanonical("chuong-1-3"));
  const selectedChapter = project.chapters.find((chapter) => chapter.id === metadata.activeChapterId)
    || project.chapters[0];
  project.activeChapterId = selectedChapter.id;
  project.activeId = metadata.activeId
    || selectedChapter.activePageId
    || selectedChapter.pages.find((page) => !page.pending)?.id
    || selectedChapter.pages[0]?.id
    || null;
  bindActivePages(project);
  return project;
}

export function migrateLegacyProject(legacy, name = "") {
  if (!legacy || !Array.isArray(legacy.pages)) throw new Error(uiTextIn(null, "project-cu-khong-hop-le"));
  const project = makeProject({ name: name || legacy.name || "", source: { kind: "local" } });
  project.glossary = structuredClone(legacy.glossary || []);
  project.tm = structuredClone(legacy.tm || []);
  project.styles = structuredClone(legacy.styles || []);
  project.palette = structuredClone(legacy.palette || []);
  project.translationProfile = normalizeTranslationProfile(legacy.translationProfile);
  project.profileHistory = Array.isArray(legacy.profileHistory) ? structuredClone(legacy.profileHistory.slice(-10)) : [];
  if (legacy.settings) Object.assign(project.settings, structuredClone(legacy.settings));
  project.settings.autoFont = project.settings.autoFont !== false;
  if (legacy.display) Object.assign(project.display, structuredClone(legacy.display));
  const chapter = project.chapters[0];
  chapter.title = uiTextCanonical("chuong-cu");
  chapter.pages = legacy.pages.map((page) => ({
    ...page,
    keepOriginal: normalizeKeepOriginal(page.keepOriginal),
    regions: Array.isArray(page.regions) ? page.regions : [],
    pending: false,
  }));
  chapter.activePageId = legacy.activeId || chapter.pages[0]?.id || null;
  project.activeId = chapter.activePageId;
  return project;
}

export function chapterPageCount(chapter) {
  return chapter.pages.filter((page) => !page.pending).length;
}

export function chapterMissingCount(chapter) {
  return chapter.pages.filter((page) => page.pending).length;
}

export function chapterIsComplete(chapter) {
  if (chapter.kind !== "reader") return true;
  return chapter.readerComplete === true && chapter.pages.length > 0
    && chapter.pages.every((page) => !page.pending);
}

export function projectSummary(project, now = Date.now()) {
  const chapters = project.chapters || [];
  return {
    id: project.id,
    name: project.name || uiTextIn(null, "truyen-chua-dat-ten-2"),
    source: project.source || { kind: "local" },
    sourceKey: project.sourceKey || projectSourceKey(project),
    chapterCount: chapters.length,
    pageCount: chapters.reduce((sum, chapter) => sum + chapterPageCount(chapter), 0),
    missingCount: chapters.reduce((sum, chapter) => sum + chapterMissingCount(chapter), 0),
    activeChapterId: project.activeChapterId || null,
    updatedAt: project.updatedAt || null,
    createdAt: project.createdAt || null,
    ageMs: project.updatedAt && now ? Math.max(0, now - Date.parse(project.updatedAt)) : null,
  };
}

export function manifestPlaceholders(readerPages, chapterId) {
  return readerPages.map((item, index) => ({
    id: `reader:${chapterId}:${item.id}`,
    name: item.name || `${String(index + 1).padStart(3, "0")}.${item.mime?.includes("webp") ? "webp" : "jpg"}`,
    width: Number(item.width) || Number(item.w) || 0,
    height: Number(item.height) || Number(item.h) || 0,
    mime: item.mime || "image/webp",
    imageBlob: null,
    cleanBlob: null,
    sourceUrl: item.sourceUrl || null,
    brushMask: null,
    keepOriginal: false,
    thumb: null,
    regions: [],
    pending: true,
    readerPageId: item.id,
    readerIndex: index,
  }));
}

export function createOrAppendReaderChapter(project, { chapter, readerPages, fingerprint = null }) {
  const sourceId = String(chapter.slug || chapter.id || "");
  if (!sourceId) throw new Error(uiTextIn(null, "chuong-manga-reader-thieu-ma-on-dinh"));
  let item = project.chapters.find((entry) => entry.kind === "reader" && entry.sourceId === sourceId);
  if (!item) {
    item = makeChapter({
      id: `reader-chapter:${project.id}:${sourceId}`,
      kind: "reader",
      sourceId,
      number: chapter.number,
      title: chapter.title || "",
      readerPages: readerPages.map((page) => page.id),
      fingerprint,
    });
    item.pages = manifestPlaceholders(readerPages, item.id);
    project.chapters.push(item);
    item.readerComplete = false;
  }
  return item;
}

export function fillReaderPage(chapter, index, page) {
  const expected = chapter.pages[index];
  if (!expected?.pending) throw new Error(uiTextIn(null, "vi-tri-trang-khong-con-cho-tai"));
  chapter.pages[index] = {
    ...page,
    keepOriginal: normalizeKeepOriginal(page.keepOriginal),
    id: expected.id,
    readerPageId: expected.readerPageId,
    readerIndex: index,
    pending: false,
  };
  chapter.readerComplete = chapter.pages.length === chapter.readerPageIds.length
    && chapter.pages.every((item) => !item.pending);
}

export function readerPageUrl(imageUrl, pageId) {
  if (!imageUrl || !pageId) throw new Error(uiTextIn(null, "thieu-thong-tin-anh-manga-reader"));
  const url = new URL(pageId, imageUrl.endsWith("/") ? imageUrl : `${imageUrl}/`);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw new Error(uiTextIn(null, "url-anh-manga-reader-khong-hop-le"));
  }
  return url.href;
}
