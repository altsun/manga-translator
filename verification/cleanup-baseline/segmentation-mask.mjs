import { CLEANUP_CONTEXT, cleanupCrop } from "../../src/cleanup-policy.js";

const MAX_PIXELS = 262144;
const MAX_COMPONENTS = 256;
const CONTRAST = 144;
const MIN_PAPER_SHARE = 50;
const MIN_AREA = 8;
const MAX_AREA = 300;
const MIN_HEIGHT = 7;
const MAX_HEIGHT = 22;
const MIN_LINE_COMPONENTS = 3;

function boxOK(box, width, height) {
  return box && ["x", "y", "width", "height"].every((key) => Number.isInteger(box[key])) &&
    box.x >= 0 && box.y >= 0 && box.width > 0 && box.height > 0 &&
    box.x + box.width <= width && box.y + box.height <= height;
}

const contains = (box, x, y) =>
  box.x <= x && box.y <= y && x < box.x + box.width && y < box.y + box.height;

function inkComponents(values, w, h, isInk) {
  const seen = new Uint8Array(w * h);
  const components = [];
  for (let seed = 0; seed < values.length; seed++) {
    if (seen[seed] || !isInk(values[seed])) continue;
    if (components.length >= MAX_COMPONENTS) return null;
    const queue = [seed];
    seen[seed] = 1;
    let left = w, right = -1, top = h, bottom = -1;
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i];
      const x = p % w, y = Math.floor(p / w);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const q = ny * w + nx;
        if (!seen[q] && isInk(values[q])) {
          seen[q] = 1;
          queue.push(q);
        }
      }
    }
    components.push({ left, right, top, bottom, pixels: queue });
  }
  return components;
}

function eligibleForLine(component, focus, w, h) {
  const cw = component.right - component.left + 1;
  const ch = component.bottom - component.top + 1;
  const count = component.pixels.length;
  if (component.left === 0 || component.top === 0 || component.right === w - 1 ||
      component.bottom === h - 1) return false;
  if (component.right < focus.x || component.left >= focus.x + focus.w ||
      component.bottom < focus.y || component.top >= focus.y + focus.h) return false;
  if (count < MIN_AREA || count > MAX_AREA || ch < MIN_HEIGHT || ch > MAX_HEIGHT) return false;
  return cw * 5 <= ch * 11 && ch <= cw * 4;
}

function candidateLines(components) {
  const sets = new Map();
  for (const anchor of components) {
    const span = anchor.bottom - anchor.top + 1;
    const slack = Math.max(1, Math.floor(span / 9));
    const peers = components.filter((component) =>
      Math.abs(component.top - anchor.top) <= slack &&
      Math.abs(component.bottom - anchor.bottom) <= slack
    ).sort((a, b) => a.left - b.left);
    let group = [];
    const add = () => {
      if (group.length >= MIN_LINE_COMPONENTS && group.includes(anchor)) {
        sets.set(group.map((component) => component.pixels[0]).join(","), group);
      }
      group = [];
    };
    for (const component of peers) {
      if (group.length && component.left - group.at(-1).right > Math.max(3, Math.ceil(span / 2))) add();
      group.push(component);
    }
    add();
  }
  return [...sets.values()];
}

// Benchmark-only selector: threshold segmentation around the dominant paper
// value, bounded component filtering, then a single supported text line. It
// never reads fixture labels and only emits mask membership for one region.
export function segmentationMask({ source, width, height, box, keep = [] }) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
      width * height > MAX_PIXELS || source?.length !== width * height * 4 ||
      !boxOK(box, width, height) || !Array.isArray(keep) ||
      !keep.every((item) => boxOK(item, width, height))) {
    throw new TypeError("invalid segmentation-mask input");
  }
  const crop = cleanupCrop(
    { x: box.x, y: box.y, w: box.width, h: box.height },
    width,
    height,
    CLEANUP_CONTEXT,
  );
  if (!crop || crop.w < 8 || crop.h < 8) return { reason: "unsupported-crop", mask: null };
  const sampled = new Uint8Array(crop.w * crop.h);
  const bins = new Uint32Array(256);
  for (let y = 0; y < crop.h; y++) {
    for (let x = 0; x < crop.w; x++) {
      const p = ((crop.y + y) * width + crop.x + x) * 4;
      const [r, g, b, alpha] = source.subarray(p, p + 4);
      if (alpha !== 255 || Math.max(r, g, b) - Math.min(r, g, b) > 12) {
        return { reason: "non-opaque-or-colored", mask: null };
      }
      const value = (r * 77 + g * 150 + b * 29 + 128) >> 8;
      sampled[y * crop.w + x] = value;
      bins[value]++;
    }
  }
  let mode = 0;
  for (let value = 0; value < 256; value++) if (bins[value] > bins[mode]) mode = value;
  if (bins[mode] * 100 < sampled.length * MIN_PAPER_SHARE ||
      (mode > 64 && mode < 192)) {
    return { reason: "non-flat-paper", mask: null };
  }
  const isInk = (value) => Math.abs(value - mode) > CONTRAST;
  const allComponents = inkComponents(sampled, crop.w, crop.h, isInk);
  if (!allComponents) return { reason: "too-many-components", mask: null };
  const components = allComponents.filter((component) =>
    eligibleForLine(component, crop.focus, crop.w, crop.h));
  const lines = candidateLines(components);
  if (lines.length !== 1) {
    return { reason: lines.length ? "competing-lines" : "no-supported-line", mask: null };
  }
  const mask = new Uint8Array(width * height);
  for (const component of lines[0]) {
    for (const p of component.pixels) {
      const px = crop.x + (p % crop.w);
      const py = crop.y + Math.floor(p / crop.w);
      if (keep.some((item) => contains(item, px, py))) {
        return { reason: "manual-keep-conflict", mask: null };
      }
      mask[py * width + px] = 1;
    }
  }
  return mask.includes(1)
    ? { reason: null, mask }
    : { reason: "no-supported-line", mask: null };
}
