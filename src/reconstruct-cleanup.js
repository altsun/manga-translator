// Deterministic cleanup for locally verified, reconstructible backgrounds.
// All coordinates below are local to the immutable original-image sample.
const MAX_PIXELS = 262144;
const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));

function sampleGray(rgba, w, h) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 8 || h < 8 ||
      w * h > MAX_PIXELS || rgba?.length !== w * h * 4) return null;
  const gray = new Uint8Array(w * h);
  for (let p = 0; p < gray.length; p++) {
    const k = p * 4, r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
    if (rgba[k + 3] !== 255 || Math.max(r, g, b) - Math.min(r, g, b) > 12) return null;
    gray[p] = (r + g + b + 1) / 3;
  }
  return gray;
}

// Near-white speech balloons may have a dark contour inside the detector crop.
// Any non-white connected component touching the crop edge remains original.
export function balloonInk(rgba, w, h, focus) {
  return balloonMaskPlan(rgba, w, h, focus)?.runs ?? null;
}

// The contour-aware mask and the legacy sparse mask use different evidence.
// A whole ink component witnessed by both must not disappear from the cleanup
// route simply because it is too large for the deterministic flat bypass.
export function balloonMaskPlan(rgba, w, h, focus, legacyRuns = null) {
  const gray = sampleGray(rgba, w, h);
  if (!gray || !focus || gray.reduce((n, x) => n + (x >= 245), 0) * 100 < gray.length * 55) {
    return null;
  }
  const coreCutoff = 210;
  // The contour can contain medium gray links. A separable faint seam needs at
  // least three samples before it can carry rim topology into another dark
  // component; one- or two-pixel antialias contacts are ordinary ink fringes,
  // not evidence that a nearby glyph is bubble art.
  const contour = new Uint8Array(gray.length);
  const blocked = new Uint8Array(gray.length);
  const anchors = [];
  const visit = (p, fn) => {
    const x = p % w, y = Math.floor(p / w);
    if (x) fn(p - 1);
    if (x + 1 < w) fn(p + 1);
    if (y) fn(p - w);
    if (y + 1 < h) fn(p + w);
    if (x && y) fn(p - w - 1);
    if (x + 1 < w && y) fn(p - w + 1);
    if (x && y + 1 < h) fn(p + w - 1);
    if (x + 1 < w && y + 1 < h) fn(p + w + 1);
  };
  const acceptComponent = (seed) => {
    if (contour[seed]) return false;
    const stack = [seed];
    for (let i = 0; i < stack.length; i++) {
      const p = stack[i];
      if (contour[p]) continue;
      contour[p] = 1;
      blocked[p] = 0;
      anchors.push(p);
      visit(p, (q) => { if (gray[q] < coreCutoff && !contour[q]) stack.push(q); });
    }
    return true;
  };
  const blockComponent = (seed) => {
    if (contour[seed] || blocked[seed]) return;
    const stack = [seed];
    blocked[seed] = 1;
    for (let i = 0; i < stack.length; i++) {
      visit(stack[i], (q) => {
        if (gray[q] < coreCutoff && !contour[q] && !blocked[q]) { blocked[q] = 1; stack.push(q); }
      });
    }
  };
  const growRim = (seeds) => {
    for (const p of seeds) {
      if (gray[p] < coreCutoff) {
        if (!blocked[p]) acceptComponent(p);
      } else if (!contour[p]) { contour[p] = 1; anchors.push(p); }
    }
    // 0-1 worklist: a weak sample costs one, an accepted dark component
    // becomes a zero-cost anchor. Each weak pixel relaxes at most three times.
    const dist = new Uint8Array(gray.length).fill(255);
    // Every strict distance relaxation witnesses a predecessor. Only links
    // actually used to admit a contour component may protect weak samples.
    const previous = new Int32Array(gray.length);
    const protectWitness = (start) => {
      for (let p = start; dist[p] !== 0 && !contour[p]; p = previous[p]) contour[p] = 1;
    };
    const capacity = gray.length * 6 + 16;
    const deque = new Int32Array(capacity);
    let head = 0, tail = 0, count = 0;
    const pushFront = (p) => {
      head = (head + capacity - 1) % capacity;
      deque[head] = p;
      count++;
    };
    const pushBack = (p) => {
      deque[tail] = p;
      tail = (tail + 1) % capacity;
      count++;
    };
    const popFront = () => {
      const p = deque[head];
      head = (head + 1) % capacity;
      count--;
      return p;
    };
    for (const p of anchors) { dist[p] = 0; pushBack(p); }
    while (count) {
      const p = popFront();
      const d = dist[p];
      visit(p, (q) => {
        if (gray[q] >= 231) return;
        if (gray[q] < coreCutoff) {
          if (contour[q]) return;
          if (d === 0 || (d >= 3 && !blocked[q])) {
            const before = anchors.length;
            if (acceptComponent(q)) {
              protectWitness(p);
              for (let i = before; i < anchors.length; i++) {
                dist[anchors[i]] = 0;
                pushFront(anchors[i]);
              }
            }
          } else if (d < 3) blockComponent(q);
        } else {
          const nd = Math.min(3, d + 1);
          if (nd < dist[q]) {
            dist[q] = nd;
            previous[q] = p;
            pushBack(q);
          }
        }
      });
    }
  };
  const borderSeeds = [];
  for (let x = 0; x < w; x++) borderSeeds.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) borderSeeds.push(y * w, y * w + w - 1);
  growRim(borderSeeds.filter((p) => gray[p] < 231));
  const rimQueue = [];
  for (let p = 0; p < gray.length; p++) if (contour[p] && gray[p] <= 175) rimQueue.push(p);
  const robustRimTail = rimQueue.length;
  const extraAnchors = [];
  const queueRim = (p) => { extraAnchors.push(p); };
  protectFaintBoundaryLinks(gray, w, h, focus, contour, rimQueue, robustRimTail, queueRim);
  if (extraAnchors.length) growRim(extraAnchors);
  const legacy = legacyRuns?.length ? new Uint8Array(gray.length) : null;
  if (legacy) for (const [x, y, n] of legacyRuns) legacy.fill(1, y * w + x, y * w + x + n);
  let needsLegacy = false;
  let legacyConflict = legacy ? contour.some((p, i) => p && legacy[i]) : false;
  const conflicts = (mark, length) => {
    if (!legacy || legacyConflict) return;
    for (let i = 0; i < length; i++) if (legacy[mark[i]]) { legacyConflict = true; break; }
  };
  const selected = new Uint8Array(gray.length);
  const seen = new Uint8Array(gray.length);
  const queue = new Int32Array(gray.length);
  const fx = focus.x + focus.w, fy = focus.y + focus.h;
  let pixels = 0;
  const punctuation = [];
  for (let seed = 0; seed < gray.length; seed++) {
    if (seen[seed] || gray[seed] >= coreCutoff) continue;
    queue[0] = seed;
    seen[seed] = 1;
    let tail = 1, boundary = false, dark = false, focusHit = false, withinFocus = true;
    let shortRimContact = false;
    let minX = w, maxX = -1, minY = h, maxY = -1;
    for (let p = 0; p < tail; p++) {
      const q = queue[p], x = q % w, y = Math.floor(q / w);
      boundary ||= contour[q] || x < 2 || y < 2 || x >= w - 2 || y >= h - 2;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      dark ||= gray[q] <= 175;
      shortRimContact ||= blocked[q] === 1;
      const inFocus = x >= focus.x && x < fx && y >= focus.y && y < fy;
      focusHit ||= inFocus;
      withinFocus &&= inFocus;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(y + 1, h - 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(x + 1, w - 1); xx++) {
          const k = yy * w + xx;
          if (!seen[k] && gray[k] < coreCutoff) { seen[k] = 1; queue[tail++] = k; }
        }
      }
    }
    const cw = maxX - minX + 1, ch = maxY - minY + 1;
    if (boundary || !dark || !focusHit || (cw * 4 >= w * 3 && ch * 2 >= h)) {
      conflicts(queue, tail);
      continue;
    }
    // A short bridge is not positive text evidence for an unusually large lobe.
    // Do not pass it to either the nearby flat fill or the legacy/model mask.
    if (shortRimContact && tail * 20 > gray.length) {
      return { runs: null, needsLegacy: false, legacyConflict: true, ambiguousRimContact: true };
    }
    const lineLike = cw > ch * 8 && ch <= 3 || ch > cw * 8 && cw <= 3;
    if (tail * 100 > gray.length * 12) {
      // A legacy halo grazing a component is not a coverage witness. Every
      // core pixel of this compact, unprotected component must be supported.
      if (!lineLike && legacy && queue.subarray(0, tail).every(p => legacy[p])) needsLegacy = true;
      else conflicts(queue, tail);
      continue;
    }
    if (tail < 3 || lineLike) {
      const horizontal = cw >= ch;
      const major = Math.max(cw, ch);
      const span = horizontal ? focus.w : focus.h;
      if (withinFocus && (!lineLike ||
          major <= 24 && major * 3 <= span * 2 && tail * 3 >= cw * ch * 2)) {
        punctuation.push({
          mark: queue.slice(0, tail),
          line: lineLike ? { horizontal, minX, maxX, minY, maxY } : null,
        });
      } else conflicts(queue, tail);
      continue;
    }
    pixels += tail;
    if (pixels * 100 > gray.length * 32) return needsLegacy ? { runs: null, needsLegacy, legacyConflict: true } : null;
    for (let p = 0; p < tail; p++) selected[queue[p]] = 1;
  }
  if (!pixels) {
    for (const { mark } of punctuation) conflicts(mark, mark.length);
    return needsLegacy ? { runs: null, needsLegacy, legacyConflict } : null;
  }
  // Appearance alone cannot distinguish punctuation from artwork. Only admit
  // bounded detached marks corroborated by primary ink. Value 2 cannot
  // corroborate another mark (no chain toward the border).
  for (const { mark, line } of punctuation) {
    const nearPrimary = line ? lineHasPrimaryInk(selected, w, h, line) : mark.some(p => {
      const x = p % w, y = Math.floor(p / w);
      for (let yy = Math.max(0, y - 4); yy <= Math.min(h - 1, y + 4); yy++)
        for (let xx = Math.max(0, x - 4); xx <= Math.min(w - 1, x + 4); xx++)
          if (selected[yy * w + xx] === 1) return true;
      return false;
    });
    if (!nearPrimary) { conflicts(mark, mark.length); continue; }
    pixels += mark.length;
    if (pixels * 100 > gray.length * 32) return needsLegacy ? { runs: null, needsLegacy, legacyConflict: true } : null;
    for (const p of mark) selected[p] = 2;
  }
  let fringe = selected;
  for (let radius = 0; radius < 2; radius++) {
    const next = fringe.slice();
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const p = y * w + x;
      if (contour[p] || gray[p] < coreCutoff || gray[p] >= 245) continue;
      const around = [p - 1, p + 1, p - w, p + w,
        p - w - 1, p - w + 1, p + w - 1, p + w + 1];
      if (around.some(q => fringe[q]) &&
          !around.some(q => contour[q] || gray[q] < coreCutoff && !selected[q])) next[p] = 1;
    }
    fringe = next;
  }
  const runs = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!fringe[y * w + x]) continue;
      const start = x;
      while (x + 1 < w && fringe[y * w + x + 1]) x++;
      runs.push([start, y, x - start + 1]);
    }
  }
  return { runs, needsLegacy, legacyConflict };
}

