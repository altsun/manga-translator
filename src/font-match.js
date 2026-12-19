// Deterministic source-lettering matcher. It compares normalized ink masks
// without relying on a remote model, so OCR text and pixels never leave the page.
import { enableCustomTextStyle } from "./regions.js";
import { applySourceStyleToRegion, inferSourceStyle } from "./source-style.js";
import {
  isManualTypographyKey,
  markDetectedTypographyKey,
} from "./typography-policy.js";

export const MATCH_GRID_WIDTH = 96;
export const MATCH_GRID_HEIGHT = 32;
export const MATCH_NOMINAL_HEIGHT = 24;
export const MAX_MATCH_PIXELS = 262144;
export const MATCH_ACCEPT_SCORE = 0.72;

const MIN_INK_FRACTION = 0.003;
// Dark vertical screentone can push the initial Otsu foreground just past
// 45% before the isolated-glyph pass rejects the connected background.
const MAX_INK_FRACTION = 0.5;
const MIN_DENSITY = 0.025;
const MAX_DENSITY = 0.88;
const MIN_CONTRAST_GAP = 32;
const MIN_COMPONENT_AREA = 2;

export function autoFontEnabled(settings) {
  return settings?.autoFont !== false;
}

export function applyFontMatchToRegion(region, match, preferredSize, { forceStyle = false } = {}) {
  const pick = match?.pick;
  if (!region?.style) return 0;
  let changed = 0;
  if (pick?.accepted && pick.family && pick.weight) {
    let claimed = false;
    for (const [key, value] of [["family", pick.family], ["weight", pick.weight]]) {
      const manual = isManualTypographyKey(region.style, key);
      if (manual && !forceStyle) continue;
      if (region.style[key] !== value) {
        region.style[key] = value;
        changed = 1;
      }
      if (!manual && markDetectedTypographyKey(region.style, key)) claimed = true;
    }
    if (changed || claimed) {
      enableCustomTextStyle(region, preferredSize);
      region.custom = true;
    }
    region.style.fontMatchSource = match.text || "";
  }
  if (applySourceStyleToRegion(region, match?.style, {
    force: forceStyle,
    preferredSize,
    claimUnchanged: true,
  })) {
    changed = 1;
  }
  if (match?.style && typeof match.style === "object") region.style.styleMatchSource = match.text || "";
  return changed;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function otsuThreshold(gray) {
  const hist = new Uint32Array(256);
  let sumAll = 0;
  for (const value of gray) {
    hist[value]++;
    sumAll += value;
  }
  let total = gray.length;
  let sumBack = 0;
  let weightBack = 0;
  let bestVariance = -1;
  let threshold = 127;
  for (let value = 0; value < 256; value++) {
    weightBack += hist[value];
    if (!weightBack) continue;
    const weightFront = total - weightBack;
    if (!weightFront) break;
    sumBack += value * hist[value];
    const meanBack = sumBack / weightBack;
    const meanFront = (sumAll - sumBack) / weightFront;
    const variance = weightBack * weightFront * (meanBack - meanFront) ** 2;
    if (variance > bestVariance) {
      bestVariance = variance;
      threshold = value;
    }
  }
  return threshold;
}

function contrastGap(gray, threshold) {
  let darkSum = 0;
  let darkCount = 0;
  let lightSum = 0;
  let lightCount = 0;
  for (const value of gray) {
    if (value <= threshold) {
      darkSum += value;
      darkCount++;
    } else {
      lightSum += value;
      lightCount++;
    }
  }
  if (!darkCount || !lightCount) return 0;
  return lightSum / lightCount - darkSum / darkCount;
}

function retainedComponents(binary, width, height) {
  const size = width * height;
  const seen = new Uint8Array(size);
  const kept = new Uint8Array(size);
  const stack = new Int32Array(size);
  const component = new Int32Array(size);
  let retained = 0;
  for (let seed = 0; seed < size; seed++) {
    if (!binary[seed] || seen[seed]) continue;
    let count = 1;
    let at = 0;
    stack[0] = seed;
    component[0] = seed;
    seen[seed] = 1;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    let touchesEdge = false;
    for (at = 0; at < count; at++) {
      const p = stack[at];
      const x = p % width;
      const y = Math.floor(p / width);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesEdge = true;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
          const q = yy * width + xx;
          if (!binary[q] || seen[q]) continue;
          seen[q] = 1;
          stack[count] = q;
          component[count] = q;
          count++;
        }
      }
    }
    const componentW = maxX - minX + 1;
    const componentH = maxY - minY + 1;
    const isFrame = componentW >= width * 0.8 && componentH >= height * 0.8;
    const isLongRule = (componentW >= width * 0.9 && componentH <= 2) ||
      (componentH >= height * 0.9 && componentW <= 2);
    if (touchesEdge || count < MIN_COMPONENT_AREA || isFrame || isLongRule) continue;
    for (let i = 0; i < count; i++) kept[component[i]] = 1;
    retained += count;
  }
  return { kept, retained };
}

