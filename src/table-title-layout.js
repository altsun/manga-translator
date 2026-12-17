import {
  applyTransform, effectiveTextSize, fontString, pageTranslationRegion, regionBounds, regionTextTransform,
} from "./regions.js";

const MIN_ROWS = 3;
const MAX_REGIONS = 512;
const MIN_SIZE = 7;
const MAX_SIZE = 160;
const GUTTER = 4;
const MAX_CELL_LENGTH = 2048;
const ROLES = ["chapter", "title", "label"];
const CLOSING_DELIMITER = /[\]\)}」』〉》】〕〗］）｝»”]$/u;

const right = r => r.x + r.w;
const bottom = r => r.y + r.h;
const midY = r => r.y + r.h / 2;
const finiteBox = r => r && [r.x, r.y, r.w, r.h, right(r), bottom(r)].every(Number.isFinite) &&
  r.w > 0 && r.h > 0;
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const sameBand = (a, b) => Math.abs(midY(a) - midY(b)) <= Math.max(2, 0.55 * Math.max(a.h, b.h)) &&
  Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) >= 0.25 * Math.min(a.h, b.h);

function pageNumber(region) {
  for (const value of [region.source, region.text]) {
    if (typeof value !== "string" || value.length > 32) continue;
    const match = value.normalize("NFKC").match(/^[.\s·…]*([0-9]{1,5})[.\s·…]*$/u);
    if (match) return Number(match[1]);
  }
  return null;
}

// The detector may leave one source rectangle over a TOC title and its
// page number. Recover only a separated terminal page token present with the
// same number in both strings; digits attached to a word stay in the title.
// Source OCR may append a full stop to the number, but rendered text may not.
function terminalNumber(value, { source = false } = {}) {
  if (typeof value !== "string" || value.length > MAX_CELL_LENGTH || /[\r\n\u2028\u2029]/u.test(value)) return null;
  const core = source ? value.replace(/[.\u3002\uff0e\u00b7\u2026\s]+$/u, "") : value.replace(/\s+$/u, "");
  const match = core.match(/([0-9０-９]+)$/u);
  if (!match || match[1].length > 5) return null;
  const prefix = core.slice(0, -match[1].length);
  if (!prefix || /[\p{L}\p{N}]$/u.test(prefix)) return null;
  const body = prefix.replace(/[^\S\r\n]+$/u, "");
  if (!body.trim()) return null;
  const separator = prefix.slice(body.length);
  if (!separator && !CLOSING_DELIMITER.test(body)) return null;
  return { body, separator, digits: match[1], number: Number(match[1].normalize("NFKC")) };
}

function fusedContentsTitle(title, chapter, rights, seeds, anchors, height, pitch) {
  const style = title.style;
  if (!chapter || title.custom || title.translationPosition || !style?.autoFit || style.keep ||
      style.prefix || style.suffix ||
      (style.align === "right" || (style.align === "left" && columnAlignment(seeds, "title") !== "left")) ||
      Math.abs(right(title) - anchors.label) > Math.max(6, 1.25 * height) ||
      rights.some(r => r !== title && sameBand(r, title))) return null;
  const source = terminalNumber(title.source, { source: true });
  const translated = terminalNumber(title.text);
  if (!source || !translated || source.number !== translated.number) return null;
  const y = midY(title);
  const previous = seeds.findLast(row => midY(row.title) < y);
  const next = seeds.find(row => midY(row.title) > y);
  const neighborLimit = Math.min(2 * pitch, 5 * height);
  if (!previous || !next || y - midY(previous.title) > neighborLimit ||
      midY(next.title) - y > neighborLimit ||
      !(previous.number < source.number && source.number < next.number)) return null;
  // Temporary layout cell only: it will never become a guide, OCR target,
  // erase region, selection, or serialized project record.
  const w = Math.max(...seeds.map(row => row.label.w));
  const label = {
    x: anchors.label - w, y: title.y, w, h: title.h,
    style, source: source.digits, text: translated.digits,
  };
  return { ...translated, label };
}

function isTableCell(r, page) {
  return r?.cls === "text_free" && r.shape === "rect" && !r.rot && !r.bubble &&
    finiteBox(r) && r.x >= 0 && r.y >= 0 && right(r) <= page.width && bottom(r) <= page.height;
}