// Do not flood all antialias pixels as rim connectivity: that can preserve
// real writing. Only a straight, uniform, short faint seam may connect dark
// cores across the detector boundary. Start from the original robust rim
// only, so newly protected islands cannot chain through further faint seams.
function protectFaintBoundaryLinks(gray, w, h, focus, contour, rim, count, queueRim) {
  const {x: left, y: top, w: width, h: height} = focus;
  const right = left + width, bottom = top + height;
  const inside = (x, y) => x >= left && x < right && y >= top && y < bottom;
  const valid = (x, y) => x >= 0 && x < w && y >= 0 && y < h;
  for (let j = 0; j < count; j++) {
    const p = rim[j], x = p % w, y = Math.floor(p / w);
    if (gray[p] > 175 || inside(x, y)) continue;
    for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
      const firstX = x + dx, firstY = y + dy;
      if (!valid(firstX, firstY) || inside(firstX, firstY)) continue;
      const shade = gray[firstY * w + firstX];
      if (shade < 231 || shade >= 245) continue;
      let n = 1;
      while (n <= 4 && valid(x + (n + 1) * dx, y + (n + 1) * dy) &&
          gray[(y + (n + 1) * dy) * w + x + (n + 1) * dx] === shade) n++;
      if (n < 3 || n > 4) continue;
      const endX = x + (n + 1) * dx, endY = y + (n + 1) * dy;
      if (!valid(endX, endY) || !inside(endX, endY) ||
          Math.min(endX - left, right - 1 - endX, endY - top, bottom - 1 - endY) > 1) continue;
      const end = endY * w + endX;
      if (gray[end] > 175 || contour[end]) continue;
      for (let k = 1; k <= n; k++) contour[(y + k * dy) * w + x + k * dx] = 1;
      queueRim(end);
    }
  }
}

