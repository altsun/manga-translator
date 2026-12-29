import { snapshotOcrRegions, clearOcrEvidence } from "./ocr-evidence.js";
import { makeChapter, makeProject, assertUniqueWorkspacePageIds } from "./workspace-model.js";
import { preflightProjectExportPages, archiveDecodeBudget, decodeArchiveImage } from "./project.js";
import { uid } from "./util.js";

const exportedPageFields = [
  "width", "height", "mime", "imageBlob", "cleanBlob", "regions", "brushMask",
  "keepOriginal", "pending", "cleanManualStrokes", "cleanupReviewHistoryLost",
  "cleanupReviewRecoveryOmitted", "cleanupReviewRecoveryMissing", "cleanupReviewRecoveryDeferred",
];
const excludedPageFields = ["id", "name", "sourceUrl", "thumb", "reviewCleanFile",
  "readerPageId", "readerIndex", "cleanupRetryPending"];
const settingsFields = ["ocrLang", "ocrMode", "transDir", "autoFont", "style"];
const fail = code => { const err = new Error(code); err.code = code; throw err; };

// Reject unrecognized source-linked metadata rather than silently exposing it.
// The reader's project/chapter/page identifiers are not local opaque IDs.
function readerOrigin(project, chapter, page) {
  return project.source?.kind === "reader" || chapter.kind === "reader" ||
    String(chapter.id).startsWith("reader-chapter:") || String(page.id).startsWith("reader:") ||
    page.readerPageId != null || page.readerIndex != null || chapter.sourceId != null ||
    (chapter.readerPageIds || []).length > 0;
}

function assertReaderMetadataDetached(value, identifiers) {
  if (typeof value === "string") {
    if (identifiers.some(id => value === id || (id.length >= 8 && value.includes(id)))) {
      fail("single-page-reader-provenance");
    }
    return;
  }
  if (!value || typeof value !== "object" || value instanceof Blob) return;
  for (const [key, item] of Object.entries(value)) {
    if (identifiers.some(id => id.length >= 8 && key.includes(id))) fail("single-page-reader-provenance");
    if (/^(?:reader(?:PageId|Index|Url|PageIds|Complete)|source(?:Id|Url|Key)|projectId|chapterId|pageId|mangaSlug|fingerprint)$/i.test(key)) {
      fail("single-page-reader-provenance");
    }
    assertReaderMetadataDetached(item, identifiers);
  }
}

