import { assertPageCanvasAlive, pageCanvasContext } from "./render.js";

const MAX_PIXELS = 262144;
const MAX_STROKE_SIZE = 240;
const PAPER_MIN = 245;
const PAPER_VARIATION = 4;
const MAX_RESIDUE_CHROMA = 8;
const MIN_PAPER_SAMPLES = 8;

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

// Detect one near-white tone solely from unpainted pixels touching the
// selected brush mask. If any part of the boundary disagrees, refuse the
// whole operation rather than partially filling or falling back to LaMa.
export function flatBrushPixels(rgba, mask, width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 3 || height < 3 ||
      width * height > MAX_PIXELS || rgba?.length !== 4 * width * height || mask?.length !== rgba.length) return null;
  const selected = i => mask[4 * i] > 127;
  const border = new Set();
  let changed = false;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!selected(i)) continue;
    if (!x || !y || x === width - 1 || y === height - 1) return null;
    const k = 4 * i;
    if (rgba[k + 3] !== 255 || Math.max(rgba[k], rgba[k + 1], rgba[k + 2]) -
        Math.min(rgba[k], rgba[k + 1], rgba[k + 2]) > MAX_RESIDUE_CHROMA) return null;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = i + dy * width + dx;
      if (!selected(j)) border.add(j);
    }
  }
  if (border.size < MIN_PAPER_SAMPLES) return null;
  const low = [255, 255, 255], high = [0, 0, 0];
  let paper;
  for (const i of border) {
    const k = 4 * i, color = [rgba[k], rgba[k + 1], rgba[k + 2]];
    if (rgba[k + 3] !== 255 || Math.min(...color) < PAPER_MIN ||
        Math.max(...color) - Math.min(...color) > PAPER_VARIATION) return null;
    paper ??= color;
    for (let c = 0; c < 3; c++) {
      low[c] = Math.min(low[c], color[c]);
      high[c] = Math.max(high[c], color[c]);
      if (high[c] - low[c] > PAPER_VARIATION) return null;
    }
  }

  const out = new Uint8ClampedArray(rgba);
  for (let i = 0; i < width * height; i++) {
    const k = 4 * i;
    // Leave already-light pixels alone, even if selected. The action removes
    // dark neutral residue; it is not a general-purpose drawing tool.
    if (!selected(i) || Math.max(out[k], out[k + 1], out[k + 2]) >= PAPER_MIN) continue;
    out.set(paper, k);
    changed = true;
  }
  return changed ? out : null;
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