function findBounds(mask, width, height) {
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

function normalizeBinaryMask(binary, width, height, bounds) {
  const aspect = bounds.w / bounds.h;
  let scale = MATCH_NOMINAL_HEIGHT / bounds.h;
  const maxWidth = MATCH_GRID_WIDTH - 2;
  if (bounds.w * scale > maxWidth) scale = maxWidth / bounds.w;
  const scaledW = bounds.w * scale;
  const scaledH = bounds.h * scale;
  const originX = (MATCH_GRID_WIDTH - scaledW) / 2;
  const originY = (MATCH_GRID_HEIGHT - scaledH) / 2;
  const grid = new Float32Array(MATCH_GRID_WIDTH * MATCH_GRID_HEIGHT);
  for (let y = bounds.y; y < bounds.y + bounds.h; y++) {
    for (let x = bounds.x; x < bounds.x + bounds.w; x++) {
      if (!binary[y * width + x]) continue;
      const left = originX + (x - bounds.x) * scale;
      const right = left + scale;
      const top = originY + (y - bounds.y) * scale;
      const bottom = top + scale;
      const gx0 = Math.max(0, Math.floor(left));
      const gx1 = Math.min(MATCH_GRID_WIDTH - 1, Math.ceil(right) - 1);
      const gy0 = Math.max(0, Math.floor(top));
      const gy1 = Math.min(MATCH_GRID_HEIGHT - 1, Math.ceil(bottom) - 1);
      for (let gy = gy0; gy <= gy1; gy++) {
        const overlapY = Math.min(bottom, gy + 1) - Math.max(top, gy);
        if (overlapY <= 0) continue;
        for (let gx = gx0; gx <= gx1; gx++) {
          const overlapX = Math.min(right, gx + 1) - Math.max(left, gx);
          if (overlapX <= 0) continue;
          grid[gy * MATCH_GRID_WIDTH + gx] += overlapX * overlapY;
        }
      }
    }
  }
  let mass = 0;
  for (let i = 0; i < grid.length; i++) {
    grid[i] = Math.min(1, grid[i]);
    mass += grid[i];
  }
  return {
    ok: true,
    grid,
    aspect,
    density: mass / grid.length,
    mass,
    bounds,
  };
}

export function sourceMaskFromRgba(rgba, width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 5 || height < 5 || width * height > MAX_MATCH_PIXELS ||
      rgba?.length !== width * height * 4) {
    return { ok: false, reason: "invalid-crop" };
  }
  const size = width * height;
  const gray = new Uint8Array(size);
  let total = 0;
  let opaque = 0;
  for (let p = 0, i = 0; p < size; p++, i += 4) {
    if (rgba[i + 3] < 128) continue;
    const g = Math.round(rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114);
    gray[p] = g;
    total += g;
    opaque++;
  }
  if (opaque * 100 < size * 80) return { ok: false, reason: "transparent-crop" };
  const invert = total / opaque < 128;
  for (let p = 0; p < size; p++) {
    if (invert && rgba[p * 4 + 3] >= 128) gray[p] = 255 - gray[p];
  }
  const threshold = otsuThreshold(gray);
  if (contrastGap(gray, threshold) < MIN_CONTRAST_GAP) {
    return { ok: false, reason: "low-contrast" };
  }
  const binary = new Uint8Array(size);
  let foreground = 0;
  for (let p = 0; p < size; p++) {
    if (rgba[p * 4 + 3] < 128) continue;
    if (gray[p] <= threshold) {
      binary[p] = 1;
      foreground++;
    }
  }
  const fraction = foreground / size;
  if (foreground < 4 || fraction < MIN_INK_FRACTION || fraction > MAX_INK_FRACTION) {
    return { ok: false, reason: "ink-fraction" };
  }
  const { kept, retained } = retainedComponents(binary, width, height);
  if (retained < 4 || retained / size < MIN_INK_FRACTION) {
    return { ok: false, reason: "no-isolated-glyphs" };
  }
  const bounds = findBounds(kept, width, height);
  if (!bounds) return { ok: false, reason: "empty-bounds" };
  const aspect = bounds.w / bounds.h;
  const density = retained / (bounds.w * bounds.h);
  if (aspect > 25 || aspect < 0.04 || density < MIN_DENSITY || density > MAX_DENSITY) {
    return { ok: false, reason: "glyph-geometry" };
  }
  const normalized = normalizeBinaryMask(kept, width, height, bounds);
  return { ...normalized, style: inferSourceStyle(rgba, width, height, kept) };
}