// Short detached dash-like components may belong to the same text line or
// sit beneath/alongside it. Require parallel overlap with real letter strokes
// or, for an inline dash, actual letters on both ends.
function lineHasPrimaryInk(selected, w, h, { horizontal, minX, maxX, minY, maxY }) {
  const [start, end, lo, hi] = horizontal ? [minX, maxX, minY, maxY] : [minY, maxY, minX, maxX];
  const along = horizontal ? w : h, across = horizontal ? h : w;
  const has = (u, v) => u >= 0 && u < along && v >= 0 && v < across &&
    selected[horizontal ? v * w + u : u * w + v] === 1;
  let overlap = 0;
  for (let u = start; u <= end; u++) {
    for (let v = lo - 5; v <= hi + 5; v++) {
      if (has(u, v)) { overlap++; break; }
    }
  }
  if (overlap * 2 >= end - start + 1) return true;
  const endHasInk = (u0, u1) => {
    for (let u = u0; u <= u1; u++)
      for (let v = lo - 1; v <= hi + 1; v++)
        if (has(u, v)) return true;
    return false;
  };
  return endHasInk(start - 4, start - 1) && endHasInk(end + 1, end + 4);
}

// The normal swatch vote uses donors up to three pixels from the stroke.
// For a single nearly tied one-pixel run, consult only *different* donors:
// one complete outer ring. The ring is evidence; it is never a paint mask.
function outerRingSupportsPaper(rgba, w, h, mask, x, y, paper) {
  if (x < 4 || y < 4 || x + 4 >= w || y + 4 >= h) return false;
  let total = 0, close = 0;
  const sides = [0, 0, 0, 0];
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== 4) continue;
    const p = (y + dy) * w + x + dx;
    if (mask[p]) continue;
    const i = 4 * p, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const distance = Math.max(Math.abs(r - paper[0]), Math.abs(g - paper[1]), Math.abs(b - paper[2]));
    if (rgba[i + 3] !== 255 || Math.min(r, g, b) < 245 ||
        Math.max(r, g, b) - Math.min(r, g, b) > 8 || distance > 8) return false;
    total++;
    if (distance <= 4) {
      close++;
      if (dx < 0) sides[0]++;
      if (dx > 0) sides[1]++;
      if (dy < 0) sides[2]++;
      if (dy > 0) sides[3]++;
    }
  }
  return total >= 12 && close * 4 >= total * 3 && sides.every(n => n >= 2);
}

