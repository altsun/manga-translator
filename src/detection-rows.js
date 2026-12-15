export const MAX_ROW_ANALYSIS_PIXELS = 262144;
export const MIN_SPLIT_HEIGHT = 60;
export const MIN_ROW_BANDS = 3;
export const MAX_SPLIT_ROWS = 200;
export const ROW_GAP_RATIO = 0.9;
export const MIN_ROW_GAP = 7;

const MERGE_DIACRITIC_GAP = 3;
const MIN_BAND_HEIGHT = 3;

function finiteRect(det) {
  return det && [det.x, det.y, det.w, det.h].every(Number.isFinite) &&
    det.w > 0 && det.h > 0;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// Project luminance onto the vertical axis. Detached accents are merged into
// their glyph band, while the much larger blank gaps between TOC rows remain.
export function inkRowBands(rgba, width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 5 || height < 5 || width * height > MAX_ROW_ANALYSIS_PIXELS ||
      rgba?.length !== width * height * 4) return [];

  let bright = 0;
  for (let p = 0; p < width * height; p++) {
    const k = p * 4;
    const lum = rgba[k] * 0.299 + rgba[k + 1] * 0.587 + rgba[k + 2] * 0.114;
    if (lum >= 128) bright++;
  }
  // The crop is mostly background; the minority polarity is lettering.
  const lightInk = bright * 2 <= width * height;
  const rowPixels = new Uint32Array(height);
  const rowMin = new Int32Array(height).fill(width);
  const rowMax = new Int32Array(height).fill(-1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4;
      if (rgba[k + 3] < 32) continue;
      const lum = rgba[k] * 0.299 + rgba[k + 1] * 0.587 + rgba[k + 2] * 0.114;
      if ((lum >= 128) !== lightInk) continue;
      rowPixels[y]++;
      if (x < rowMin[y]) rowMin[y] = x;
      if (x > rowMax[y]) rowMax[y] = x;
    }
  }

  const raw = [];
  for (let y = 0; y < height; y++) {
    if (!rowPixels[y]) continue;
    let end = y + 1;
    while (end < height && rowPixels[end]) end++;
    raw.push({ y, h: end - y });
    y = end - 1;
  }

  const merged = [];
  for (const run of raw) {
    const last = merged.at(-1);
    if (last && run.y - (last.y + last.h) <= MERGE_DIACRITIC_GAP) {
      last.h = run.y + run.h - last.y;
    } else {
      merged.push({ ...run });
    }
  }

  const bands = [];
  const minPixels = Math.max(4, Math.floor(width * 0.02));
  for (const run of merged) {
    if (run.h < MIN_BAND_HEIGHT) continue;
    let pixels = 0;
    let left = width;
    let right = -1;
    for (let y = run.y; y < run.y + run.h; y++) {
      pixels += rowPixels[y];
      if (rowPixels[y]) {
        if (rowMin[y] < left) left = rowMin[y];
        if (rowMax[y] > right) right = rowMax[y];
      }
    }
    if (pixels < minPixels || right < left) continue;
    bands.push({ x: left, y: run.y, w: right - left + 1, h: run.h, pixels });
  }
  return bands;
}

export function rowSplitEligible(bands, width, height) {
  if (!Array.isArray(bands) || bands.length < MIN_ROW_BANDS ||
      bands.length > MAX_SPLIT_ROWS || !Number.isInteger(width) ||
      !Number.isInteger(height) || width < 5 || height < MIN_SPLIT_HEIGHT) return false;
  let previousEnd = -1;
  for (const band of bands) {
    if (!band || ![band.x, band.y, band.w, band.h].every(Number.isFinite) ||
        band.x < 0 || band.y <= previousEnd || band.w <= 0 || band.h <= 0 ||
        band.x + band.w > width || band.y + band.h > height) return false;
    previousEnd = band.y + band.h;
  }
  const gapThreshold = Math.max(MIN_ROW_GAP, Math.ceil(median(bands.map((band) => band.h)) * ROW_GAP_RATIO));
  const gaps = [];
  for (let i = 1; i < bands.length; i++) {
    gaps.push(bands[i].y - (bands[i - 1].y + bands[i - 1].h));
  }
  const strong = gaps.filter((gap) => gap >= gapThreshold).length;
  return strong >= Math.ceil(gaps.length * 0.75);
}

// The detector occasionally groups an entire TOC column into one text_free
// box. Split only strongly separated horizontal rows; bubbles, single lines,
// vertical CJK columns and normally spaced paragraphs stay untouched.
export function splitTextDetectionRows(dets, width, height, readPixels) {
  if (!Array.isArray(dets) || typeof readPixels !== "function" ||
      !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return Array.isArray(dets) ? dets.slice() : dets;
  }
  const pageW = Math.floor(width);
  const pageH = Math.floor(height);
  const out = [];
  for (const det of dets) {
    if (det?.cls !== "text_free" || !finiteRect(det)) {
      out.push(det);
      continue;
    }
    const x = Math.max(0, Math.floor(det.x));
    const y = Math.max(0, Math.floor(det.y));
    const right = Math.min(pageW, Math.ceil(det.x + det.w));
    const bottom = Math.min(pageH, Math.ceil(det.y + det.h));
    const w = right - x;
    const h = bottom - y;
    if (w < 5 || h < MIN_SPLIT_HEIGHT || w * h > MAX_ROW_ANALYSIS_PIXELS) {
      out.push(det);
      continue;
    }
    let pixels;
    try {
      pixels = readPixels(x, y, w, h);
    } catch {
      out.push(det);
      continue;
    }
    if (pixels?.length !== w * h * 4) {
      out.push(det);
      continue;
    }
    const bands = inkRowBands(pixels, w, h);
    if (!rowSplitEligible(bands, w, h)) {
      out.push(det);
      continue;
    }
    for (const band of bands) {
      out.push({
        ...det,
        x: x + band.x,
        y: y + band.y,
        w: band.w,
        h: band.h,
      });
    }
  }
  return out;
}

// Browser adapter: crops are read lazily, so ordinary pages allocate no
// analysis canvas at all unless the detector returned a tall text_free box.
export function splitImageTextDetectionRows(image, dets) {
  const W = image.naturalWidth || image.width;
  const H = image.naturalHeight || image.height;
  let canvas = null;
  let ctx = null;
  const readPixels = (x, y, w, h) => {
    if (!canvas) {
      canvas = document.createElement("canvas");
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    }
    if (!ctx) throw new Error("Canvas 2D không khả dụng.");
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(image, x, y, w, h, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };
  return splitTextDetectionRows(dets, W, H, readPixels);
}
