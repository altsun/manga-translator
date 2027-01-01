import { keepOriginalEnabled, pageAutomationEligible, pageStatus } from "./page-policy.js";
import { uiTextIn, uiTemplate } from "./ui-locale.js";

const untranslated = (r) => !r.style.keep && !(r.text || "").trim();
export const needsAutoOcr = (r) => untranslated(r) && !(r.source || "").trim();

// A translated page may still need its cleanup retried. Do not enqueue arbitrary
// manually translated pages or repeat successful work on the rest of a chapter.
const retryCleanup = new WeakSet();
function setCleanupRetry(page, enabled) {
  if (enabled) {
    page.cleanupRetryPending = true;
    retryCleanup.add(page);
  } else {
    delete page.cleanupRetryPending;
    retryCleanup.delete(page);
  }
}
export function needsAutomation(page) {
  return pageAutomationEligible(page) &&
    (pageStatus(page) !== "done" ||
      ((retryCleanup.has(page) || page.cleanupRetryPending === true) && !page.cleanBlob));
}
export function markCleanupRetry(page) {
  if (page && !page.cleanBlob) setCleanupRetry(page, true);
}
export function clearCleanupRetry(page) {
  if (page) setCleanupRetry(page, false);
}

// Never infer success from a handler resolving: providers may yield blanks,
// incomplete maps or no output. A cleanup raster is page-wide, so postpone it
// until every non-kept region has a replacement. Retrying reads current inputs.
export async function processAutomaticPage(page, { detect, ocr, translate, cleanup, offline, needsKey, isCurrent }) {
  const stale = () => !pageAutomationEligible(page) || !isCurrent();
  const interrupted = { status: "interrupted" };
  // Compare only fields that providers consume, or whose edit would make
  // their output unsafe to apply. Do not persist responses into an old model.
  const input = (r) => JSON.stringify([
    r.source, r.text, r.x, r.y, r.w, r.h, r.shape, r.rot, r.quad, r.bubble, r.style.keep,
  ]);
  let publicationCancelled = false;
  function runStage(handler, options) {
    const regions = [...page.regions];
    const inputs = regions.map(input);
    return handler(page, {
      ...options,
      canPublish: () => {
        if (stale() || regions.length !== page.regions.length ||
            regions.some((r, i) => r !== page.regions[i] || input(r) !== inputs[i])) {
          publicationCancelled = true;
        }
        return !publicationCancelled;
      },
    });
  }
  const stopped = () => stale() || publicationCancelled;
  let stage = "detect";
  try {
    if (keepOriginalEnabled(page)) return { status: "kept" };
    if (stale()) return interrupted;
    if (needsKey() && (!page.regions.length || page.regions.some(untranslated))) {
      return { stage: "translate", status: "key" };
    }
    if (!page.regions.length) {
      const ok = await runStage(detect);
      if (stopped()) return interrupted;
      if (!ok) return { stage, status: "failed" };
      if (!page.regions.length) return { stage, status: "empty" };
    }
    if (!page.regions.some((r) => !r.style.keep)) return { status: "kept" };

    if (offline && page.regions.some(needsAutoOcr)) {
      stage = "ocr";
      const ok = await runStage(ocr, { missingOnly: true });
      if (stopped()) return interrupted;
      const missing = page.regions.filter(needsAutoOcr).length;
      if (!ok || missing) return { stage, status: ok ? "partial" : "failed", missing };
    }
    if (page.regions.some(untranslated)) {
      stage = "translate";
      const ok = await runStage(translate);
      if (stopped()) return interrupted;
      const missing = page.regions.filter(untranslated).length;
      if (!ok || missing) return { stage, status: ok ? "partial" : "failed", missing };
    }

    stage = "cleanup";
    setCleanupRetry(page, false);
    const pendingReview = (page.regions || []).filter((region) =>
      region?.cleanupReview?.status === "pending").length;
    if (pendingReview) return { stage, status: "review", review: pendingReview, skipped: 0 };
    if (!page.regions.some((r) => !r.style.keep && r.style.eraseMode !== "none")) {
      return { status: "done" };
    }
    if (page.cleanBlob) return { stage, status: "preserved" };
    setCleanupRetry(page, true);
    const result = await runStage(cleanup, { automatic: true });
    if (stopped()) return interrupted;
    if (!result || result.failed) return { stage, status: "failed" };
    if (result.review) {
      setCleanupRetry(page, false);
      return { stage, status: "review", review: result.review, skipped: result.skipped || 0 };
    }
    if (result.skipped) return { stage, status: "partial", skipped: result.skipped };
    if (result.processed === 0) {
      setCleanupRetry(page, false);
      return { stage, status: "no-targets" };
    }
    if (!page.cleanBlob || page.regions.some(untranslated)) return { stage, status: "failed" };
    setCleanupRetry(page, false);
    return { status: "done" };
  } catch {
    return { stage, status: "failed" };
  }
}

export function automaticMessage(result) {
  const { status, stage, missing, skipped } = result;
  if (status === "done") return uiTextIn(null, "tu-dong-xong-trang-nay");
  if (status === "kept") return uiTextIn(null, "giu-nguyen-trang-hoac-moi-vung");
  if (status === "interrupted") return uiTextIn(null, "da-dung-vi-trang-hoac-nguon-dich-thay-doi");
  if (status === "no-targets") return uiTextIn(null, "da-dich-khong-co-vung-phu-hop-de-xoa-chu");
  if (status === "key") return uiTextIn(null, "thieu-gemini-api-key-nhap-key-trong-menu-hoac-ch");
  if (status === "empty") return uiTextIn(null, "khong-phat-hien-duoc-vung-nao");
  if (status === "preserved") return uiTextIn(null, "da-co-ban-dich-giu-nen-da-chinh-dung-xoa-chu-ai-");
  if (status === "review") return uiTemplate("da-dich-0-vung-can-duyet-nen-mo-duyet-nen-de-xem", undefined, result.review);
  if (skipped) return uiTemplate("chua-luu-nen-moi-0-vung-kho-tach-chu-thu-lai-hoa", undefined, skipped);
  if (stage === "cleanup") return uiTextIn(null, "da-dich-chua-xoa-duoc-chu-bam-tu-dong-de-thu-lai");
  if (stage === "detect") return uiTextIn(null, "loi-nhan-dien-bam-tu-dong-de-thu-lai");
  const label = stage === "ocr" ? "OCR" : uiTextIn(null, "dich-6");
  return missing
    ? uiTemplate("0-chua-xong-1-vung-chua-xoa-chu-bam-tu-dong-de-thu-lai", undefined, label, missing)
    : uiTemplate("0-chua-xong-chua-xoa-chu-bam-tu-dong-de-thu-lai", undefined, label);
}
