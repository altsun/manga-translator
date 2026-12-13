import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inkMaskRuns } from "../../src/ink-mask.js";
import { pathShape } from "../../src/regions.js";

const w = 16, h = 12;
const possibilities = [5, 6, 7, 8, 9, 10].flatMap(x => [[x, 4], [x, 5]]);
const border = Array.from({ length: h }, (_, y) => [0, y]);
const key = (x, y) => `${x},${y}`;
function rgb(points, background = 255) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([background, background, background, 255], 4 * i);
  for (const [x, y] of points) data.set([0, 0, 0, 255], 4 * (w * y + x));
  return data;
}

function pixels(runs) {
  const coords = new Set();
  for (const [x, y, n] of runs || []) {
    assert.ok(Number.isInteger(n) && n > 0 && x > 0 && x + n < w && y > 0 && y < h - 1);
    for (let i = 0; i < n; i++) {
      assert.equal(coords.has(key(x + i, y)), false);
      coords.add(key(x + i, y));
    }
  }
  return coords;
}

let states = 0;
for (let state = 0; state < 2 ** possibilities.length; state++) {
  const ink = possibilities.filter((_, i) => state & (1 << i));
  const expected = new Set(ink.flatMap(([x, y]) =>
    [[x, y], [x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].map(([xx, yy]) => key(xx, yy))));
  const runs = inkMaskRuns(rgb([...border, ...ink]), w, h);
  assert.equal(runs === null, expected.size === 0);
  assert.deepEqual(pixels(runs), expected);
  states++;
}
const fullRectMutant = Array.from({ length: h - 2 }, (_, y) => [1, y + 1, w - 2]);
assert.notDeepEqual(pixels(fullRectMutant), pixels(inkMaskRuns(rgb([...border, [8, 4]]), w, h)));
assert.equal(inkMaskRuns(rgb([[8, 4]], 70), w, h), null);

const actual = [];
pathShape({ beginPath() {}, rect: (...bounds) => actual.push(bounds) },
  { kind: "runs", x: 30, y: 100, runs: [[3, 5, 2], [9, 5, 1]] });
assert.deepEqual(actual, [[33, 105, 2, 1], [39, 105, 1, 1]]);

const source = readFileSync(new URL("../../src/inpaint.js", import.meta.url), "utf8");
const routine = source.slice(source.indexOf("export async function inpaintImage("), source.indexOf("// Inpaint theo mask raster"));
assert.match(routine, /if \(!runs\) \{\s*skipped\+\+;\s*continue;\s*\}/);
assert.match(routine, /squareMask\(shape, win, S, ox, oy\)/);
assert.match(routine, /blendInpaintRegion\(octx, winRes, win, shape, preserveBorder\)/);
const assertSameClip = (text) =>
  assert.match(text, /blendInpaintRegion\(octx, winRes, win, shape, preserveBorder\)/);
assert.throws(() => assertSameClip(routine.replace("win, shape, preserveBorder", "win, rectangularShape, false")));
console.log(`${states} ink configurations, two rectangle-regression controls, and mask routing passed.`);

function orientedPixels(transpose, paint, longSide = 90) {
  const width = transpose ? longSide : 30;
  const height = transpose ? 30 : longSide;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  paint((x, y) => {
    const i = 4 * (transpose ? x * width + y : y * width + x);
    data.fill(0, i, i + 3);
  });
  return { data, width, height };
}
const oldFilter = (componentW, componentH, width, height) =>
  componentW * 4 >= 3 * width || componentH * 4 >= 3 * height;
let shortAxisCases = 0;
for (const transpose of [false, true]) for (const size of [23, 24, 25, 26]) {
  for (const offset of [2, 3, 4]) {
    const fixture = orientedPixels(transpose, put => {
      for (let i = 0; i < size; i++) {
        put(offset + i, 8); put(offset + i, 8 + size - 1);
        put(offset, 8 + i); put(offset + size - 1, 8 + i);
      }
    });
    const { data, width, height } = fixture;
    const touches = offset + size === 30;
    const runs = inkMaskRuns(data, width, height);
    assert.equal(runs === null, touches);
    if (!touches) assert.equal(oldFilter(size, size, width, height), true);
    shortAxisCases++;
  }
  const line = orientedPixels(transpose, put => {
    for (let i = 0; i < size; i++) put(2 + i, 35);
  });
  assert.equal(inkMaskRuns(line.data, line.width, line.height), null);
  shortAxisCases++;
}
console.log(`${shortAxisCases} short-axis glyph and rule cases; old single-axis filter rejected valid glyphs.`);
