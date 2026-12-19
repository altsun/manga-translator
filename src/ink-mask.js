// Conservative dark-on-light lettering mask. Null means "do not erase",
// not "fall back to the whole detection rectangle".
const MAX_PIXELS = 262144;
const MAX_RUNS = 16384;
const PAPER_MIN = 245;
const LIGHT_INK_MIN = 190;
const MAX_LIGHT_CORE_FRACTION = 30;
const MAX_LIGHT_MASK_FRACTION = 48;
const LIGHT_REACH = 2;
const LIGHT_FRINGE_REACH = 4;
// Dark lettering on artwork can carry a white outline that hides the linework
// behind it. Its glyph cores are selected like ordinary dark ink, then one
// bounded square dilation covers that halo without masking the whole box.
const OUTLINE_WHITE_MIN = 242;
const OUTLINE_INNER_RING = 2;
const OUTLINE_OUTER_RING = 6;
const OUTLINE_INNER_WHITE_MIN = 0.8;
const OUTLINE_DROP = 0.25;
const OUTLINE_MIN_SAMPLES = 24;
const OUTLINE_REACH = 4;
const MAX_OUTLINE_MASK_FRACTION = 60;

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

function darkInkRuns(
  rgba, width, height, { inpaintFringe = false, focus = null, relaxedGate = false } = {},
) {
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
  if (darker === 0) return null;
  // The original gate assumes a nearly white paper crop. Adaptive cleanup also
  // tries the components when the lettering sits on screentone or artwork;
  // border-connected, oversized and long-rule components stay rejected below.
  if (!relaxedGate && (bright * 100 < size * 65 || darker * 100 > size * 30)) return null;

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

// Light lettering can carry a dark outline on textured artwork. The bright
// glyph interiors are isolated components; a bounded dilation covers their
// outline/antialias without turning the whole detector box into a mask.
function lightInkRuns(rgba, width, height, { inpaintFringe = false, focus = null } = {}) {
  const size = width * height;
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 5 || height < 5 || size > MAX_PIXELS || rgba?.length !== size * 4) return null;
  const hasFocus = focus && [focus.x, focus.y, focus.w, focus.h].every(Number.isFinite);
  const focusX0 = hasFocus ? Math.max(0, Math.floor(focus.x)) : 0;
  const focusY0 = hasFocus ? Math.max(0, Math.floor(focus.y)) : 0;
  const focusX1 = hasFocus ? Math.min(width, Math.ceil(focus.x + focus.w)) : width;
  const focusY1 = hasFocus ? Math.min(height, Math.ceil(focus.y + focus.h)) : height;
  const bright = new Uint8Array(size);
  let brightCount = 0;
  for (let i = 0; i < size; i++) {
    const k = i * 4;
    if (rgba[k + 3] < 245) continue;
    const gray = Math.round(rgba[k] * 0.299 + rgba[k + 1] * 0.587 + rgba[k + 2] * 0.114);
    if (gray < LIGHT_INK_MIN) continue;
    bright[i] = 1;
    brightCount++;
  }
  if (brightCount * 1000 < size * 2 || brightCount * 100 >= size * 55) return null;

  const selected = new Uint8Array(size);
  const pending = new Int32Array(size);
  let selectedCount = 0;
  for (let seed = 0; seed < size; seed++) {
    if (bright[seed] !== 1) continue;
    let n = 1;
    pending[0] = seed;
    bright[seed] = 2;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    for (let at = 0; at < n; at++) {
      const p = pending[at];
      const x = p % width;
      const y = Math.floor(p / width);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
          const q = yy * width + xx;
          if (bright[q] !== 1) continue;
          bright[q] = 2;
          pending[n++] = q;
        }
      }
    }
    const componentW = maxX - minX + 1;
    const componentH = maxY - minY + 1;
    const spansWidth = componentW * 4 >= 3 * width;
    const spansHeight = componentH * 4 >= 3 * height;
    const overlapsFocus = focusX1 > focusX0 && focusY1 > focusY0 &&
      maxX >= focusX0 && minX < focusX1 && maxY >= focusY0 && minY < focusY1;
    const rejected = !overlapsFocus ||
      minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1 ||
      (spansWidth && spansHeight) ||
      (spansWidth && componentH <= 3) ||
      (spansHeight && componentW <= 3) ||
      n * 100 > size * MAX_LIGHT_CORE_FRACTION ||
      (selectedCount + n) * 100 > size * MAX_LIGHT_CORE_FRACTION;
    if (rejected) {
      for (let i = 0; i < n; i++) bright[pending[i]] = 3;
      continue;
    }
    for (let i = 0; i < n; i++) selected[pending[i]] = 1;
    selectedCount += n;
  }
  if (!selectedCount) return null;

  const wantReach = inpaintFringe ? LIGHT_FRINGE_REACH : LIGHT_REACH;
  for (let reach = wantReach; reach >= 1; reach--) {
    const expanded = new Uint8Array(size);
    let count = 0;
    for (let p = 0; p < size; p++) {
      if (!selected[p]) continue;
      const x = p % width;
      const y = Math.floor(p / width);
      for (let yy = Math.max(1, y - reach); yy <= Math.min(height - 2, y + reach); yy++) {
        for (let xx = Math.max(1, x - reach); xx <= Math.min(width - 2, x + reach); xx++) {
          const q = yy * width + xx;
          if (expanded[q]) continue;
          expanded[q] = 1;
          count++;
        }
      }
    }
    if (count * 100 > size * MAX_LIGHT_MASK_FRACTION) continue;
    const runs = [];
    for (let y = 1; y < height - 1; y++) {
      let start = -1;
      for (let x = 1; x < width; x++) {
        const hasInk = x < width - 1 && expanded[y * width + x];
        if (hasInk) {
          if (start < 0) start = x;
        } else if (start >= 0) {
          runs.push([start, y, x - start]);
          if (runs.length > MAX_RUNS) return null;
          start = -1;
        }
      }
    }
    return runs.length ? runs : null;
  }
  return null;
}