// A contour may legitimately disqualify the whole crop as flat paper. Estimate
// paper from unmasked pixels around the actual strokes instead, not the global
// crop mode. Every run must support the same local swatch before a flat fill.
export function balloonPaperColor(rgba, w, h, runs) {
  if (!runs?.length) return null;
  const mask = new Uint8Array(w * h);
  for (const [x, y, n] of runs) mask.fill(1, y * w + x, y * w + x + n);
  function neighbors([x, y, n], visit) {
    let sampled = 0;
    for (let yy = Math.max(0, y - 3); yy < Math.min(h, y + 4); yy++) {
      for (let xx = Math.max(0, x - 3); xx < Math.min(w, x + n + 3); xx++) {
        const p = yy * w + xx;
        if (mask[p]) continue;
        const i = p * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
        sampled++;
        if (rgba[i + 3] === 255 && Math.min(r, g, b) >= 245 &&
            Math.max(r, g, b) - Math.min(r, g, b) <= 8) visit(r, g, b);
      }
    }
    return sampled;
  }
  // Overlapping run windows weight the samples near the actual strokes.
  // Choose an observed RGB, not a mean or a hard-coded white. Compression
  // can make a local run's exact mode differ from the surrounding paper.
  const bins = new Uint32Array(11 ** 3);
  let total = 0, best = 0, mode = 0;
  const vote = (r, g, b) => {
    const bin = (r - 245) * 121 + (g - 245) * 11 + b - 245;
    const count = ++bins[bin];
    total++;
    if (count > best) { mode = bin; best = count; }
  };
  for (const run of runs) neighbors(run, vote);
  if (!total || best * 2 <= total) return null;
  const paper = [245 + Math.floor(mode / 121), 245 + Math.floor(mode / 11) % 11, 245 + mode % 11];
  // Only a verified near-white majority gets the wider JPEG fringe band.
  // At least half of each local run's eligible donors must still be within
  // four levels, so a distant white majority cannot bleach actual 247 paper.
  const fringeBand = Math.min(...paper) >= 253 ? 8 : 4;
  let confirmedTie = false;
  for (const run of runs) {
    let light = 0, close = 0, agree = 0;
    const sampled = neighbors(run, (r, g, b) => {
      light++;
      const distance = Math.max(Math.abs(r - paper[0]), Math.abs(g - paper[1]), Math.abs(b - paper[2]));
      if (distance <= 4) close++;
      if (distance <= fringeBand) agree++;
    });
    if (light < 4 || light * 2 < sampled || agree * 3 < light * 2) return null;
    if (close * 2 < light) {
      // One ambiguous tip in an otherwise consistent balloon must not send
      // every letter to generative inpaint. Real low-contrast fields, sparse
      // donors, multiple ambiguities and coherent off-white paper still defer.
      if (confirmedTie || runs.length < 2 || fringeBand !== 8 || run[2] !== 1 ||
          light < 9 || light !== sampled || 2 * close + 1 !== light || agree * 5 < light * 4 ||
          !outerRingSupportsPaper(rgba, w, h, mask, run[0], run[1], paper)) return null;
      confirmedTie = true;
    }
  }
  return paper;
}