// Collect the *original* selection and compare only the actual source inputs.
// This does not allocate a new project/identifier or clone rasters on recheck.
function inspect(project) {
  if (!Array.isArray(project?.chapters)) fail("single-page-no-chapter");
  const chapters = project.chapters.filter(c => c.id === project.activeChapterId);
  if (chapters.length !== 1) fail("single-page-ambiguous-chapter");
  assertUniqueWorkspacePageIds(project.chapters);
  const chapter = chapters[0];
  const matches = chapter.pages.filter(p => p.id === project.activeId);
  if (matches.length !== 1 || matches[0].pending) fail("single-page-not-ready");
  const page = matches[0];
  if (page.cleanupRetryPending || page.cleanupReviewRecoveryMissing || page.cleanupReviewRecoveryDeferred || (page.cleanManualStrokes?.length && !page.cleanBlob)) {
    fail("single-page-recovery-unavailable");
  }
  const reader = readerOrigin(project, chapter, page);
  const settings = Object.fromEntries(settingsFields.filter(key => project.settings?.[key] !== undefined)
    .map(key => [key, project.settings[key]]));
  const selected = Object.fromEntries(exportedPageFields.filter(key => Object.hasOwn(page, key))
    .map(key => [key, page[key]]));
  if (Array.isArray(page.regions)) {
    selected.regions = snapshotOcrRegions(page, settings);
    // A reader-origin page gets a new opaque identity. Never export the old
    // pageId inside optional evidence or fabricate a new provenance binding.
    if (reader) for (const region of selected.regions) clearOcrEvidence(region);
  }
  // The explicit metadata allowlist is intentional. Unknown page extension
  // fields cannot be presumed portable, especially for reader-origin records.
  if (Object.keys(page).some(key => !exportedPageFields.includes(key) && !excludedPageFields.includes(key))) {
    fail("single-page-unknown-provenance");
  }
  if (reader) {
    const identifiers = [project.id, project.sourceKey, project.source?.readerUrl,
      project.source?.mangaSlug, chapter.id, chapter.sourceId, chapter.fingerprint,
      page.id, page.readerPageId, page.sourceUrl,
      ...(chapter.readerPageIds || []), ...project.chapters.flatMap(c => [
        c.id, c.sourceId, c.fingerprint, ...(c.readerPageIds || []),
        ...c.pages.flatMap(p => [p.id, p.readerPageId, p.sourceUrl]),
      ])].filter(id => typeof id === "string" && id.length);
    // Selected text remains user content; reject if it contains an observed
    // source identity rather than attempting to redact or infer the meaning.
    assertReaderMetadataDetached({selected,settings}, identifiers);
  }
  const key = JSON.stringify({
    ...selected, imageBlob: undefined, cleanBlob: undefined,
    reader, title: chapter.title, number: chapter.number, name:page.name,
    chapterId:chapter.id, pageId:page.id, settings,
    readerPageId:page.readerPageId, readerIndex:page.readerIndex,
    source:project.source, sourceKey:project.sourceKey, sourceId:chapter.sourceId,
    readerPageIds:chapter.readerPageIds, fingerprint:chapter.fingerprint, sourceUrl:page.sourceUrl,
  });
  return {chapter,page,reader,settings,selected,key};
}

// A detached local project, not a partial reader synchronization.
export function captureSinglePage(project) {
  const input = inspect(project);
  const {chapter,page,reader,settings,key} = input;
  // Reuse the archive preflight's checked snapshot; it clones mutable page
  // payload once and preserves original Blob references.
  const [selected] = preflightProjectExportPages([{
    ...input.selected, id: reader ? uid("p") : page.id,
    name: reader ? "Page" : page.name,
  }], { ocrSettings: settings });
  const localChapter = makeChapter({
    id: reader ? uid("c") : chapter.id,
    title: reader ? (Number.isFinite(chapter.number) ? "Chapter " + chapter.number : "Chapter") : chapter.title,
    number: chapter.number,
  });
  localChapter.pages = [selected];
  localChapter.activePageId = selected.id;
  const snapshot = makeProject({name: selected.name || "Page", chapters: [localChapter]});
  snapshot.activeId = selected.id;
  snapshot.activeChapterId = localChapter.id;
  Object.assign(snapshot.settings, structuredClone(settings));
  const original = page.imageBlob, clean = page.cleanBlob;
  const chapterId = chapter.id, pageId = page.id;
  return {
    snapshot,
    isCurrent(current) {
      if (current !== project || current.activeChapterId !== chapterId ||
          current.activeId !== pageId || !current.chapters.includes(chapter) || !chapter.pages.includes(page)) return false;
      if (page.imageBlob !== original || page.cleanBlob !== clean) return false;
      try { return inspect(current).key === key; } catch { return false; }
    },
  };
}
export async function verifySinglePageRasters(snapshot, decode = decodeArchiveImage) {
  const page = snapshot.chapters[0].pages[0];
  const decodeWithinBudget = archiveDecodeBudget(decode);
  const original = await decodeWithinBudget(page.imageBlob);
  if (!Number.isSafeInteger(original.width) || !Number.isSafeInteger(original.height) ||
      original.width <= 0 || original.height <= 0 ||
      original.width !== page.width || original.height !== page.height) {
    throw new Error("single-page-original-dimensions");
  }
  if (page.cleanBlob) {
    const clean = await decodeWithinBudget(page.cleanBlob);
    if (clean.width !== original.width || clean.height !== original.height) {
      throw new Error("single-page-clean-dimensions");
    }
  }
}