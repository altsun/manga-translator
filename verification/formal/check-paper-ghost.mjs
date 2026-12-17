import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paperNumberRegion, repairPaperGhostPixels } from "../../src/paper-ghost.js";

const W = 9, H = 7, PAPER = [253, 253, 253, 255];
const SOURCE_INK = [24, 24, 24, 255], GHOST_INK = [138, 138, 138, 255];
const GUARD = 4 * (0 * W + 0);
const cells = Array.from({ length: W * H }, (_, i) => i);
const seeds = cells.filter(i => {
  const x = i % W, y = Math.floor(i / W);
  return x >= 3 && x <= 5 && y >= 2 && y <= 4;
});

function pixels(fill = PAPER) {
  const data = new Uint8ClampedArray(4 * W * H);
  for (let i = 0; i < W * H; i++) data.set(fill, 4 * i);
  return data;
}

function halo(selected) {
  const expanded = new Set();
  for (const i of selected) {
    const x = i % W, y = Math.floor(i / W);
    expanded.add(i);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < W && yy >= 0 && yy < H) expanded.add(yy * W + xx);
    }
  }
  return expanded;
}

function boundaryRing(selected) {
  const inner = halo(selected);
  const outer = new Set();
  for (const i of inner) {
    const x = i % W, y = Math.floor(i / W);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < W && yy >= 0 && yy < H) outer.add(yy * W + xx);
    }
  }
  return [...outer].filter(i => !inner.has(i));
}

function fixture(selected, variant) {
  const original = pixels(), clean = pixels();
  for (const index of selected) {
    original.set(SOURCE_INK, 4 * index);
    if (variant !== "clean") clean.set(GHOST_INK, 4 * index);
  }
  clean.set([96, 96, 96, 255], GUARD);
  if (variant === "colored") clean.set([130, 150, 120, 255], 4 * selected[0]);
  if (variant === "translucent") clean.set([138, 138, 138, 127], 4 * selected[0]);
  if (variant === "textured") {
    const at = boundaryRing(selected)[0];
    clean.set([235, 235, 235, 255], 4 * at);
  }
  let expected = null;
  if (variant === "ghost") {
    expected = new Uint8ClampedArray(clean);
    for (const index of selected) expected.set(PAPER, 4 * index);
  }
  return { original, clean, expected };
}

export function verifyPaperGhostPolicy() {
  let states = 0;
  for (let bits = 1; bits < 1 << seeds.length; bits++) {
    const selected = seeds.filter((_, i) => bits & (1 << i));
    for (const variant of ["ghost", "clean", "colored", "translucent", "textured"]) {
      const { original, clean, expected } = fixture(selected, variant);
      const originalBefore = original.slice(), cleanBefore = clean.slice();
      assert.deepEqual(repairPaperGhostPixels(original, clean, W, H), expected,
        `bounded ghost oracle rejected ${variant}`);
      assert.deepEqual(original, originalBefore, "source snapshot is immutable");
      assert.deepEqual(clean, cleanBefore, "saved clean snapshot is immutable");
      states++;
    }
  }
  assert.equal(repairPaperGhostPixels(pixels(), pixels(), W, H), null,
    "clean pixels without source glyphs cannot be guessed into a repair");

  const base = { cls: "text_free", shape: "rect", rot: 0, style: { eraseMode: "text", fill: true } };
  for (const [source, text, expected] of [
    ["101", "101", true],
    [" 101. ", "101", true],
    ["[Original title] 101", "Chương 10 [Bản dịch] 101", true],
    ["Original title 101", "Bản dịch 101", true],
    ["Chapter101", "Chương101", false],
    ["title no digits", "tiêu đề", false],
    ["title 101", "different 111", false],
  ]) assert.equal(paperNumberRegion({ ...base, source, text }), expected);
  for (const override of [
    { style: { eraseMode: "none", fill: true } },
    { style: { eraseMode: "text", fill: false } },
    { style: { eraseMode: "text", fill: true, keep: true } },
    { cls: "text_bubble" },
    { rot: 3 },
  ]) assert.equal(paperNumberRegion({ ...base, source: "101", text: "101", ...override }), false);

  const selected = seeds;
  const original = pixels();
  for (const index of selected) original.set(SOURCE_INK, 4 * index);
  const mutants = [
    ["repaint unrelated clean marks", (a, b) => {
      const out = new Uint8ClampedArray(b);
      for (let i = 0; i < W * H; i++) if (out[4 * i] < 200) out.set(PAPER, 4 * i);
      return out;
    }, "ghost"],
    ["publish a partial repair", (a, b) => {
      const out = new Uint8ClampedArray(b);
      out.set(PAPER, 4 * selected[0]);
      return out;
    }, "ghost"],
    ["skip flat-paper validation", (a, b) => {
      const out = new Uint8ClampedArray(b);
      for (const index of selected) out.set(PAPER, 4 * index);
      return out;
    }, "textured"],
  ];
  for (const [name, impl, variant] of mutants) {
    const { original: source, clean, expected } = fixture(selected, variant);
    assert.notDeepEqual(impl(source, clean), expected, `negative control survived: ${name}`);
  }

  const render = readFileSync(new URL("../../src/render.js", import.meta.url), "utf8");
  const flatBrush = readFileSync(new URL("../../src/flat-brush.js", import.meta.url), "utf8");
  assert.match(flatBrush, /from "\.\/flat-brush-policy\.js"/);
  assert.match(render, /import \{ cleanupCrop \} from "\.\/cleanup-policy\.js";/);
  assert.match(render, /import \{ paperNumberRegion, repairPaperGhostPixels \} from "\.\/paper-ghost\.js";/);
  const restored = render.indexOf("restoreKept(ctx, r, originalImage);");
  const repaired = render.indexOf("repairPaperNumberGhosts(ctx, originalImage, regions);");
  const typeset = render.indexOf("const titles = tableTitleLayouts(regions, page, preferredSize);");
  assert.ok(restored >= 0 && restored < repaired && repaired < typeset,
    "clean-layer repair must run before translated typesetting");
  return { states, negativeControls: mutants.length };
}
