// Conservative dark-on-light lettering mask. Null means "do not erase",
// not "fall back to the whole detection rectangle".
const MAX_PIXELS = 262144;
const MAX_RUNS = 16384;
const PAPER_MIN = 245;

// LaMa can reconstruct the faint antialias pixels outside the ordinary one-pixel
// halo, but only when those pixels enter both the model mask and the final clip.
function neutralFringe(rgba, width, height, selected, dark) {
  const fringe = new Uint8Array(width * height);
  for (let depth = 1; depth <= 2; depth++) {
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (dark[p] || fringe[p]) continue;
      const k = p * 4;
      const lo = Math.min(rgba[k], rgba[k + 1], rgba[k + 2]);
      const hi = Math.max(rgba[k], rgba[k + 1], rgba[k + 2]);
      // Cover the entire neutral antialias band below the paper threshold.
      // Stopping at 225 leaves 226–244 unmasked and can preserve a faint
      // glyph-shaped residue after cleanup.
      if (rgba[k + 3] < 245 || lo <= 175 || hi >= PAPER_MIN || hi - lo > 20) continue;
      // Don't extend into the fringe of an outline rejected by the core mask.
      if (dark[p - width - 1] === 3 || dark[p - width] === 3 || dark[p - width + 1] === 3 ||
          dark[p - 1] === 3 || dark[p + 1] === 3 ||
          dark[p + width - 1] === 3 || dark[p + width] === 3 || dark[p + width + 1] === 3) continue;
      const attached = depth === 1
        ? selected[p - 1] || selected[p + 1] || selected[p - width] || selected[p + width]
        : fringe[p - 1] === 1 || fringe[p + 1] === 1 || fringe[p - width] === 1 || fringe[p + width] === 1;
      if (attached) fringe[p] = depth;
    }
  }
  return fringe;
}

export function inkMaskRuns(rgba, width, height, { inpaintFringe = false, focus = null } = {}) {
  const size = width * height;
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 5 || height < 5 || size > MAX_PIXELS || rgba?.length !== size * 4) return null;
  const hasFocus = focus && [focus.x, focus.y, focus.w, focus.h].every(Number.isFinite);
  const focusX0 = hasFocus ? Math.max(0, Math.floor(focus.x)) : 0;
  const focusY0 = hasFocus ? Math.max(0, Math.floor(focus.y)) : 0;
  const focusX1 = hasFocus ? Math.min(width, Math.ceil(focus.x + focus.w)) : width;
  const focusY1 = hasFocus ? Math.min(height, Math.ceil(focus.y + focus.h)) : height;
  const dark = new Uint8Array(size);
  let bright = 0;
  let darker = 0;
  for (let i = 0; i < size; i++) {
    const k = i * 4;
    if (rgba[k + 3] < 245) continue;
    const lo = Math.min(rgba[k], rgba[k + 1], rgba[k + 2]);
    const hi = Math.max(rgba[k], rgba[k + 1], rgba[k + 2]);
    if (lo >= 205 && hi - lo <= 28) bright++;
    if (hi <= 175) {
      dark[i] = 1;
      darker++;
    }
  }
  if (bright * 100 < size * 65 || darker === 0 || darker * 100 > size * 30) return null;

  const selected = new Uint8Array(size);
  const pending = new Int32Array(size);
  for (let seed = 0; seed < size; seed++) {
    if (dark[seed] !== 1) continue;
    let n = 1;
    pending[0] = seed;
    dark[seed] = 2;
    let minX = width, maxX = 0, minY = height, maxY = 0;
    for (let at = 0; at < n; at++) {
      const p = pending[at], x = p % width, y = Math.floor(p / width);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
          const q = yy * width + xx;
          if (dark[q] !== 1) continue;
          dark[q] = 2;
          pending[n++] = q;
        }
      }
    }
    const componentW = maxX - minX + 1, componentH = maxY - minY + 1;
    const spansWidth = componentW * 4 >= 3 * width;
    const spansHeight = componentH * 4 >= 3 * height;
    const overlapsFocus = focusX1 > focusX0 && focusY1 > focusY0 &&
      maxX >= focusX0 && minX < focusX1 && maxY >= focusY0 && minY < focusY1;
    // Square-ish glyphs can span the short axis of a narrow line or column.
    // Reject border connections, near-whole-box artwork, and long rules.
    if (!overlapsFocus || minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1 ||
        (spansWidth && spansHeight) ||
        (spansWidth && componentW >= 4 * componentH) ||
        (spansHeight && componentH >= 4 * componentW)) {
      for (let i = 0; i < n; i++) dark[pending[i]] = 3;
      continue;
    }
    for (let i = 0; i < n; i++) selected[pending[i]] = 1;
  }

  function collectRuns(fringe) {
    const runs = [];
    let count = 0;
    for (let y = 1; y < height - 1; y++) {
      let start = -1;
      for (let x = 1; x < width; x++) {
        const p = y * width + x;
        // Keep the existing one-pixel halo and add only connected neutral fringe.
        const hasInk = x < width - 1 && dark[p] !== 3 &&
          (fringe?.[p] || selected[p] || selected[p - 1] || selected[p + 1] ||
            selected[p - width] || selected[p + width]);
        if (hasInk) {
          if (start < 0) start = x;
          if (++count * 100 > size * 35) return null;
        } else if (start >= 0) {
          runs.push([start, y, x - start]);
          if (runs.length > MAX_RUNS) return null;
          start = -1;
        }
      }
    }
    return runs.length ? runs : null;
  }

  const core = collectRuns(null);
  if (!core || !inpaintFringe) return core;
  return collectRuns(neutralFringe(rgba, width, height, selected, dark)) ?? core;
}

// Binary max projection: mark exactly the model cells with positive-area
// overlap with the source runs. Sampling at a cell center can miss thin ink.
export function projectInkRuns(runs, size, offsetX, offsetY, modelSize) {
  const mask = new Uint8Array(modelSize * modelSize);
  let hasInk = false;
  for (const [x, y, length] of runs) {
    const left = Math.max(0, x + offsetX);
    const right = Math.min(size, x + offsetX + length);
    const top = y + offsetY;
    if (right <= left || top < 0 || top >= size) continue;
    const x0 = Math.floor(left * modelSize / size);
    const x1 = Math.ceil(right * modelSize / size);
    const y0 = Math.floor(top * modelSize / size);
    const y1 = Math.ceil((top + 1) * modelSize / size);
    for (let row = y0; row < y1; row++) {
      mask.fill(1, row * modelSize + x0, row * modelSize + x1);
    }
    hasInk = true;
  }
  return hasInk ? mask : null;
}
