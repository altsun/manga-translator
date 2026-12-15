import { inkMaskRuns } from "./ink-mask.js";
import {
  cleanupCrop,
  chooseCleanup,
  detectedEraseEligible,
  fallbackEraseShape,
  isDetectedTextRegion,
} from "./cleanup-policy.js";

// Explicit bubble/none options and manually drawn shapes retain their own policy.
export function usesDetectedInk(r) {
  return isDetectedTextRegion(r) &&
    r.style?.eraseMode === "text";
}

export function detectedInkFill(r, width, height, readPixels) {
  if (!detectedEraseEligible(r, { requireText: true })) return null;
  const fallback = fallbackEraseShape(r);
  if (!fallback) return null;
  if (r.shape !== "rect" || r.rot) return fallback;
  const crop = cleanupCrop(r, width, height);
  if (!crop || crop.w < 5 || crop.h < 5 || crop.w * crop.h > 262144) return fallback;
  let runs = null;
  try {
    runs = inkMaskRuns(
      readPixels(crop.x, crop.y, crop.w, crop.h),
      crop.w,
      crop.h,
      { focus: crop.focus },
    );
  } catch {
    // An unreadable sample uses the bounded text-box fallback below.
  }
  const choice = chooseCleanup(runs, fallback);
  if (choice.kind === "runs") return { kind: "runs", x: crop.x, y: crop.y, runs: choice.runs };
  return choice.shape;
}
