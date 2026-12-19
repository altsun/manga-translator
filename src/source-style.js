// Deterministic extraction and application of source lettering style.
// Pixels are inspected locally; no source image leaves the browser.
import { enableCustomTextStyle } from "./regions.js";
import {
  SOURCE_TYPOGRAPHY_KEYS as SOURCE_STYLE_KEYS,
  isManualTypographyKey,
  manualTypographyKeys,
  markDetectedTypographyKey,
  markManualTypographyKey,
  normalizeManualStyleKeys as normalizeManualStyleKeysFromPolicy,
} from "./typography-policy.js";

export { SOURCE_STYLE_KEYS };

const MAX_PIXELS = 262144;
const MAX_RING = 6;
const ITALIC_SLOPES = [
  -0.40, -0.35, -0.30, -0.25, -0.20, -0.15, -0.10, -0.05,
  0, 0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.35,
];

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const byteHex = (value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0");

export function rgbToHex(rgb) {
  return `#${byteHex(rgb[0])}${byteHex(rgb[1])}${byteHex(rgb[2])}`;
}

function channelDistance(a, b) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

function medianColor(rgba, pixels) {
  if (!pixels?.length) return null;
  const channels = [[], [], []];
  for (const p of pixels) {
    const i = p * 4;
    channels[0].push(rgba[i]);
    channels[1].push(rgba[i + 1]);
    channels[2].push(rgba[i + 2]);
  }
  return channels.map((values) => {
    values.sort((a, b) => a - b);
    return values[values.length >> 1];
  });
}

function modeColor(rgba, pixels) {
  if (!pixels?.length) return null;
  const counts = new Map();
  for (const p of pixels) {
    const i = p * 4;
    const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let best = -1;
  let bestCount = 0;
  for (const [color, count] of counts) {
    if (count > bestCount || (count === bestCount && color > best)) {
      best = color;
      bestCount = count;
    }
  }
  return best < 0 ? null : [best >> 16, (best >> 8) & 255, best & 255];
}

function dominantColor(rgba, foreground) {
  const counts = new Uint32Array(4096);
  for (let p = 0; p < foreground.length; p++) {
    if (!foreground[p]) continue;
    const i = p * 4;
    const bin = ((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4);
    counts[bin]++;
  }
  let bestBin = -1;
  let bestCount = 0;
  for (let bin = 0; bin < counts.length; bin++) {
    if (counts[bin] > bestCount) {
      bestCount = counts[bin];
      bestBin = bin;
    }
  }
  if (bestBin < 0) return null;
  const exact = new Map();
  for (let p = 0; p < foreground.length; p++) {
    if (!foreground[p]) continue;
    const i = p * 4;
    const bin = ((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4);
    if (bin !== bestBin) continue;
    const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    exact.set(key, (exact.get(key) || 0) + 1);
  }
  let bestColor = -1;
  let bestExact = 0;
  for (const [color, count] of exact) {
    if (count > bestExact || (count === bestExact && color > bestColor)) {
      bestColor = color;
      bestExact = count;
    }
  }
  return bestColor < 0 ? null : [bestColor >> 16, (bestColor >> 8) & 255, bestColor & 255];
}

function foregroundBounds(foreground, width, height) {
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!foreground[y * width + x]) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      count++;
    }
  }
  return count ? { minX, maxX, minY, maxY, count } : null;
}

function projectionScore(foreground, width, bounds, slope) {
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const offset = Math.ceil(Math.abs(slope) * (bounds.maxY - bounds.minY + 1) / 2) + 2;
  const bins = new Float64Array(width + offset * 2 + 4);
  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      if (!foreground[y * width + x]) continue;
      const shifted = x - slope * (y - centerY) + offset + 1;
      const left = Math.floor(shifted);
      const fraction = shifted - left;
      bins[left] += 1 - fraction;
      bins[left + 1] += fraction;
    }
  }
  let score = 0;
  for (const value of bins) score += value * value;
  return score;
}

function detectItalic(foreground, width, height, bounds) {
  if (!bounds || bounds.count < 12 || bounds.maxY - bounds.minY + 1 < 6) return false;
  const scores = ITALIC_SLOPES.map((slope) => ({
    slope,
    score: projectionScore(foreground, width, bounds, slope),
  }));
  const zero = scores.find(({ slope }) => slope === 0).score;
  let best = scores[0];
  for (const item of scores.slice(1)) {
    if (item.score > best.score + 1e-9 ||
        (Math.abs(item.score - best.score) <= 1e-9 && Math.abs(item.slope) < Math.abs(best.slope))) {
      best = item;
    }
  }
  return best.slope <= -0.15 && best.score >= zero * 1.03;
}

function distanceLayers(foreground, width, height) {
  const size = width * height;
  const distance = new Uint8Array(size);
  distance.fill(255);
  const queue = new Int32Array(size);
  let tail = 0;
  for (let p = 0; p < size; p++) {
    if (!foreground[p]) continue;
    distance[p] = 0;
    queue[tail++] = p;
  }
  for (let head = 0; head < tail; head++) {
    const p = queue[head];
    const current = distance[p];
    if (current >= MAX_RING) continue;
    const x = p % width;
    const y = Math.floor(p / width);
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = x + dx;
        if (xx < 0 || xx >= width) continue;
        const q = yy * width + xx;
        if (distance[q] !== 255) continue;
        distance[q] = current + 1;
        queue[tail++] = q;
      }
    }
  }
  const layers = Array.from({ length: MAX_RING + 1 }, () => []);
  for (let p = 0; p < size; p++) {
    if (distance[p] >= 1 && distance[p] <= MAX_RING) layers[distance[p]].push(p);
  }
  return layers;
}