function runPixels(runs) {
  let count = 0;
  if (runs) for (const run of runs) count += run[2];
  return count;
}

function runsFromMask(mask, width, height) {
  const runs = [];
  for (let y = 1; y < height - 1; y++) {
    let start = -1;
    for (let x = 1; x < width; x++) {
      const hasInk = x < width - 1 && mask[y * width + x];
      if (hasInk) {
        if (start < 0) start = x;
      } else if (start >= 0) {
        runs.push([start, y, x - start]);
        if (runs.length > MAX_RUNS) return null;
        start = -1;
      }
    }
  }
  return runs.length ? runs : null;
}

function dilateRunsMask(mask, width, height, reach) {
  const expanded = new Uint8Array(width * height);
  let count = 0;
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    const x = p % width;
    const y = (p - x) / width;
    for (let yy = Math.max(1, y - reach); yy <= Math.min(height - 2, y + reach); yy++) {
      const row = yy * width;
      for (let xx = Math.max(1, x - reach); xx <= Math.min(width - 2, x + reach); xx++) {
        if (expanded[row + xx]) continue;
        expanded[row + xx] = 1;
        count++;
      }
    }
  }
  return { expanded, count };
}

// White-outlined dark lettering (a common SFX style over screentone/artwork)
// has a bright halo around the glyph. Detect it from the ring immediately
// around the admitted ink and from how quickly that whiteness falls away:
// ordinary dark text on white paper keeps a white ring much further out and
// must keep its previous tight glyph mask.
function outlineExpandedRuns(rgba, width, height, runs) {
  const size = width * height;
  const mask = new Uint8Array(size);
  for (const [x, y, length] of runs) mask.fill(1, y * width + x, y * width + x + length);
  const within = (reach) => {
    const field = new Uint8Array(size);
    for (let p = 0; p < size; p++) {
      if (!mask[p]) continue;
      const x = p % width;
      const y = (p - x) / width;
      for (let yy = Math.max(0, y - reach); yy <= Math.min(height - 1, y + reach); yy++) {
        field.fill(1, yy * width + Math.max(0, x - reach),
          yy * width + Math.min(width - 1, x + reach) + 1);
      }
    }
    return field;
  };
  const near = within(OUTLINE_INNER_RING);
  const middle = within(OUTLINE_OUTER_RING - 2);
  const far = within(OUTLINE_OUTER_RING);
  const white = (p) =>
    rgba[p * 4] * 0.299 + rgba[p * 4 + 1] * 0.587 + rgba[p * 4 + 2] * 0.114 >= OUTLINE_WHITE_MIN;
  let innerCount = 0;
  let innerWhite = 0;
  let outerCount = 0;
  let outerWhite = 0;
  for (let p = 0; p < size; p++) {
    if (mask[p]) continue;
    if (near[p]) {
      innerCount++;
      if (white(p)) innerWhite++;
    } else if (far[p] && !middle[p]) {
      outerCount++;
      if (white(p)) outerWhite++;
    }
  }
  if (innerCount < OUTLINE_MIN_SAMPLES || outerCount < OUTLINE_MIN_SAMPLES) return null;
  const innerFraction = innerWhite / innerCount;
  if (innerFraction < OUTLINE_INNER_WHITE_MIN) return null;
  if (innerFraction - outerWhite / outerCount < OUTLINE_DROP) return null;
  for (let reach = OUTLINE_REACH; reach >= 1; reach--) {
    const { expanded, count } = dilateRunsMask(mask, width, height, reach);
    if (count * 100 > size * MAX_OUTLINE_MASK_FRACTION) continue;
    const expandedRuns = runsFromMask(expanded, width, height);
    if (expandedRuns) return expandedRuns;
  }
  return null;
}

export function inkMaskRuns(rgba, width, height, options = {}) {
  const dark = darkInkRuns(rgba, width, height, options);
  if (!options?.adaptivePolarity) return dark;
  const withOutline = (runs) => outlineExpandedRuns(rgba, width, height, runs) ?? runs;
  if (dark?.length) return withOutline(dark);
  // The strict gate rejects saturated or outlined lettering over artwork.
  // Retry the same bounded component selection without that paper assumption
  // and keep the broader of the two polarity candidates. A light-outlined
  // glyph inverts the tones, while outlined dark glyphs are abandoned by the
  // light route (which only sees the halo), so area decides the useful mask.
  const wide = darkInkRuns(rgba, width, height, { ...options, relaxedGate: true });
  const light = lightInkRuns(rgba, width, height, options);
  if (wide?.length && (!light?.length || runPixels(wide) >= runPixels(light))) {
    return withOutline(wide);
  }
  return light ?? null;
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
