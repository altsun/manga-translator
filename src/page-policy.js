// Per-page keep-original policy shared by editing, automation, preview and export.
// Only the literal boolean `true` opts a page in; legacy/malformed values stay off.
export function normalizeKeepOriginal(value) {
  return value === true;
}

export function keepOriginalEnabled(page) {
  return normalizeKeepOriginal(page?.keepOriginal);
}

// Reset only a selected, loaded original. Never fall back to another page
// if the selected reader slot is missing or the project just changed.
export function canResetPage(page, activeId, blocked) {
  return !blocked && !!page && page.id === activeId && !page.pending && page.imageBlob?.size > 0 &&
    !!(page.regions?.length || page.cleanBlob || page.brushMask?.strokes?.length || keepOriginalEnabled(page) ||
      page.cleanupReviewRecoveryMissing || page.cleanupReviewRecoveryDeferred || page.cleanupReviewRecoveryOmitted);
}

// Replace the page, not the source image. Existing preview/export jobs and
// automatic retry state are tied to the old page object.
export function originalPage(page) {
  const reset = { ...page, regions: [], cleanBlob: null, brushMask: null, keepOriginal: false };
  delete reset.cleanManualStrokes;
  delete reset.cleanupReviewHistoryLost;
  delete reset.cleanupRetryPending;
  delete reset.cleanupReviewRecoveryMissing;
  delete reset.cleanupReviewRecoveryDeferred;
  delete reset.cleanupReviewRecoveryOmitted;
  return reset;
}

export function pageAutomationEligible(page) {
  return !!page && !page.pending && !keepOriginalEnabled(page);
}

export function pageRenderPolicy(page) {
  const keepOriginal = keepOriginalEnabled(page);
  const hasClean = !keepOriginal && !!page?.cleanBlob;
  return {
    keepOriginal,
    source: hasClean ? "clean" : "original",
    regions: keepOriginal ? [] : (Array.isArray(page?.regions) ? page.regions : []),
    skipErase: hasClean,
    showTranslation: !keepOriginal,
  };
}

export function pageStatus(page) {
  if (!page) return "empty";
  if (keepOriginalEnabled(page)) return "kept";
  const regions = Array.isArray(page.regions) ? page.regions : [];
  if (!regions.length) return "empty";
  const active = regions.filter((r) => !r?.style?.keep);
  if (!active.length) return "done";
  const translated = active.filter((r) => (r.text || "").trim()).length;
  if (translated === 0) return "none";
  if (translated < active.length) return "partial";
  return "done";
}

export function pageMatchesFilter(page, filter) {
  if (!page || page.pending) return false;
  if (filter === "ai") return !keepOriginalEnabled(page) && !!page.cleanBlob;
  return !filter || pageStatus(page) === filter;
}