function nearbyEdges(a, b) {
  const tolerance = Math.max(4, Math.min(a.title.h, b.title.h) * 1.1);
  return Math.abs(a.chapter.x - b.chapter.x) <= tolerance &&
    Math.abs(a.title.x - b.title.x) <= tolerance &&
    Math.abs(right(a.label) - right(b.label)) <= tolerance;
}

// A wrong OCR result shouldn't split the whole table. Look for a monotone
// subsequence among nearby corroborating numeric labels, not consecutive IDs.
function increasingLabels(rows) {
  const chain = [];
  for (const row of rows) {
    const at = chain.findIndex(value => value >= row.number);
    if (at < 0) chain.push(row.number);
    else chain[at] = row.number;
  }
  return chain.length;
}

function tableGroups(regions, page) {
  const cells = regions.filter(r => isTableCell(r, page));
  if (cells.length < 3 * MIN_ROWS) return [];
  const numbers = new Map(cells.map(r => [r, pageNumber(r)]));
  const seeds = [];
  for (const label of cells) {
    const number = numbers.get(label);
    if (number === null || label.w > 6 * label.h) continue;
    const left = cells.filter(r => r.x < label.x && sameBand(r, label)).sort((a, b) => a.x - b.x);
    const previousTable = left.findLastIndex(r => numbers.get(r) !== null);
    const preceding = left.slice(previousTable + 1);
    if (preceding.length !== 2) continue;
    const [chapter, title] = preceding;
    // Minor detector padding can touch, but overlapping text hypotheses
    // aren't reliable evidence of separate source columns.
    const slack = Math.min(3, label.h / 6);
    if (right(chapter) > title.x + slack || right(title) > label.x + slack ||
        title.w < 1.25 * title.h) continue;
    seeds.push({ chapter, title, label, number });
  }
  seeds.sort((a, b) => midY(a.title) - midY(b.title) || a.title.x - b.title.x);
  const clusters = [];
  for (const seed of seeds) {
    let group = clusters.find(group => {
      const prev = group.at(-1);
      return nearbyEdges(seed, group[0]) && nearbyEdges(seed, prev) &&
        midY(seed.title) > midY(prev.title) &&
        midY(seed.title) - midY(prev.title) <= 9 * Math.max(seed.title.h, prev.title.h);
    });
    if (!group) clusters.push(group = []);
    group.push(seed);
  }

  const groups = [];
  const claimed = new Set();
  for (const seed of clusters.sort((a, b) => b.length - a.length)) {
    const sequence = increasingLabels(seed);
    if (sequence < MIN_ROWS || sequence / seed.length < 0.6) continue;
    const anchors = Object.fromEntries(ROLES.map(role => [role, median(seed.map(row =>
      role === "label" ? right(row.label) : row[role].x))]));
    const height = median(seed.map(row => row.title.h));
    const tol = Math.max(4, 1.1 * height);
    const firstY = midY(seed[0].title);
    const lastY = midY(seed.at(-1).title);
    const pitch = median(seed.slice(1).map((row, i) => midY(row.title) - midY(seed[i].title)));
    // Don't misclassify the next column when the chapter/title boxes are very
    // close. Trusted seed rows are retained even with atypical padded edges.
    const rights = cells.filter(r => Math.abs(right(r) - anchors.label) <= tol &&
      r.w <= 6 * r.h && r.x > anchors.title + tol);
    const lefts = cells.filter(r => Math.abs(r.x - anchors.chapter) <= tol && r.x < anchors.title);
    const confirmed = new Map(seed.map(row => [row.title, row]));
    const rows = [];
    for (const title of cells) {
      if (claimed.has(title) || numbers.get(title) !== null ||
          Math.abs(title.x - anchors.title) > tol ||
          midY(title) < firstY - Math.min(pitch, 3 * height) ||
          midY(title) > lastY + Math.min(pitch, 3 * height)) continue;
      const original = confirmed.get(title);
      const nearest = (candidates, side) => {
        const inBand = candidates.filter(r => r !== title && !claimed.has(r) && sameBand(r, title) &&
          (side === "left" ? right(r) <= title.x + Math.min(3, height / 6)
            : r.x >= right(title) - Math.min(3, height / 6)));
        return inBand.length === 1 ? inBand[0] : null;
      };
      const chapter = original?.chapter && !claimed.has(original.chapter)
        ? original.chapter : nearest(lefts, "left");
      const observedLabel = original?.label && !claimed.has(original.label)
        ? original.label : nearest(rights, "right");
      const fused = observedLabel ? null : fusedContentsTitle(title, chapter, rights, seed, anchors, height, pitch);
      const label = observedLabel ?? fused?.label ?? null;
      if (!chapter && !label) continue;
      if (!original && (title.x <= anchors.chapter ||
          (!fused && right(title) > anchors.label) || title.w < 1.25 * title.h ||
          !seed.some(row => Math.abs(midY(row.title) - midY(title)) <= Math.min(2 * pitch, 5 * height)))) continue;
      rows.push({ chapter, title, label, fused });
    }
    // Ambiguous pairs in a single row aren't assigned automatic style.
    const distinct = rows.filter(row => !rows.some(other => other !== row && sameBand(row.title, other.title)));
    if (distinct.length < MIN_ROWS) continue;
    for (const row of distinct) for (const role of ROLES) if (row[role]) claimed.add(row[role]);
    groups.push({ rows: distinct, seed, anchors });
  }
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
      if (finiteBox(box)) obstacles.push({ region: r, box, moved: true });
    }
  }
  return obstacles;
}