// A tightly packed letter can leave too few trustworthy donors within three
// pixels. Use a wider, still local white-paper witness only for faint scanning
// fringes; this never widens the contour-aware paint mask.
export function balloonFringePaperColor(rgba, w, h, runs) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 8 || h < 8 ||
      w * h > MAX_PIXELS || rgba?.length !== 4 * w * h || !runs?.length) return null;
  const mask = new Uint8Array(w * h);
  for (const [x, y, n] of runs) {
    if (![x, y, n].every(Number.isInteger) || x < 0 || y < 0 || y >= h ||
        n <= 0 || x + n > w) return null;
    mask.fill(1, y * w + x, y * w + x + n);
  }
  let total = 0, white = 0, fringe = false;
  const closeTones = new Uint32Array(8);
  for (const [x, y, n] of runs) {
    let samples = 0, near = 0, close = 0, inner = 0, innerLight = 0;
    let closest = 0;
    closeTones.fill(0);
    for (let yy = Math.max(0, y - 6); yy <= Math.min(h - 1, y + 6); yy++) {
      for (let xx = Math.max(0, x - 6); xx <= Math.min(w - 1, x + n + 5); xx++) {
        const p = yy * w + xx;
        if (mask[p]) continue;
        const k = p * 4, r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
        const lo = Math.min(r, g, b);
        if (rgba[k + 3] !== 255 || lo < 230 || Math.max(r, g, b) - lo > 4) return null;
        samples++;
        if (lo >= 247) near++;
        if (lo >= 251) close++;
        if (lo === 255) white++;
        // Uniformly off-white material immediately surrounding ink is not
        // scanner fringe. Require that a close donor window is not almost
        // entirely off-white, even when it passes the wider luminance vote.
        if (Math.abs(yy - y) <= 2 && xx >= x - 2 && xx < x + n + 2) {
          closest++;
          if (lo >= 247 && lo < 255) closeTones[lo - 247]++;
        }
        // A coherent off-white field touching the glyph vetoes the wider
        // vote. Distant white paper cannot outvote these closest donors.
        if (Math.abs(yy - y) <= 3 && xx >= x - 3 && xx < x + n + 3) {
          inner++;
          if (lo >= 249) innerLight++;
        }
        // Check faint antialias evidence adjacent to positively selected ink,
        // not arbitrary gray pixels far away in the donor window.
        if (lo < 247) {
          for (let dy = -1; dy <= 1; dy++) {
            const ay = yy + dy;
            if (ay < 0 || ay >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const ax = xx + dx;
              if (ax >= 0 && ax < w && mask[ay * w + ax]) fringe = true;
            }
          }
        }
      }
    }
    if (samples < 16 || near * 10 < samples * 9 || close * 10 < samples * 7 ||
        inner < 4 || innerLight * 2 <= inner ||
        closest >= 16 && closeTones.some((count, i) =>
          (count + (closeTones[i + 1] ?? 0)) * 10 >= closest * 9)) return null;
    total += samples;
  }
  // White is observed, never assumed: retain off-white or mixed balloons on
  // their existing path even if they happen to have a few white pixels.
  return fringe && white * 2 > total ? [255, 255, 255] : null;
}

