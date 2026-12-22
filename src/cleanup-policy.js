import { eraseShape } from "./regions.js";

export const CLEANUP_CONTEXT = 6;
export const FALLBACK_PAD = 3;

// Effective cleanup shape of a region (rect/rot/quad), including the padded
// full-box fallback used when only the region geometry is available.
export function shapeFor(r) {
  if (r.shape === "quad" && r.quad) return { kind: "poly", pts: r.quad.map((p) => [p[0], p[1]]) };
  if (r.rot) return { kind: "rect", cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w + 6, h: r.h + 6, rot: r.rot };
  return { kind: "rect", x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6, rot: 0 };
}

export function isDetectedTextRegion(r) {
  return r?.cls === "text_bubble" || r?.cls === "text_free";
}

// `requireText` is used by the synchronous preview. The batch AI cleanup also
// erases untranslated regions when the user explicitly requests it.
export function detectedEraseEligible(r, { requireText = false } = {}) {
  return isDetectedTextRegion(r) &&
    r.style?.eraseMode === "text" &&
    !r.style?.keep &&
    r.style?.fill !== false &&
    (!requireText || !!(r.text || "").trim());
}

// Analyse a few pixels beyond the detector box so antialiased strokes clipped
// by a tight detection are still complete components. The extra margin is
// analysis-only; sparse runs remain the paint mask.
export function cleanupCrop(r, width, height, context = CLEANUP_CONTEXT) {
  if (![r?.x, r?.y, r?.w, r?.h, width, height, context].every(Number.isFinite) ||
      width <= 0 || height <= 0 || r.w <= 0 || r.h <= 0 || context < 1) return null;
  const pageW = Math.floor(width);
  const pageH = Math.floor(height);
  const pad = Math.floor(context);
  const focusX0 = Math.max(0, Math.floor(r.x));
  const focusY0 = Math.max(0, Math.floor(r.y));
  const focusX1 = Math.min(pageW, Math.ceil(r.x + r.w));
  const focusY1 = Math.min(pageH, Math.ceil(r.y + r.h));
  if (focusX1 <= focusX0 || focusY1 <= focusY0) return null;
  const x = Math.max(0, focusX0 - pad);
  const y = Math.max(0, focusY0 - pad);
  const right = Math.min(pageW, focusX1 + pad);
  const bottom = Math.min(pageH, focusY1 + pad);
  return {
    x,
    y,
    w: right - x,
    h: bottom - y,
    focus: {
      x: focusX0 - x,
      y: focusY0 - y,
      w: focusX1 - focusX0,
      h: focusY1 - focusY0,
    },
  };
}

// Rectangular fallback for an ambiguous detected text crop. It is intentionally
// limited to the detected text area (plus a small edge allowance), not the
// surrounding speech bubble.
export function fallbackEraseShape(r) {
  if (!detectedEraseEligible(r)) return null;
  if (r.shape !== "rect" || r.rot) return eraseShape(r);
  if (![r.x, r.y, r.w, r.h].every(Number.isFinite) || r.w <= 0 || r.h <= 0) return null;
  const x = Math.floor(r.x - FALLBACK_PAD);
  const y = Math.floor(r.y - FALLBACK_PAD);
  return {
    kind: "rect",
    x,
    y,
    w: Math.ceil(r.x + r.w + FALLBACK_PAD) - x,
    h: Math.ceil(r.y + r.h + FALLBACK_PAD) - y,
    rot: 0,
  };
}

// A successful sparse run mask stays tight to the glyphs. If analysis cannot
// produce one, an active region always takes the geometric fallback instead of
// silently leaving the original lettering behind.
export function chooseCleanup(runs, fallbackShape) {
  if (Array.isArray(runs) && runs.length) return { kind: "runs", runs };
  return fallbackShape ? { kind: "fallback", shape: fallbackShape } : { kind: "none" };
}
