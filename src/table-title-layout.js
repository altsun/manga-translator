import {
  applyTransform, effectiveTextSize, fontString, pageTranslationRegion, regionBounds, regionTextTransform,
} from "./regions.js";

const MIN_ROWS = 3;
const MAX_REGIONS = 512;
const MIN_SIZE = 7;
const MAX_SIZE = 160;
const GUTTER = 4;
const MAX_TITLE_LENGTH = 2048;

const right = r => r.x + r.w;
const bottom = r => r.y + r.h;
const midY = r => r.y + r.h / 2;
const finiteBox = r => r && [r.x, r.y, r.w, r.h, right(r), bottom(r)].every(Number.isFinite) &&
  r.w > 0 && r.h > 0;

function pageNumber(region) {
  for (const value of [region.source, region.text]) {
    if (typeof value !== "string" || value.length > 32) continue;
    const match = value.normalize("NFKC").match(/^[.\s·…]*([0-9]{1,5})[.\s·…]*$/u);
    if (match) return Number(match[1]);
  }
  return null;
}

function isTableCell(r, page) {
  return r?.cls === "text_free" && r.shape === "rect" && !r.rot && !r.bubble &&
    finiteBox(r) && r.x >= 0 && r.y >= 0 && right(r) <= page.width && bottom(r) <= page.height;
}

function tableGroups(regions, page) {
  const cells = regions.filter(r => isTableCell(r, page));
  if (cells.length < 3 * MIN_ROWS) return [];
  const rows = [];
  for (const label of cells) {
    const number = pageNumber(label);
    if (number === null || label.w > 6 * label.h) continue;
    const band = cells.filter(r => Math.abs(midY(r) - midY(label)) <= Math.max(2, 0.4 * Math.min(r.h, label.h)))
      .sort((a, b) => a.x - b.x);
    if (band.length !== 3 || band[2] !== label) continue;
    const [chapter, title] = band;
    if (pageNumber(title) !== null || right(chapter) > title.x || right(title) > label.x ||
        title.w < Math.max(2 * label.h, 1.25 * label.w)) continue;
    rows.push({ chapter, title, label, number });
  }
  rows.sort((a, b) => a.title.y - b.title.y);
  const groups = [];
  let run = [];
  for (const row of rows) {
    const first = run[0];
    const last = run.at(-1);
    const tolerance = Math.max(4, 1.25 * Math.min(row.title.h, first?.title.h ?? row.title.h));
    if (last && (row.number <= last.number || row.title.y < bottom(last.title) ||
        row.title.y - bottom(last.title) > 8 * Math.max(row.title.h, last.title.h) ||
        Math.abs(row.chapter.x - first.chapter.x) > tolerance ||
        Math.abs(row.title.x - first.title.x) > tolerance ||
        Math.abs(right(row.label) - right(first.label)) > tolerance)) {
      if (run.length >= MIN_ROWS) groups.push(run);
      run = [];
    }
    run.push(row);
  }
  if (run.length >= MIN_ROWS) groups.push(run);
  return groups;
}

function obstacleBoxes(regions, page) {
  const obstacles = [];
  for (const r of regions) {
    if (!finiteBox(r)) continue;
    const source = regionBounds(r);
    if (finiteBox(source)) obstacles.push({ region: r, box: source });
    if (r.translationPosition && !r.style?.keep && r.text?.trim()) {
      const translated = pageTranslationRegion(r, page);
      if (!translated || translated === r) continue;
      const box = regionBounds(translated);
      if (finiteBox(box)) obstacles.push({ region: r, box });
    }
  }
  return obstacles;
}

function availableWidth({ title, label }, obstacles) {
  let max = Math.max(right(title), label.x - GUTTER);
  for (const { region, box } of obstacles) {
    if (region === title || box.x >= max + GUTTER || right(box) <= right(title) ||
        box.y >= bottom(title) || bottom(box) <= title.y) continue;
    max = Math.max(right(title), Math.min(max, box.x - GUTTER));
  }
  return max - title.x;
}

