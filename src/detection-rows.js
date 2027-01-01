import { intersectArea, rectRight, unionRects } from "./util.js";
import { uiTextIn } from "./ui-locale.js";

export const MAX_ROW_ANALYSIS_PIXELS = 262144;
// Preserve the per-read limit even on high-resolution pages. A full-width
// table can exceed the limit while each individual row is cheap to analyse.
const MAX_BLOCK_PIXELS = 32 * MAX_ROW_ANALYSIS_PIXELS;
const MAX_PAGE_PIXELS = 2 * MAX_BLOCK_PIXELS;
const MAX_CROP_SIDE = 8192;
const MAX_EXTRA_ROWS = 1024;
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

  return projectInkRows(width, height, () => rgba);
}

function brightPixel(rgba, k) {
  return rgba[k] * 0.299 + rgba[k + 1] * 0.587 + rgba[k + 2] * 0.114 >= 128;
}

// Accumulate both possible ink polarities. Choose once for the whole crop,
// never per strip: a stripe through the middle of a glyph has different
// density from the surrounding whitespace. A failed read discards all strips.
function projectInkRows(width, height, readStrip) {
  const projection = () => ({
    rowPixels: new Uint32Array(height),
    rowMin: new Int32Array(height).fill(width),
    rowMax: new Int32Array(height).fill(-1),
  });
  const darkRows = projection(), lightRows = projection();
  const step = Math.floor(MAX_ROW_ANALYSIS_PIXELS / width);
  let bright = 0;
  for (let top = 0; top < height; top += step) {
    const rows = Math.min(step, height - top);
    const rgba = readStrip(top, rows);
    if (rgba?.length !== width * rows * 4) return [];
    for (let y = top, k = 0; y < top + rows; y++) {
      for (let x = 0; x < width; x++, k += 4) {
        const light = brightPixel(rgba, k);
        if (light) bright++;
        if (rgba[k + 3] < 32) continue;
        const band = light ? lightRows : darkRows;
        if (!band.rowPixels[y]++) band.rowMin[y] = x;
        band.rowMax[y] = x;
      }
    }
  }
  const { rowPixels, rowMin, rowMax } = bright * 2 <= width * height ? lightRows : darkRows;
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

// A detector may return a full row and its chapter/title/page cells at
// different confidence scores. IoU cannot distinguish this from separate
// objects. Require the same nested pattern on multiple distinct baselines.
function nestedOnLine(line, cell) {
  const h = Math.min(line.h, cell.h);
  return cell !== line && cell.w <= line.w &&
    Math.max(line.h, cell.h) <= h * 2.5 &&
    Math.abs(line.y + line.h / 2 - cell.y - cell.h / 2) <= 0.4 * h &&
    cell.x >= line.x - h && cell.x + cell.w <= line.x + line.w + h;
}

// An edge label is small and sits against the start or end of a long line.
// An inset caption in unrelated text is not evidence of a table.
function edgeCells(line, cells) {
  const small = cells.filter(c => c.w <= line.w / 3);
  return {
    left: small.filter(c => Math.abs(c.x - line.x) <= line.h),
    right: small.filter(c => Math.abs(rectRight(c) - rectRight(line)) <= line.h),
  };
}

// Confirm a single row of ink in the union, using a one-pixel strip above
// and below to identify the background even for a tightly cropped bold line.
// A failed read, ambiguous polarity or multiple baselines keeps the inputs.
function rowInk({ x, y, w, h }, read) {
  const pixels = read(x, y - 1, w, h + 2);
  if (!pixels) return null;
  let bright = 0;
  for (const row of [0, h + 1]) {
    for (let i = 0; i < w; i++) {
      const k = (row * w + i) * 4;
      if (pixels[k + 3] < 32) return null;
      if (brightPixel(pixels, k)) bright++;
    }
  }
  if (bright > 0.2 * w && bright < 1.8 * w) return null;
  const lightInk = bright < w;
  const ink = new Uint8Array(w);
  let top = -1, bottom = -1;
  for (let j = 0, k = w * 4; j < h; j++) {
    for (let i = 0; i < w; i++, k += 4) {
      if (pixels[k + 3] < 32 || brightPixel(pixels, k) !== lightInk) continue;
      if (bottom >= 0 && j - bottom - 1 > MERGE_DIACRITIC_GAP) return null;
      if (top < 0) top = j;
      bottom = j;
      ink[i] = 1;
    }
  }
  if (top < 0 || bottom - top + 1 < MIN_BAND_HEIGHT) return null;
  return { ink, y: y + top, h: bottom - top + 1 };
}

// Split only at whitespace next to a recognized edge label. All intervening
// ink belongs to the title even if the detector never returned a title box.
// Without a safe gutter keep that part on one line instead of clipping it.
function tableCells({ line, cells, left, right }, read) {
  const box = unionRects([line, ...cells]);
  const x = Math.floor(box.x), y = Math.floor(box.y);
  const w = Math.ceil(rectRight(box)) - x, h = Math.ceil(box.y + box.h) - y;
  const view = rowInk({ x, y, w, h }, read);
  if (!view) return null;
  const { ink } = view;
  const start = ink.indexOf(1), end = ink.lastIndexOf(1) + 1;
  if (end - start < 0.7 * line.w) return null;
  const ranges = [];
  let from = start;
  for (let a = start; a < end;) {
    if (ink[a]) { a++; continue; }
    let b = a + 1;
    while (b < end && !ink[b]) b++;
    // 3px of region margin + up to 8px of OCR padding. Never let the
    // eventual crop reach the neighboring column.
    if (b - a >= Math.max(11, h * 0.5) &&
        (left.some(c => Math.abs(x + a - rectRight(c)) <= h) ||
         right.some(c => Math.abs(x + b - c.x) <= h))) {
      ranges.push([from, a]);
      from = b;
    }
    a = b;
  }
  ranges.push([from, end]);
  if (ranges.length > 3) return null;
  return ranges.map(([a, b]) => ({ ...line, x: x + a, y: view.y, w: b - a, h: view.h }));
}

const centerX = r => r.x + r.w / 2;
const centerY = r => r.y + r.h / 2;

function sameBand(a, b) {
  const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return overlap >= 0.25 * Math.min(a.h, b.h) &&
    Math.abs(centerY(a) - centerY(b)) <= Math.max(2, 0.55 * Math.max(a.h, b.h));
}

function bands(rows) {
  const out = [];
  for (const row of [...rows].sort((a, b) => centerY(a) - centerY(b) || a.x - b.x)) {
    const band = out.find(items => sameBand(items[0], row));
    if (band) band.push(row);
    else out.push([row]);
  }
  return out.map(items => items.sort((a, b) => a.x - b.x));
}

// Complete rows vote for column gutters. A missing edge detection can leave
// one wide cell spanning several columns; split it only when the inferred
// matrix boundaries and real whitespace both agree, never by cutting glyphs.
function matrixTableRows(dets, read) {
  const rows = dets.filter(det => det?.cls === "text_free" && finiteRect(det));
  if (rows.length < 3 * MIN_ROW_BANDS) return dets;

  const rowBands = bands(rows);
  const cohorts = [];
  for (const cells of rowBands.filter(items => items.length >= MIN_ROW_BANDS)) {
    const tolerance = Math.max(6, 0.8 * median(cells.map(cell => cell.h)));
    const compatible = (a, b) => a.length === b.length && a.every((cell, i) =>
      Math.abs(cell.x - b[i].x) <= tolerance ||
      Math.abs(rectRight(cell) - rectRight(b[i])) <= tolerance ||
      Math.abs(centerX(cell) - centerX(b[i])) <= tolerance);
    const cohort = cohorts.find(group => group.rows.every(row => compatible(row, cells)));
    if (cohort) cohort.rows.push(cells);
    else cohorts.push({ rows: [cells] });
  }
  const cohort = cohorts.filter(group => group.rows.length >= MIN_ROW_BANDS)
    .sort((a, b) => b.rows.length - a.rows.length ||
      a.rows[0][0].y - b.rows[0][0].y)[0];
  if (!cohort) return dets;

  const columns = cohort.rows[0].length;
  const boundaries = [];
  for (let column = 0; column < columns - 1; column++) {
    const right = Math.max(...cohort.rows.map(row => rectRight(row[column])));
    const left = Math.min(...cohort.rows.map(row => row[column + 1].x));
    if (right >= left) return dets;
    boundaries.push((right + left) / 2);
  }
  const cellRows = rowBands.map(cells => {
    let next = 0;
    const spans = [];
    for (const cell of cells) {
      const first = boundaries.filter(boundary => boundary <= cell.x).length;
      const last = Math.max(first, boundaries.filter(boundary => boundary < rectRight(cell)).length);
      if (first !== next || last >= columns) return null;
      spans.push({ cell, first, last, internal: boundaries.slice(first, last) });
      next = last + 1;
    }
    return next === columns ? spans : null;
  }).filter(Boolean);

  const replacements = new Map();
  for (const spans of cellRows) {
    for (const span of spans) {
      if (!span.internal.length) continue;
      const view = rowInk(span.cell, read);
      if (!view) continue;
      const minGap = Math.max(11, view.h * 0.5);
      const start = view.ink.indexOf(1);
      const end = view.ink.lastIndexOf(1) + 1;
      const gaps = [];
      for (let x = start; x < end;) {
        if (view.ink[x]) { x++; continue; }
        let gapEnd = x + 1;
        while (gapEnd < end && !view.ink[gapEnd]) gapEnd++;
        if (gapEnd - x >= minGap) gaps.push({ start: x, end: gapEnd, mid: (x + gapEnd) / 2 });
        x = gapEnd;
      }
      const cuts = [];
      let valid = true;
      for (const boundary of span.internal) {
        const target = boundary - Math.floor(span.cell.x);
        const gap = gaps.filter(item => !cuts.includes(item))
          .sort((a, b) => Math.abs(a.mid - target) - Math.abs(b.mid - target))[0];
        if (!gap) { valid = false; break; }
        cuts.push(gap);
      }
      if (!valid) continue;
      cuts.sort((a, b) => a.start - b.start);
      const pieces = [];
      let from = start;
      for (const cut of cuts) {
        if (cut.start <= from || cut.end >= end) { valid = false; break; }
        pieces.push({ ...span.cell, x: Math.floor(span.cell.x) + from, y: view.y,
          w: cut.start - from, h: view.h });
        from = cut.end;
      }
      if (!valid) continue;
      pieces.push({ ...span.cell, x: Math.floor(span.cell.x) + from, y: view.y,
        w: end - from, h: view.h });
      replacements.set(span.cell, pieces);
    }
  }
  if (!replacements.size) return dets;
  return dets.flatMap(det => replacements.get(det) ?? [det]);
}

function ownTableRows(dets, read) {
  const free = dets.filter(d => d?.cls === "text_free" && finiteRect(d));
  if (free.length < 2 * MIN_ROW_BANDS) return dets;
  const protectedBoxes = dets.filter(d => d?.cls !== "text_free" && finiteRect(d));
  const candidates = [];
  for (const line of free) {
    if (line.w < 8 * line.h || protectedBoxes.some(box => intersectArea(line, box) > 0)) continue;
    const cells = free.filter(c => nestedOnLine(line, c));
    const { left, right } = edgeCells(line, cells);
    if (left.length || right.length) candidates.push({ line, cells, left, right });
  }
  if (candidates.length < MIN_ROW_BANDS) return matrixTableRows(dets, read);
  const byY = [...candidates].sort((a, b) => a.line.y - b.line.y);
  const replacement = new Map();
  // Handle a containing row before any nested title, irrespective of scores.
  candidates.sort((a, b) => b.line.w - a.line.w);
  for (const candidate of candidates) {
    const { line, cells, left, right } = candidate;
    if (replacement.has(line) || cells.some(c => replacement.has(c))) continue;
    let count = 0, bottom = -Infinity;
    for (const peer of byY) {
      if (peer.line.y < bottom ||
          !(left.length && peer.left.length || right.length && peer.right.length) ||
          Math.abs(peer.line.x - line.x) > 0.1 * line.w ||
          Math.abs(rectRight(peer.line) - rectRight(line)) > 0.1 * line.w) continue;
      bottom = peer.line.y + peer.line.h;
      if (++count >= MIN_ROW_BANDS) break;
    }
    if (count < MIN_ROW_BANDS) continue;
    const rows = tableCells(candidate, read);
    if (!rows) continue;
    replacement.set(line, rows);
    for (const cell of cells) replacement.set(cell, []);
  }
  return matrixTableRows(dets.flatMap(d => replacement.get(d) ?? [d]), read);
}

// The detector occasionally groups an entire TOC column into one text_free
// box. Split only strongly separated horizontal rows; bubbles, single lines,
// vertical CJK columns and normally spaced paragraphs stay untouched.
export function splitTextDetectionRows(dets, width, height, readPixels, { tileLarge = false } = {}) {
  if (!Array.isArray(dets) || typeof readPixels !== "function" ||
      !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return Array.isArray(dets) ? dets.slice() : dets;
  }
  const pageW = Math.floor(width);
  const pageH = Math.floor(height);
  const out = [];
  let remaining = MAX_PAGE_PIXELS, extraRows = MAX_EXTRA_ROWS;
  function read(x, y, w, h) {
    if (x < 0 || y < 0 || x + w > pageW || y + h > pageH || w > MAX_CROP_SIDE || h > MAX_CROP_SIDE ||
        w * h > MAX_ROW_ANALYSIS_PIXELS || w * h > remaining) return null;
    remaining -= w * h;
    try {
      const pixels = readPixels(x, y, w, h);
      return pixels?.length === w * h * 4 ? pixels : null;
    } catch {
      return null;
    }
  }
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
    if (w < 5 || h < MIN_SPLIT_HEIGHT || w > MAX_CROP_SIDE || h > MAX_CROP_SIDE ||
        w * h > remaining || w * h > (tileLarge ? MAX_BLOCK_PIXELS : MAX_ROW_ANALYSIS_PIXELS)) {
      out.push(det);
      continue;
    }
    const bands = projectInkRows(w, h, (top, rows) => read(x, y + top, w, rows));
    if (!rowSplitEligible(bands, w, h) || bands.length - 1 > extraRows) {
      out.push(det);
      continue;
    }
    extraRows -= bands.length - 1;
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
  return ownTableRows(out, read);
}

// Browser adapter: crops are read lazily, so ordinary pages allocate no
// analysis canvas unless a tall standalone box or repeated row overlap warrants it.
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
    if (!ctx) throw new Error(uiTextIn(null, "canvas-2d-khong-kha-dung"));
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(image, x, y, w, h, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };
  return splitTextDetectionRows(dets, W, H, readPixels, { tileLarge: true });
}
