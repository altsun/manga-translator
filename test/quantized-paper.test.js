import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { flatPaperColor } from "../src/flat-paper.js";

const W = 20, H = 18;
const cells = Array.from({ length: W * H }, (_, i) => i);
const xy = i => [i % W, Math.floor(i / W)];
const rim = i => {
  const [x, y] = xy(i);
  return Math.min(x, y, W - 1 - x, H - 1 - y) < 2;
};
const gap = (i, j) => {
  const [x, y] = xy(i), [u, v] = xy(j);
  return Math.max(Math.abs(x - u), Math.abs(y - v));
};
function fixture(width, tone, exactIndex, fringeCount, fringeTone, flaw) {
  // Hand-labelled run and an independently enumerated distance-one ring.
  const glyph = Array.from({ length: width }, (_, i) => 8 * W + 9 + i);
  const bg = cells.filter(i => !rim(i) && !glyph.includes(i));
  const adjacent = bg.filter(i => Math.min(...glyph.map(j => gap(i, j))) === 1);
  const detached = bg.findLast(i => adjacent.every(j => gap(i, j) > 2));
  const pale = adjacent.slice(0, fringeCount);
  const mask = new Uint8ClampedArray(W * H * 4);
  const write = (i, r, g = r, b = r, alpha = 255) => mask.set([r, g, b, alpha], 4 * i);
  for (const i of cells) write(i, tone);
  for (const i of glyph) write(i, 22);
  const exact = [Math.floor(bg.length / 2), Math.ceil(bg.length / 2), Math.floor(bg.length * .8)][exactIndex];
  for (const [j, i] of bg.filter(i => !pale.includes(i)).slice(exact).entries()) write(i, tone - 1 - (j % 2));
  for (const i of pale) write(i, fringeTone);
  if (flaw === "detached") write(detached, 244);
  if (flaw === "texture") write(detached, 228);
  if (flaw === "alpha") write(0, tone, tone, tone, 254);
  if (flaw === "chroma") write(detached, 255, 247, 255);
  if (flaw === "rim") write(0, 244);
  const runs = [[9, 8, width]];
  const expected = tone >= 250 && exact >= Math.ceil(bg.length / 2) && flaw === "none" &&
    (tone - fringeTone <= 5 && fringeTone >= 245 || fringeCount <= Math.floor(bg.length / 50))
    ? [tone, tone, tone] : null;
  return { mask, runs, expected };
}
function run(impl, width, tone, exactIndex, fringeCount, fringeTone, flaw) {
  const { mask, runs, expected } = fixture(width, tone, exactIndex, fringeCount, fringeTone, flaw);
  const unmodified = mask.slice();
  assert.equal(impl(mask, W, H, runs), null, "legacy exact mode must reject this fixture");
  assert.deepEqual(impl(mask, W, H, runs, { allowQuantized: true }), expected,
    "strict quantized backdrop");
  assert.deepEqual(mask, unmodified, "classification must not alter source");
}

test("quantized white paper: exhaustive bounded swatches, counts and exclusions", () => {
  for (const width of [1, 5]) for (const tone of [249, 250, 255]) for (const exact of [0, 1, 2])
    for (const count of [0, 1, 4, 5]) for (const fringe of [244, 247])
      for (const flaw of ["none", "detached", "texture", "alpha", "chroma", "rim"])
        run(flatPaperColor, width, tone, exact, count, fringe, flaw);
});

test("quantized white paper: rejects regression to exact mode and broadened admission", () => {
  const source = readFileSync(new URL("../src/flat-paper.js", import.meta.url), "utf8").replaceAll("export function", "function");
  const create = (before, after) => {
    assert.ok(source.includes(before));
    return new Function(source.replace(before, after) + "\nreturn flatPaperColor;")();
  };
  const exactOnly = create("!allowQuantized ||", "true ||");
  assert.throws(() => run(exactOnly, 1, 255, 1, 1, 244, "none"), /strict quantized backdrop/);
  const farFringe = create("!attached ||", "false ||");
  assert.throws(() => run(farFringe, 1, 255, 2, 0, 244, "detached"), /strict quantized backdrop/);
  const unlimitedFringe = create("++fringe * 100 > interior * 2", "false");
  assert.throws(() => run(unlimitedFringe, 1, 255, 1, 5, 247, "none"), /strict quantized backdrop/);
  const noMajority = create("modeCount * 2 < interior", "false");
  assert.throws(() => run(noMajority, 1, 255, 0, 0, 247, "none"), /strict quantized backdrop/);
});