// Width for the existing Canvas alignment and 2px side inset. Use both
// typographic advance and ink bounds so accents, italics and outline are not
// accidentally cropped. A conservative subpixel margin protects antialiasing.
function oneLineAt(ctx, title, text, size, maxWidth) {
  const style = title.style;
  const lh = size * style.lineHeight;
  if (!(lh <= title.h)) return null;
  const align = style.align === "left" || style.align === "right" ? style.align : "center";
  ctx.font = fontString(style, size);
  ctx.textBaseline = "middle";
  ctx.textAlign = align;
  const metrics = ctx.measureText(text);
  const { width, actualBoundingBoxLeft: left, actualBoundingBoxRight: right,
    actualBoundingBoxAscent: above, actualBoundingBoxDescent: below } = metrics;
  if (![width, left, right, above, below].every(Number.isFinite) || width <= 0) return null;
  const outset = (style.outline ? Math.max(0, style.outlineWidth || 0) / 2 : 0) + 0.5;
  const y = style.valign === "top" ? (lh - title.h) / 2
    : style.valign === "bottom" ? (title.h - lh) / 2 : 0;
  if (above + outset - y > title.h / 2 || below + outset + y > title.h / 2) return null;
  if (align === "left" && left + outset > 2 || align === "right" && right + outset > 2) return null;
  const inkWidth = align === "left" ? right + outset + 2
    : align === "right" ? left + outset + 2 : 2 * (Math.max(left, right) + outset);
  const w = Math.max(title.w, Math.ceil(width + 4), Math.ceil(inkWidth));
  if (w > maxWidth) return null;
  return {
    w, h: title.h,
    placement: { x: title.x + w / 2, y: midY(title), scale: 1 },
    layout: { size, lines: [text], lh, total: lh },
  };
}

function fitOptions(ctx, row, obstacles, preferredSize) {
  const { title } = row;
  const style = title.style;
  if (title.custom || title.translationPosition || style?.keep || !style?.autoFit ||
      !Number.isFinite(style.lineHeight) || style.lineHeight <= 0 || !title.text?.trim()) return null;
  const raw = `${style.prefix || ""}${title.text}${style.suffix || ""}`;
  // Explicit editor line breaks aren't candidates for single-line layout.
  if (raw.length > MAX_TITLE_LENGTH || /[\r\n\u2028\u2029]/u.test(raw)) return null;
  const text = applyTransform(raw, regionTextTransform(title)).trim().replace(/\s+/gu, " ");
  const preferred = effectiveTextSize(title, preferredSize);
  const cap = Math.floor(Math.min(
    Number.isFinite(preferred) && preferred > 0 ? preferred : 24,
    title.h, title.h / style.lineHeight, MAX_SIZE,
  ));
  const maxWidth = availableWidth(row, obstacles);
  const atSize = size => oneLineAt(ctx, title, text, size, maxWidth);
  for (let size = cap; size >= MIN_SIZE; size--) {
    const best = atSize(size);
    if (best) return { title, best, atSize };
  }
  return null;
}

// Read-only projection: never change source/erase geometry, manual styling,
// translation anchors, or the project archive. Only confirmed TOC title
// columns participate; other cells keep the existing per-region fitter.
export function planTableTitleLayouts(getContext, regions, page, preferredSize) {
  const result = new Map();
  if (!Number.isFinite(page?.width) || !Number.isFinite(page?.height) ||
      page.width <= 0 || page.height <= 0 || regions.length > MAX_REGIONS) return result;
  const groups = tableGroups(regions, page);
  if (!groups.length) return result;
  const ctx = getContext();
  if (!ctx) return result;
  const obstacles = obstacleBoxes(regions, page);
  const { font, textAlign, textBaseline } = ctx;
  try {
    for (const group of groups) {
      const options = group.map(row => fitOptions(ctx, row, obstacles, preferredSize)).filter(Boolean)
        .sort((a, b) => a.best.layout.size - b.best.layout.size);
      if (options.length < MIN_ROWS) continue;
      // Don't let a rare unusually long title force the whole TOC to tiny
      // type. It still renders in one line at its own safe maximum if possible.
      const median = options[Math.floor(options.length / 2)].best.layout.size;
      const core = options.filter(item => item.best.layout.size >= Math.ceil(0.75 * median));
      if (core.length < MIN_ROWS) continue;
      const shared = core[0].best.layout.size;
      // Re-measure every title at the chosen size: fonts needn't scale
      // monotonically (raster hinting and font fallback can change metrics).
      let projected;
      for (let size = shared; size >= Math.ceil(0.75 * median); size--) {
        const fits = core.map(item => item.atSize(size));
        if (fits.every(Boolean)) {
          projected = fits;
          break;
        }
      }
      if (!projected) continue;
      for (let i = 0; i < core.length; i++) result.set(core[i].title, projected[i]);
      for (const item of options) {
        if (!result.has(item.title)) result.set(item.title, item.best);
      }
    }
  } finally {
    ctx.font = font;
    ctx.textAlign = textAlign;
    ctx.textBaseline = textBaseline;
  }
  return result;
}
