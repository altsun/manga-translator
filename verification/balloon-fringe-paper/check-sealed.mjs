import assert from "node:assert/strict";
import { sealedWhitePaperColor } from "../../src/reconstruct-cleanup.js";
const w = 16, h = 14, runs = [[5, 6, 6], [5, 7, 6]];
const points = Array.from({ length: w * h }, (_, p) => [p % w, Math.floor(p / w)]);
const shape = ([x, y]) => x >= 5 && x <= 10 && y >= 6 && y <= 7;
// Rectangle-distance oracle; no expansion from the algorithm's input runs.
const ring = points.filter(([x, y]) => x >= 4 && x <= 11 && y >= 5 && y <= 8 && !shape([x, y]));
const wht = [255, 255, 255, 255], gray = [248, 248, 248, 255], ink = [49, 49, 49, 255];
const faults = [[244, 244, 244, 255], [249, 246, 246, 255], [255, 255, 255, 254]];
function fixture(colors) {
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  const write = ([x, y], value) => rgba.set(value, 4 * (y * w + x));
  points.filter(shape).forEach(p => write(p, ink));
  ring.forEach((p, i) => write(p, colors[i]));
  // A distant original panel contour must neither act as a donor nor veto the fill.
  for (let y = 0; y < h; y++) write([2, y], ink);
  return rgba;
}
const expect = white => white >= 14 ? wht.slice(0, 3) : null;
assert.equal(ring.length, 20);
let accepted = 0;
for (let bits = 0; bits < 4096; bits++) {
  const colors = ring.map((_, i) => i >= 12 || ((bits >> i) & 1) ? wht : gray);
  const whites = 8 + bits.toString(2).replaceAll("0", "").length;
  const rgba = fixture(colors);
  const before = rgba.slice();
  assert.deepEqual(sealedWhitePaperColor(rgba, w, h, runs), expect(whites), "minimum local near-white ratio");
  assert.deepEqual(rgba, before, "classification never changes input");
  accepted += Number(expect(whites) !== null);
}
for (let i = 0; i < ring.length; i++) for (const fault of faults) {
  const colors = ring.map((_, j) => i === j ? fault : wht);
  assert.equal(sealedWhitePaperColor(fixture(colors), w, h, runs), null, "every ring pixel can veto");
}
const clean = fixture(ring.map(() => wht));
assert.deepEqual(sealedWhitePaperColor(clean, w, h, runs), [255, 255, 255]);
assert.equal(sealedWhitePaperColor(clean, w, h, [[0, 6, 6]]), null, "truncated ring");
assert.equal(sealedWhitePaperColor(clean, w, h, [[5, 0, 6]]), null, "truncated ring");
assert.equal(sealedWhitePaperColor(clean, w, h, [[5, 7, 1]]), null, "too few unique donors");
assert.equal(sealedWhitePaperColor(clean.subarray(1), w, h, runs), null, "bad RGBA length");
console.log(`sealed white paper: 4096 bounded ring states (${accepted} accepted), 60 donor vetoes, 4 boundary/shape controls`);

const tw = 36, th = 24;
const two = [[6, 8, 3], [6, 9, 3], [6, 10, 3], [21, 8, 8], [21, 9, 8], [21, 10, 8]];
// The left 3x3 patch has a 16-member ring. The other glyph's white
// ring supplies an overall majority even if the left field is all gray.
const donors = Array.from({ length: 25 }, (_, i) => [i % 5, Math.floor(i / 5)])
  .filter(([x, y]) => x === 0 || x === 4 || y === 0 || y === 4);
for (let n = 0; n <= 16; n++) {
  for (const flip of [false, true]) {
    const rgba = new Uint8ClampedArray(tw * th * 4).fill(255);
    for (let i = 0; i < donors.length; i++) {
      const [x, y] = donors[flip ? donors.length - 1 - i : i];
      rgba.set(i < n ? wht : gray, 4 * ((y + 7) * tw + x + 5));
    }
    for (const [x, y, size] of two) for (let j = 0; j < size; j++) {
      rgba.set(ink, 4 * (y * tw + x + j));
    }
    assert.deepEqual(sealedWhitePaperColor(rgba, tw, th, two), n >= 11 ? [255, 255, 255] : null,
      "global majority cannot overrule a disconnected off-white local field");
  }
}
console.log("sealed white paper: 34 two-component boundary cases, including a rejected aggregate-only mutant witness");

const q253 = [253, 253, 253, 255];
let mixtures = 0;
for (let exact = 0; exact <= ring.length; exact++) {
  for (let near = 0; exact + near <= ring.length; near++) {
    const colors = ring.map((_, i) => i < exact ? wht : i < exact + near ? q253 : gray);
    const proven = exact >= 7 && exact + near >= 14;
    assert.deepEqual(sealedWhitePaperColor(fixture(colors), w, h, runs),
      proven ? [255, 255, 255] : null, "independent modest scanning-fringe tolerance");
    mixtures++;
  }
}
console.log(`sealed white paper: ${mixtures} exact-white / near-white ring mixtures`);
