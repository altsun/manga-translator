import assert from "node:assert/strict";
import test from "node:test";
import { paperNumberRegion, repairPaperGhostPixels } from "../src/paper-ghost.js";

const W = 9, H = 7;
const paper = [253, 253, 253, 255];
const sourceInk = [24, 24, 24, 255];
const ghostInk = [138, 138, 138, 255];

function rgb(w, h, color) {
  const data = new Uint8ClampedArray(4 * w * h);
  for (let i = 0; i < w * h; i++) data.set(color, 4 * i);
  return data;
}

test("paper number recognition covers whole labels and fused title+page cells", () => {
  const base = { cls: "text_free", shape: "rect", rot: 0, style: { eraseMode: "text", fill: true } };
  for (const [source, text, expected] of [
    ["101", "101", true],
    [" 101. ", "101", true],
    ["[Original title] 101", "Chương 10 [Bản dịch] 101", true],
    ["Original title 101", "Bản dịch 101", true],
    ["Chapter101", "Chương101", false],
    ["title no digits", "tiêu đề", false],
    ["title 101", "different 111", false],
  ]) assert.equal(paperNumberRegion({ ...base, source, text }), expected, `${source} -> ${text}`);
  assert.equal(paperNumberRegion({ ...base, source: "101", text: "101", style: { eraseMode: "none" } }), false);
  assert.equal(paperNumberRegion({ ...base, source: "101", text: "101", style: { keep: true } }), false);
  assert.equal(paperNumberRegion({ ...base, source: "101", text: "101", cls: "text_bubble" }), false);
});

test("stale neutral residue is repaired only at source glyph pixels on flat paper", () => {
  const original = rgb(W, H, paper);
  const clean = rgb(W, H, paper);
  for (const x of [2, 3, 4, 5, 6]) {
    original.set(sourceInk, (3 * W + x) * 4);
    original.set([210, 210, 210, 255], (4 * W + x) * 4);
    original.set([244, 244, 244, 255], (5 * W + x) * 4);
    clean.set(ghostInk, (3 * W + x) * 4);
    clean.set(ghostInk, (4 * W + x) * 4);
    clean.set(ghostInk, (5 * W + x) * 4);
  }
  clean.set([96, 96, 96, 255], (0 * W + 8) * 4);
  const originalBefore = original.slice(), cleanBefore = clean.slice();
  const repaired = repairPaperGhostPixels(original, clean, W, H);
  assert.ok(repaired);
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = Math.floor(i / W);
    if ((y === 3 || y === 4 || y === 5) && x >= 2 && x <= 6)
      assert.deepEqual([...repaired.subarray(i * 4, i * 4 + 4)], paper);
    else assert.equal(repaired[i * 4], clean[i * 4], "unrelated artwork is untouched");
  }
  assert.deepEqual(original, originalBefore, "source pixels are immutable");
  assert.deepEqual(clean, cleanBefore, "clean input is immutable");
});

test("automatic ghost repair fails closed on textured, colored, translucent or missing source ink", () => {
  const original = rgb(W, H, paper);
  const clean = rgb(W, H, paper);
  for (const x of [2, 3, 4, 5, 6]) {
    original.set(sourceInk, (3 * W + x) * 4);
    clean.set(ghostInk, (3 * W + x) * 4);
  }
  assert.equal(repairPaperGhostPixels(rgb(W, H, paper), clean, W, H), null, "no source glyph");
  const textured = clean.slice();
  textured.set([244, 244, 244, 255], (1 * W + 2) * 4);
  assert.equal(repairPaperGhostPixels(original, textured, W, H), null, "uneven paper");
  const colored = clean.slice();
  colored.set([130, 150, 120, 255], (3 * W + 3) * 4);
  assert.equal(repairPaperGhostPixels(original, colored, W, H), null, "colored residue");
  const translucent = clean.slice();
  translucent.set([138, 138, 138, 127], (3 * W + 3) * 4);
  assert.equal(repairPaperGhostPixels(original, translucent, W, H), null, "translucent residue");
});