function columnAlignment(seed, role) {
  const boxes = seed.map(row => row[role]);
  const spread = values => Math.max(...values) - Math.min(...values);
  const left = spread(boxes.map(r => r.x)), end = spread(boxes.map(right));
  const evidence = Math.max(2, 0.12 * median(boxes.map(r => r.h)));
  if (left + evidence <= end) return "left";
  if (end + evidence <= left) return "right";
  return "center";
}

// Partition horizontally using existing source bounds, so a projected chapter,
// title and label can never borrow the same space, even with a missing cell.
function slotFor(row, role, group, align, page, obstacles) {
  const r = row[role];
  const titleEdge = Math.min(group.anchors.title, row.title.x);
  const labelEnd = group.anchors.label;
  const labelStart = row.label
    ? Math.min(row.label.x, labelEnd - row.label.w)
    : labelEnd - Math.max(...group.seed.map(peer => peer.label.w));
  const startOfTitle = Math.max(0, titleEdge);
  const endOfTitle = labelStart - GUTTER;
  let lo = role === "title" ? startOfTitle
    : role === "label" ? (row.fused ? labelStart : Math.max(right(row.title) + GUTTER, labelStart)) : 0;
  let hi = role === "chapter" ? startOfTitle - GUTTER
    : role === "title" ? Math.min(endOfTitle, labelEnd) : Math.min(page.width, Math.max(right(r), labelEnd));
  // Actual source and moved/rotated text boxes are barriers; untouched source
  // geometry, independent translations and manually drawn art stay separate.
  for (const { region, box, moved } of obstacles) {
    if (region === r || box.y >= bottom(r) || bottom(box) <= r.y) continue;
    if (right(box) <= r.x) lo = Math.max(lo, Math.min(r.x, right(box) + GUTTER));
    else if (box.x >= right(r)) hi = Math.min(hi, Math.max(right(r), box.x - GUTTER));
    else if (moved || (region !== row.chapter && region !== row.title && region !== row.label)) {
      return { anchor: r.x, maxWidth: 0 };
    }
  }
  // Explicit global left/right styles keep the local source anchor. On the
  // default center policy use a shared original edge only if it really aligns.
  const useSource = r.style.align !== "left" && r.style.align !== "right";
  const groupEdge = align === "left" ? median(group.seed.map(peer => peer[role].x))
    : median(group.seed.map(peer => right(peer[role])));
  const sharedEdge = useSource || (row.fused && role === "title");
  const anchor = align === "left" ? Math.max(lo, sharedEdge ? groupEdge : r.x)
    : align === "right" ? Math.min(hi, sharedEdge ? groupEdge : right(r)) : (r.x + right(r)) / 2;
  const maxWidth = align === "left" ? hi - anchor : align === "right" ? anchor - lo
    : 2 * Math.min(anchor - lo, hi - anchor);
  return { anchor, maxWidth };
}

