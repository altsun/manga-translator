const MAX_PIXELS = 262144;
const PAPER_MIN = 245;
const PAPER_VARIATION = 4;
const MAX_RESIDUE_CHROMA = 8;
const MIN_PAPER_SAMPLES = 8;

// Detect one near-white tone solely from unpainted pixels touching the
// selected mask. If any part of the boundary disagrees, refuse the whole
// operation rather than partially filling or falling back to LaMa.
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
