import { inkMaskRuns } from "./ink-mask.js";

// Explicit bubble/none options and manually drawn shapes retain their own policy.
export function usesDetectedInk(r) {
  return (r.cls === "text_bubble" || r.cls === "text_free") &&
    r.style?.eraseMode === "text";
}

export function detectedInkFill(r, width, height, readPixels) {
  if (!usesDetectedInk(r) || r.style.keep || r.style.fill === false ||
      !r.text?.trim() || r.shape !== "rect" || r.rot ||
      ![r.x, r.y, r.w, r.h].every(Number.isFinite)) return null;
  const x = Math.max(0, Math.floor(r.x));
  const y = Math.max(0, Math.floor(r.y));
  const w = Math.min(width, Math.ceil(r.x + r.w)) - x;
  const h = Math.min(height, Math.ceil(r.y + r.h)) - y;
  if (w < 5 || h < 5 || w * h > 262144) return null;
  try {
    const runs = inkMaskRuns(readPixels(x, y, w, h), w, h);
    if (runs) return { kind: "runs", x, y, runs };
  } catch {
    // For unreadable image pixels, keep the source rather than filling a box.
  }
  return null;
}

export function detectedInkSvgPath({ x, y, runs }) {
  return runs.map(([dx, dy, w]) => `M${x + dx} ${y + dy}h${w}v1h-${w}z`).join("");
}