// A contour can enter the old radius-three donor window without touching
// the glyph. The complete one-pixel ring is a separate white-paper witness.
// Use this only with a nonconflicting, contour-checked mask.
export function sealedWhitePaperColor(rgba, w, h, runs) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 8 || h < 8 ||
      w * h > MAX_PIXELS || rgba?.length !== w * h * 4 || !runs?.length) return null;
  const marks = new Uint8Array(w * h);
  for (const [x, y, n] of runs) {
    if (![x, y, n].every(Number.isInteger) || x < 1 || y < 1 || y + 1 >= h ||
        n <= 0 || x + n >= w) return null;
    for (let p = y * w + x; p < y * w + x + n; p++) marks[p] = 1;
  }
  let samples = 0, stamp = 0;
  const queue = new Int32Array(marks.length);
  const donorStamp = new Uint32Array(marks.length);
  for (let seed = 0; seed < marks.length; seed++) {
    if (marks[seed] !== 1) continue;
    queue[0] = seed;
    marks[seed] = 2;
    stamp++;
    let tail = 1, localSamples = 0, localWhite = 0, localNearWhite = 0;
    for (let i = 0; i < tail; i++) {
      const p = queue[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q = p + dy * w + dx;
        if (marks[q]) {
          if (marks[q] === 1) {
            marks[q] = 2;
            queue[tail++] = q;
          }
          continue;
        }
        const previous = donorStamp[q];
        if (previous === stamp) continue;
        const k = q * 4, lo = Math.min(rgba[k], rgba[k + 1], rgba[k + 2]);
        const hi = Math.max(rgba[k], rgba[k + 1], rgba[k + 2]);
        if (rgba[k + 3] !== 255 || lo < 245 || hi - lo > 2) return null;
        donorStamp[q] = stamp;
        localSamples++;
        if (lo === 255) localWhite++;
        if (lo >= 253) localNearWhite++;
        if (!previous) samples++;
      }
    }
    // A neighboring glyph cannot lend donors. For each component, require
    // at least two thirds within two RGB levels of white, including at
    // least one third exact-white anchors. Scanned paper need not be 255
    // everywhere, but a coherent off-white field cannot pass.
    if (!localSamples || localNearWhite * 3 < localSamples * 2 ||
        localWhite * 3 < localSamples) return null;
  }
  return samples >= 16 ? [255, 255, 255] : null;
}

