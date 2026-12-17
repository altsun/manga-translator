import { assertPageCanvasAlive, pageCanvasContext } from "./render.js";
import { flatBrushPixels } from "./flat-brush-policy.js";

const MAX_PIXELS = 262144;
const MAX_STROKE_SIZE = 240;

export { flatBrushPixels };

// Crop the explicit strokes plus two pixels of paper evidence. The crop is
// only for sampling; only the binary brush pixels may be changed.
export function flatBrushBounds(strokes, width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 3 || height < 3) return null;
  let left = width, top = height, right = 0, bottom = 0;
  for (const { size, pts } of strokes) {
    if (!(size > 0 && size <= MAX_STROKE_SIZE) || !Array.isArray(pts) || !pts.length) return null;
    const radius = Math.max(1, size / 2);
    for (const [x, y] of pts) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      left = Math.min(left, Math.floor(x - radius) - 2);
      top = Math.min(top, Math.floor(y - radius) - 2);
      right = Math.max(right, Math.ceil(x + radius) + 2);
      bottom = Math.max(bottom, Math.ceil(y + radius) + 2);
    }
  }
  const x = Math.max(0, left), y = Math.max(0, top);
  const w = Math.min(width, right) - x, h = Math.min(height, bottom) - y;
  return w >= 3 && h >= 3 && w * h <= MAX_PIXELS ? { x, y, w, h } : null;
}

export function repairFlatBrush(image, mask, crop, width, height) {
  if ((image.naturalWidth || image.width) !== width || (image.naturalHeight || image.height) !== height) return null;
  const sample = document.createElement("canvas");
  const sampleCtx = pageCanvasContext(sample, crop.w, crop.h);
  sampleCtx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
  const input = sampleCtx.getImageData(0, 0, crop.w, crop.h);
  const brush = mask.getContext("2d").getImageData(0, 0, crop.w, crop.h);
  const repaired = flatBrushPixels(input.data, brush.data, crop.w, crop.h);
  if (!repaired) return null;

  const output = document.createElement("canvas");
  const ctx = pageCanvasContext(output, width, height);
  ctx.drawImage(image, 0, 0);
  input.data.set(repaired);
  ctx.putImageData(input, crop.x, crop.y);
  assertPageCanvasAlive(ctx, width, height);
  return output;
}
