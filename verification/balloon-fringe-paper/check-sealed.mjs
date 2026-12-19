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
const expect = white => white > ring.length / 2 ? wht.slice(0, 3) : null;
assert.equal(ring.length, 20);
let accepted = 0;
for (let bits = 0; bits < 4096; bits++) {
  const colors = ring.map((_, i) => i >= 12 || ((bits >> i) & 1) ? wht : gray);
  const whites = 8 + bits.toString(2).replaceAll("0", "").length;
  const rgba = fixture(colors);
  const before = rgba.slice();
  assert.deepEqual(sealedWhitePaperColor(rgba, w, h, runs), expect(whites), "strict ring majority");
  assert.deepEqual(rgba, before, "classification never changes input");
  accepted += Number(whites > 10);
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