function profile(gray, w, y, rows) {
  const result = new Float64Array(w);
  const entries = new Uint8Array(rows);
  for (let x = 0; x < w; x++) {
    for (let k = 0; k < rows; k++) entries[k] = gray[(y + k) * w + x];
    entries.sort();
    result[x] = (entries[rows >> 1] + entries[(rows - 1) >> 1]) / 2;
  }
  return result;
}

function textureAgreement(top, bottom, lo, hi) {
  let aa = 0, bb = 0, ab = 0, oscillations = 0, last = 0;
  for (let x = lo + 1; x < hi; x++) {
    const a = top[x] - top[x - 1], b = bottom[x] - bottom[x - 1];
    aa += a * a; bb += b * b; ab += a * b;
    const sign = a > 14 ? 1 : a < -14 ? -1 : 0;
    if (sign && last && sign !== last) oscillations++;
    if (sign) last = sign;
  }
  const n = hi - lo - 1;
  return aa >= n * 300 && bb >= n * 300 && ab > 0 && ab * ab >= aa * bb * 0.56 &&
    oscillations * 4 >= n;
}

// Replace only within the focus rectangle and only in locally verified
// vertical screentone blocks. Same-column interpolation preserves phase.
export function screentoneCleanup(rgba, w, h, focus, sparse = null) {
  const gray = sampleGray(rgba, w, h);
  if (!gray || !focus) return null;
  const { x, y, w: ww, h: hh } = focus;
  const rows = 8, gap = 2, y0 = y - gap - rows, y1 = y + hh + gap;
  if (![x, y, ww, hh].every(Number.isInteger) || ww < 36 || hh < 24 ||
      x < 0 || x + ww > w || y0 < 0 || y1 + rows > h) return null;
  const top = profile(gray, w, y0, rows), bot = profile(gray, w, y1, rows);
  if (!textureAgreement(top, bot, x, x + ww)) return null;
  const block = 16;
  for (let k = 0; k < ww; k += block) {
    const end = Math.min(k + block, ww);
    // A returned texture completes the entire target. Unverified columns
    // must never hide leftover lettering behind a successful partial repair.
    if (!textureAgreement(top, bot, Math.max(x, x + k - 4), Math.min(x + ww, x + end + 4))) return null;
  }
  const estimate = (column, row) => {
    const f = (row - (y0 + (rows - 1) / 2)) / (y1 - y0);
    return byte(top[column] * (1 - f) + bot[column] * f);
  };
  // An ordinary sparse mask can legitimately include connected strokes beyond
  // the rectangle. Reject when it shows a matching, materially different
  // interior/exterior pair at the edge; its one-pixel paper halo alone is
  // not evidence. Defer to the existing sparse-model path, never paint here
  // beyond the focus with an unverified stripe.
  if (sparse && hasInkOverhang(gray, w, h, focus, sparse, estimate)) return null;
  const output = new Uint8ClampedArray(rgba);
  let changed = 0, retained = 0;
  for (let j = 0; j < hh; j++) {
    for (let k = 0; k < ww; k++) {
      const column = x + k, p = (y + j) * w + column;
      const predicted = estimate(column, y + j);
      const delta = Math.abs(gray[p] - predicted);
      if (delta <= 12) { retained++; continue; }
      // These pixels differ materially from a verified same-column estimate.
      // Feathering back to source here would reintroduce edge-touching glyphs.
      output.fill(predicted, p * 4, p * 4 + 3);
      changed++;
    }
  }
  // A whole-box mismatch is not lettering; prefer the original LaMa path.
  if (!changed || retained * 100 < ww * hh * 25) return null;
  return output;
}