function oneLineAt(ctx, cell, text, size, slot, align, role) {
  const style = cell.style;
  const lh = size * style.lineHeight;
  if (!(lh <= cell.h)) return null;
  ctx.font = fontString(style, size);
  ctx.textBaseline = "middle";
  ctx.textAlign = align;
  const { width, actualBoundingBoxLeft: left, actualBoundingBoxRight: right,
    actualBoundingBoxAscent: above, actualBoundingBoxDescent: below } = ctx.measureText(text);
  if (![width, left, right, above, below].every(Number.isFinite) || width <= 0) return null;
  const outset = (style.outline ? Math.max(0, style.outlineWidth || 0) / 2 : 0) + 0.5;
  const y = style.valign === "top" ? (lh - cell.h) / 2
    : style.valign === "bottom" ? (cell.h - lh) / 2 : 0;
  if (above + outset - y > cell.h / 2 || below + outset + y > cell.h / 2) return null;
  if (align === "left" && left + outset > 2 || align === "right" && right + outset > 2) return null;
  const inkWidth = align === "left" ? right + outset + 2
    : align === "right" ? left + outset + 2 : 2 * (Math.max(left, right) + outset);
  const w = Math.max(Math.ceil(width + 4), Math.ceil(inkWidth));
  if (w > slot.maxWidth) return null;
  const x = slot.anchor + (align === "left" ? w / 2 : align === "right" ? -w / 2 : 0);
  return {
    role, align, w, h: cell.h,
    placement: { x, y: midY(cell), scale: 1 },
    layout: { size, lines: [text], lh, total: lh },
  };
}

function fitOptions(ctx, row, role, inferred, group, page, obstacles, preferredSize) {
  const cell = row[role];
  const style = cell?.style;
  if (!cell || cell.custom || cell.translationPosition || style?.keep || !style?.autoFit ||
      !Number.isFinite(style.lineHeight) || style.lineHeight <= 0 || !cell.text?.trim()) return null;
  const raw = role === "title" && row.fused
    ? row.fused.body : `${style.prefix || ""}${cell.text}${style.suffix || ""}`;
  if (raw.length > MAX_CELL_LENGTH || /[\r\n\u2028\u2029]/u.test(raw)) return null;
  const text = applyTransform(raw, regionTextTransform(cell)).trim().replace(/\s+/gu, " ");
  const preferred = effectiveTextSize(cell, preferredSize);
  const cap = Math.floor(Math.min(
    Number.isFinite(preferred) && preferred > 0 ? preferred : 24, cell.h, cell.h / style.lineHeight, MAX_SIZE,
  ));
  const align = role === "label" && row.fused ? "right"
    : style.align === "left" || style.align === "right" ? style.align : inferred;
  const slot = slotFor(row, role, group, align, page, obstacles);
  const atSize = size => oneLineAt(ctx, cell, text, size, slot, align, role);
  for (let size = cap; size >= MIN_SIZE; size--) {
    const best = atSize(size);
    if (best) return { cell, best, atSize };
  }
  return null;
}

// Read-only render projection. A TOC column's largest common one-line size
// includes every feasible automatic cell, not just a median-height cohort.
// Uncertain pages, unfit cells and explicit manual style stay on the legacy path.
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
    for (const group of groups) for (const role of ROLES) {
      const align = columnAlignment(group.seed, role);
      const rows = group.rows.filter(row => row[role] && !group.rows.some(other => other !== row &&
        other[role] && other[role].y < bottom(row[role]) && bottom(other[role]) > row[role].y));
      const options = rows.map(row => fitOptions(ctx, row, role, align, group, page, obstacles, preferredSize))
        .filter(Boolean);
      if (options.length < 2) continue;
      const shared = Math.min(...options.map(item => item.best.layout.size));
      for (let size = shared; size >= MIN_SIZE; size--) {
        const projected = options.map(item => item.atSize(size));
        if (!projected.every(Boolean)) continue;
        for (let i = 0; i < options.length; i++) result.set(options[i].cell, projected[i]);
        break;
      }
    }
    for (const group of groups) for (const row of group.rows) {
      if (!row.fused) continue;
      const body = result.get(row.title);
      const label = result.get(row.label);
      result.delete(row.label);
      if (body && label) result.set(row.title, { ...body, fragments: [body, label], separator: row.fused.separator });
      else result.delete(row.title); // Never lose either part on a failed fit.
    }
  } finally {
    ctx.font = font;
    ctx.textAlign = textAlign;
    ctx.textBaseline = textBaseline;
  }
  return result;
}