export function normalizeAlphaMask(alpha, width, height, threshold = 72) {
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 2 || height < 2 || alpha?.length !== width * height) {
    return { ok: false, reason: "invalid-prototype" };
  }
  const binary = new Uint8Array(alpha.length);
  for (let i = 0; i < alpha.length; i++) if (alpha[i] >= threshold) binary[i] = 1;
  const bounds = findBounds(binary, width, height);
  if (!bounds) return { ok: false, reason: "empty-prototype" };
  const density = findMass(binary) / (bounds.w * bounds.h);
  if (density < MIN_DENSITY || density > MAX_DENSITY) {
    return { ok: false, reason: "prototype-geometry" };
  }
  return normalizeBinaryMask(binary, width, height, bounds);
}

function findMass(binary) {
  let total = 0;
  for (const value of binary) total += value;
  return total;
}

function blurred(grid) {
  const width = MATCH_GRID_WIDTH;
  const height = MATCH_GRID_HEIGHT;
  let source = grid;
  for (let pass = 0; pass < 2; pass++) {
    const target = new Float32Array(grid.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let weight = 0;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
          for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
            const w = xx === x && yy === y ? 4 : xx === x || yy === y ? 2 : 1;
            sum += source[yy * width + xx] * w;
            weight += w;
          }
        }
        target[y * width + x] = sum / weight;
      }
    }
    source = target;
  }
  return source;
}

export function compareMasks(a, b) {
  if (!a?.ok || !b?.ok || a.grid?.length !== b.grid?.length) return 1;
  let intersection = 0;
  let union = 0;
  let massA = 0;
  let massB = 0;
  for (let i = 0; i < a.grid.length; i++) {
    const av = a.grid[i];
    const bv = b.grid[i];
    massA += av;
    massB += bv;
    intersection += Math.min(av, bv);
    union += Math.max(av, bv);
  }
  const softA = blurred(a.grid);
  const softB = blurred(b.grid);
  let softDelta = 0;
  let softMass = 0;
  for (let i = 0; i < softA.length; i++) {
    softDelta += Math.abs(softA[i] - softB[i]);
    softMass += softA[i] + softB[i];
  }
  const softDistance = softMass ? clamp(softDelta / softMass, 0, 1) : 1;
  const iouDistance = union ? clamp(1 - intersection / union, 0, 1) : 1;
  const meanMass = (massA + massB) / 2;
  const densityDistance = meanMass ? clamp(Math.abs(massA - massB) / meanMass, 0, 1) : 1;
  const aspectDistance = clamp(Math.abs(Math.log(a.aspect / b.aspect)) / 1.2, 0, 1);
  const score = clamp(
    softDistance * 0.55 + iouDistance * 0.25 + densityDistance * 0.12 + aspectDistance * 0.08,
    0,
    1,
  );
  return {
    score,
    softDistance,
    iouDistance,
    densityDistance,
    aspectDistance,
  };
}

export function chooseBestFontMatch(source, candidates, { maxScore = MATCH_ACCEPT_SCORE } = {}) {
  if (!source?.ok || !Array.isArray(candidates) || !candidates.length) return null;
  const ranked = [];
  for (const candidate of candidates) {
    if (!candidate?.mask?.ok || !candidate.family || !candidate.weight) continue;
    const comparison = compareMasks(source, candidate.mask);
    ranked.push({ ...candidate, ...comparison });
  }
  if (!ranked.length) return null;
  ranked.sort((a, b) => a.score - b.score ||
    String(a.family).localeCompare(String(b.family)) ||
    String(a.weight).localeCompare(String(b.weight)));
  const best = ranked[0];
  const runnerUp = ranked.find((item) => item.family !== best.family);
  const margin = runnerUp ? runnerUp.score - best.score : 1;
  const accepted = Number.isFinite(best.score) && best.score <= maxScore;
  return {
    family: best.family,
    label: best.label || "",
    weight: best.weight,
    score: best.score,
    margin,
    confidence: clamp(Math.round((1 - best.score) * 100), 0, 100),
    accepted,
    ranked,
  };
}