function hasInkOverhang(gray, w, h, focus, { x: sx, y: sy, runs }, estimate) {
  const { x, y, w: width, h: height } = focus;
  const right = x + width, bottom = y + height;
  // Demoting a completed stripe is stricter than painting a local residual:
  // small source/donor differences in two neighboring pixels may be phase
  // jitter. Require a strong departure on both sides of the edge.
  const minEvidence = 32;
  for (const [start, row, size] of runs) {
    const yy = row + sy;
    if (yy < Math.max(0, y - 1) || yy > Math.min(h - 1, bottom)) continue;
    for (let xx = Math.max(0, x - 1, start + sx);
      xx < Math.min(w, right + 1, start + sx + size); xx++) {
      if (xx >= x && xx < right && yy >= y && yy < bottom) continue;
      const outer = gray[yy * w + xx], excess = outer - estimate(xx, yy);
      if (!(outer >= 190 && excess >= minEvidence || outer <= 175 && excess <= -minEvidence)) continue;
      for (let iy = Math.max(y, yy - 1); iy < Math.min(bottom, yy + 2); iy++) {
        for (let ix = Math.max(x, xx - 1); ix < Math.min(right, xx + 2); ix++) {
          const inner = gray[iy * w + ix], offset = inner - estimate(ix, iy);
          if (outer >= 190 && inner >= 190 && excess >= minEvidence && offset >= minEvidence ||
              outer <= 175 && inner <= 175 && excess <= -minEvidence && offset <= -minEvidence) return true;
        }
      }
    }
  }
  return false;
}

// Centered automatic lettering near a detected balloon's edges needs an
// interior gutter. Do not move guides, source masks, or manually moved text.
export function balloonLayoutBox(region, width, height) {
  const { style, bubble } = region;
  const normal = { w: width, h: height };
  if (region.cls !== "text_bubble" || !bubble || region.shape !== "rect" ||
      region.rot || region.translationPosition || !style?.autoFit || style.keep ||
      style.outline || (style.align && style.align !== "center") ||
      style.manualStyleKeys?.includes("size") ||
      ![width, height, bubble.w].every(Number.isFinite) ||
      width < 28 || height < 24 || bubble.w <= 0 || width * 100 < bubble.w * 85) return normal;
  const w = Math.max(16, Math.min(width, bubble.w) - 2 * Math.max(4, Math.round(bubble.w * 0.08)));
  return { w, h: height - 4 };
}

// Final authority order: model guesses, then fully reconstructed pixels,
// then verified flat fills. Array.sort is stable, preserving same-tier order.
export function orderCleanupTargets(targets) {
  const priority = target => target.paper ? 2 : target.texture ? 1 : 0;
  return [...targets].sort((a, b) => priority(a) - priority(b));
}

export function applyReconstructedTexture(current, original, texture, ownership, tile, pageWidth) {
  for (let p = 0; p < original.length; p += 4) {
    const local = p / 4;
    const global = (tile.y + Math.floor(local / tile.w)) * pageWidth + tile.x + local % tile.w;
    if (ownership[global]) continue;
    let changed = false;
    for (let q = 0; q < 4; q++) changed ||= texture[p + q] !== original[p + q];
    if (changed) {
      current.set(texture.subarray(p, p + 4), p);
      ownership[global] = 1;
    }
  }
}
