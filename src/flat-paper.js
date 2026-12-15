// Check only unmasked neighbors of the glyphs. A panel line at the far edge
// of the detector's box should not disqualify otherwise uniform paper.
function hasMatchingNeighborhood(rgba, width, height, runs, masked, color) {
  const nearby = new Uint8Array(width * height);
  const radius = 3;
  for (const [x, y, length] of runs) {
    const x0 = Math.max(0, x - radius);
    const x1 = Math.min(width, x + length + radius);
    for (let yy = Math.max(0, y - radius); yy <= Math.min(height - 1, y + radius); yy++) {
      nearby.fill(1, yy * width + x0, yy * width + x1);
    }
  }
  let samples = 0;
  for (let p = 0; p < nearby.length; p++) {
    if (!nearby[p] || masked[p]) continue;
    const k = p * 4;
    const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
    if (rgba[k + 3] !== 255 || Math.min(r, g, b) < 240 ||
        Math.max(r, g, b) - Math.min(r, g, b) > 8 ||
        Math.abs(r - color[0]) > 15 || Math.abs(g - color[1]) > 15 || Math.abs(b - color[2]) > 15) return false;
    samples++;
  }
  return samples >= 16;
}

// Compression and pixel resampling can split one white paper tone among
// several almost-identical swatches. This stricter alternative needs the
// entire unmasked perimeter (and the rest of the background) to agree with
// the real dominant swatch. Only a very light one-pixel glyph fringe may
// depart from it, and never on the perimeter.
function matchesQuantizedPaper(rgba, width, height, masked, color, interior) {
  let fringe = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x;
    if (masked[p]) continue;
    const k = p * 4;
    const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
    const lo = Math.min(r, g, b);
    if (rgba[k + 3] !== 255 || lo < 244 || Math.max(r, g, b) - lo > 4) return false;
    if (lo >= 245 && Math.abs(r - color[0]) <= 5 &&
        Math.abs(g - color[1]) <= 5 && Math.abs(b - color[2]) <= 5) continue;
    if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) return false;
    const attached = masked[p - width - 1] || masked[p - width] || masked[p - width + 1] ||
      masked[p - 1] || masked[p + 1] ||
      masked[p + width - 1] || masked[p + width] || masked[p + width + 1];
    if (!attached || ++fringe * 100 > interior * 2) return false;
  }
  return true;
}

// A conservative bypass for nearly uniform, light neutral paper. The caller
// uses the original-resolution sparse glyph mask for the actual paint.
export function flatPaperColor(rgba, width, height, runs, { allowQuantized = false } = {}) {
  if (!runs?.length || width < 8 || height < 8 || rgba?.length !== width * height * 4) return null;
  const masked = new Uint8Array(width * height);
  for (const [x, y, length] of runs) masked.fill(1, y * width + x, y * width + x + length);
  return sampleFlatColor(rgba, width, height, runs, masked, allowQuantized);
}

function sampleFlatColor(rgba, width, height, runs, masked, allowQuantized) {
  const colors = new Uint32Array(11 ** 3);
  let interior = 0;
  let nearInterior = 0;
  let rim = 0;
  let nearRim = 0;
  let mode = 0;
  let modeCount = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x;
    if (masked[p]) continue;
    const k = p * 4;
    const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
    const lo = Math.min(r, g, b), hi = Math.max(r, g, b);
    const near = rgba[k + 3] === 255 && lo >= 245 && hi - lo <= 8;
    if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) {
      rim++;
      if (near) nearRim++;
    } else {
      interior++;
      if (near) {
        nearInterior++;
        const bin = (r - 245) * 121 + (g - 245) * 11 + (b - 245);
        const count = ++colors[bin];
        if (count > modeCount) {
          mode = bin;
          modeCount = count;
        }
      }
    }
  }
  if (interior < 32 || rim < 16 || nearInterior * 100 < interior * 98) return null;
  const color = [245 + Math.floor(mode / 121), 245 + Math.floor(mode / 11) % 11, 245 + mode % 11];
  if (modeCount * 100 < interior * 80) {
    if (!allowQuantized || modeCount * 2 < interior || Math.min(...color) < 250) return null;
    return matchesQuantizedPaper(rgba, width, height, masked, color, interior) ? color : null;
  }
  if (nearRim * 100 < rim * 90 && !hasMatchingNeighborhood(rgba, width, height, runs, masked, color)) return null;
  return color;
}

// Fallback when a tight text crop cannot produce a glyph mask. Text covers
// part of the interior, so use a lower dominant-tone threshold than the masked
// sparse path; the rim must still agree with the same flat tone.
export function flatBackgroundColor(rgba, width, height) {
  if (width < 8 || height < 8 || rgba?.length !== width * height * 4) return null;
  const colors = new Uint32Array(11 ** 3);
  let interior = 0;
  let nearInterior = 0;
  let rim = 0;
  let nearRim = 0;
  let mode = 0;
  let modeCount = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const k = (y * width + x) * 4;
    const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
    const lo = Math.min(r, g, b), hi = Math.max(r, g, b);
    const near = rgba[k + 3] === 255 && lo >= 245 && hi - lo <= 8;
    if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) {
      rim++;
      if (near) nearRim++;
    } else {
      interior++;
      if (near) {
        nearInterior++;
        const bin = (r - 245) * 121 + (g - 245) * 11 + (b - 245);
        const count = ++colors[bin];
        if (count > modeCount) {
          mode = bin;
          modeCount = count;
        }
      }
    }
  }
  if (interior < 32 || rim < 16 || nearInterior * 100 < interior * 65 ||
      modeCount * 100 < interior * 50 || nearRim * 100 < rim * 90) return null;
  return [245 + Math.floor(mode / 121), 245 + Math.floor(mode / 11) % 11, 245 + mode % 11];
}
