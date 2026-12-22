import { keepOriginalEnabled, pageAutomationEligible, pageStatus } from "./page-policy.js";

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
  if (status === "done") return "Tự động xong trang này.";
  if (status === "kept") return "Giữ nguyên trang hoặc mọi vùng.";
  if (status === "interrupted") return "Đã dừng vì trang hoặc nguồn dịch thay đổi.";
  if (status === "no-targets") return "Đã dịch, không có vùng phù hợp để xoá chữ.";
  if (status === "key") return "Thiếu Gemini API key. Nhập key trong menu ⋯ hoặc chọn Offline.";
  if (status === "empty") return "Không phát hiện được vùng nào.";
  if (status === "preserved") return "Đã có bản dịch. Giữ nền đã chỉnh; dùng Xoá chữ AI nếu cần làm lại.";
  if (status === "review") return `Đã dịch; ${result.review} vùng cần duyệt nền. Mở Duyệt nền để xem đề xuất.`;
  if (skipped) return `Chưa lưu nền mới: ${skipped} vùng khó tách chữ. Thử lại hoặc dùng Cọ tẩy.`;
  if (stage === "cleanup") return "Đã dịch, chưa xoá được chữ. Bấm Tự động để thử lại.";
  if (stage === "detect") return "Lỗi nhận diện. Bấm Tự động để thử lại.";
  const label = stage === "ocr" ? "OCR" : "Dịch";
  return `${label} chưa xong${missing ? ` (thiếu ${missing} vùng)` : ""}. Chưa xoá chữ. Bấm Tự động để thử lại.`;
}