function coherent(rgba, pixels, color, tolerance = 40) {
  if (!pixels.length) return false;
  let matching = 0;
  for (const p of pixels) {
    const i = p * 4;
    if (channelDistance([rgba[i], rgba[i + 1], rgba[i + 2]], color) <= tolerance) matching++;
  }
  return matching * 100 >= pixels.length * 80;
}

const HALO_WHITE_MIN = 242;
const HALO_INNER_LAYER = 2;
const HALO_INNER_WHITE_MIN = 0.8;
const HALO_OUTER_DROP = 0.25;

function layerWhiteFraction(rgba, pixels) {
  if (!pixels?.length) return null;
  let white = 0;
  for (const p of pixels) {
    const i = p * 4;
    if (Math.round(rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114) >= HALO_WHITE_MIN) {
      white++;
    }
  }
  return white / pixels.length;
}

// Dark manga lettering on artwork is often printed with a white halo that
// separates it from busy screentone. The ordinary contrast test compares the
// halo with the surrounding tone, which fails when the art itself is white.
// Instead, look for a bright ring that falls away again a few pixels out:
// plain dark text on white paper keeps that ring all the way to the outer
// layers and is not mistaken for an outline.
function haloOutline(rgba, layers) {
  const inner = layerWhiteFraction(rgba, layers[HALO_INNER_LAYER]);
  if (inner === null || inner < HALO_INNER_WHITE_MIN) return null;
  const outerPixels = layers[5].concat(layers[6]);
  const outer = layerWhiteFraction(rgba, outerPixels);
  if (outer === null || inner - outer < HALO_OUTER_DROP) return null;
  let visibleWidth = 0;
  for (let depth = HALO_INNER_LAYER; depth <= 4; depth++) {
    const fraction = layerWhiteFraction(rgba, layers[depth]);
    if (fraction === null || fraction < 0.55) break;
    visibleWidth = depth - HALO_INNER_LAYER + 1;
  }
  if (!visibleWidth) return null;
  const outlineColor = modeColor(rgba, layers[HALO_INNER_LAYER]) || [255, 255, 255];
  return {
    outline: true,
    outlineColor: rgbToHex(outlineColor),
    outlineWidth: clamp(Math.round(visibleWidth * 2), 2, 8),
  };
}

function inferOutline(rgba, layers) {
  const halo = haloOutline(rgba, layers);
  const noOutline = halo ?? { outline: false, outlineWidth: 0 };
  const colors = layers.map((pixels) => medianColor(rgba, pixels));
  const backgroundPixels = layers[4].concat(layers[5], layers[6]);
  if (backgroundPixels.length < 8) return noOutline;
  const background = medianColor(rgba, backgroundPixels);
  const first = colors[1];
  const second = colors[2];
  if (!first) return noOutline;
  const d1 = channelDistance(first, background);
  const d2 = second ? channelDistance(second, background) : 0;
  const paired = layers[1].length >= 4 && layers[2].length >= 4 && d1 >= 36 && d2 >= 24;
  const crispSingle = layers[1].length >= 8 && d1 >= 52 && coherent(rgba, layers[1], first);
  if (!paired && !crispSingle) return noOutline;

  let visibleWidth = 1;
  for (let depth = 2; depth <= 4; depth++) {
    const color = colors[depth];
    if (!color || layers[depth].length < 4 ||
        channelDistance(color, background) < 24) break;
    visibleWidth = depth;
  }
  const outlinePixels = [];
  for (let depth = 1; depth <= visibleWidth; depth++) outlinePixels.push(...layers[depth]);
  const outlineColor = modeColor(rgba, outlinePixels) || first;
  return {
    outline: true,
    outlineColor: rgbToHex(outlineColor),
    outlineWidth: clamp(Math.round(visibleWidth * 2), 2, 8),
  };
}

export function inferSourceStyle(rgba, width, height, foreground) {
  if (!rgba || !foreground || !Number.isInteger(width) || !Number.isInteger(height) ||
      width < 5 || height < 5 || width * height > MAX_PIXELS ||
      rgba.length !== width * height * 4 || foreground.length !== width * height) return null;
  const fill = dominantColor(rgba, foreground);
  if (!fill) return null;
  const bounds = foregroundBounds(foreground, width, height);
  const layers = distanceLayers(foreground, width, height);
  const outline = inferOutline(rgba, layers);
  return {
    color: rgbToHex(fill),
    ...outline,
    italic: detectItalic(foreground, width, height, bounds),
  };
}

export function normalizeManualStyleKeys(value) {
  return normalizeManualStyleKeysFromPolicy(value);
}

export function manualStyleKeys(style) {
  return manualTypographyKeys(style);
}

export function markManualStyleKey(style, key) {
  markManualTypographyKey(style, key);
}

export function clearManualStyleLocks(style) {
  if (!style) return;
  delete style.manualStyleKeys;
  delete style.styleMatchSource;
}

export function applySourceStyleToRegion(region, style, {
  force = false,
  preferredSize,
  claimUnchanged = false,
} = {}) {
  if (!region?.style || !style || typeof style !== "object") return 0;
  let changed = 0;
  let claimed = 0;
  for (const key of SOURCE_STYLE_KEYS) {
    if (style[key] === undefined) continue;
    const manual = isManualTypographyKey(region.style, key);
    if (manual && !force) continue;
    const valueChanged = region.style[key] !== style[key];
    if (valueChanged) {
      region.style[key] = style[key];
      changed++;
    }
    if (!manual && (valueChanged || claimUnchanged)) {
      if (markDetectedTypographyKey(region.style, key)) claimed++;
    }
  }
  if (changed || claimed) {
    enableCustomTextStyle(region, preferredSize);
    region.custom = true;
  }
  return changed;
}
