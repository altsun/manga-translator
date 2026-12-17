import assert from "node:assert/strict";
import test from "node:test";
import { buildRegions, defaultStyle, enableCustomTextStyle, eraseShape, fitText } from "../src/regions.js";
import { blendInpaintRegion } from "../src/inpaint.js";

const metrics = () => ({
  font: "",
  measureText(text) {
    return { width: [...text].length * Number(this.font.match(/(\d+)px/)[1]) / 2 };
  },
});

test("auto-fit uses the preferred font cap in a roomy balloon", () => {
  const out = fitText(metrics(), "Chào cậu", 250, 120, defaultStyle(24));
  assert.equal(out.size, 24);
  assert.deepEqual(out.lines, ["Chào cậu"]);
});

test("auto-fit shrinks a line to fit without dropping untranslated characters", () => {
  const text = "Đây là một câu thoại dài";
  const out = fitText(metrics(), text, 72, 37, defaultStyle(24));
  assert.ok(out.size < 24);
  assert.equal(out.overflow, undefined);
  assert.equal(out.lines.join("").replace(/\s/g, ""), text.replace(/\s/g, ""));
});

test("manual font size and explicit line breaks are preserved", () => {
  const out = fitText(metrics(), "Xin\nchào", 160, 100, { ...defaultStyle(21), autoFit: false });
  assert.equal(out.size, 21);
  assert.deepEqual(out.lines, ["Xin", "chào"]);
});

test("auto-fit keeps a proper name whole when modest shrinking is enough", () => {
  const style = { ...defaultStyle(12), textTransform: "uppercase" };
  const first = fitText(metrics(), "TÔI LÀ YATSUHASHI MIYAKO", 58, 120, style);
  assert.equal(first.size, 10);
  assert.equal(first.overflow, undefined);
  assert.deepEqual(first.lines, ["TÔI LÀ", "YATSUHASHI", "MIYAKO"]);
});

test("auto-fit inserts a balanced hyphen before shrinking too far below the original size", () => {
  const style = { ...defaultStyle(12), textTransform: "uppercase" };
  const second = fitText(metrics(), "VẬY THÌ, ĐẠI DIỆN LỚP 2 SẼ LÀ YATSUHASHI.", 58, 200, style);
  assert.equal(second.size, 12);
  assert.equal(second.overflow, undefined);
  assert.deepEqual(second.lines,
    ["VẬY THÌ,", "ĐẠI DIỆN", "LỚP 2 SẼ", "LÀ", "YATSU-", "HASHI."]);
});

test("a Japanese name splits only at mora boundaries even when a narrower cut fits", () => {
  const advances = { Y: 10, A: 10, T: 10, S: 10, U: 10, H: 1, I: 1, "-": 5 };
  const proportional = {
    font: "",
    measureText(text) {
      const scale = Number(this.font.match(/(\d+)px/)[1]) / 12;
      return { width: [...text].reduce((sum, ch) => sum + (advances[ch] ?? 10), 0) * scale };
    },
  };
  const out = fitText(proportional, "YATSUHASHI", 49, 200, defaultStyle(12));
  assert.equal(out.size, 9);
  assert.deepEqual(out.lines, ["YATSU-", "HASHI"]);
  assert.ok(!out.lines.includes("YATS-"));
});

test("fixed-size wrapping moves an overwide word intact to a fresh line", () => {
  const word = "YATSUHASHI";
  const out = fitText(metrics(), `x ${word}`, 40, 200, { ...defaultStyle(12), autoFit: false });
  assert.deepEqual(out.lines, ["x", word]);
});

test("very narrow, short boxes report overflow instead of pretending to fit", () => {
  const out = fitText(metrics(), "Một câu dài", 8, 8, defaultStyle(24));
  assert.equal(out.overflow, true);
  assert.equal(out.size, 7);
});

test("a detected balloon uses its text mask rather than erasing the whole balloon", () => {
  const [r] = buildRegions([
    { cls: "bubble", x: 10, y: 10, w: 100, h: 80, score: 0.9 },
    { cls: "text_bubble", x: 40, y: 35, w: 28, h: 16, score: 0.8 },
  ]);
  assert.deepEqual(r.bubble, { x: 10, y: 10, w: 100, h: 80 });
  assert.equal(r.style.eraseMode, "text");
  assert.deepEqual(eraseShape(r), { kind: "rect", x: 35, y: 30, w: 38, h: 26, rot: 0 });
  assert.equal(eraseShape({ ...r, style: { ...r.style, keep: true } }), null);
});

test("the protected inpaint blend restores canvas state even if a draw fails", () => {
  const operations = [];
  const ctx = {
    save: () => operations.push("save"),
    beginPath: () => operations.push("path"),
    rect: () => operations.push("rect"),
    clip: () => operations.push("clip"),
    drawImage: () => { operations.push("draw"); throw new Error("synthetic failure"); },
    restore: () => operations.push("restore"),
  };
  assert.throws(() => blendInpaintRegion(ctx, {}, { x: 0, y: 0 },
    { kind: "rect", x: 2, y: 2, w: 20, h: 20 }, true), /synthetic failure/);
  assert.deepEqual(operations, ["save", "path", "rect", "clip", "draw", "restore"]);
});

test("changing only color keeps a detected balloon's effective font cap", () => {
  const region = { custom: false, style: defaultStyle(86) };
  enableCustomTextStyle(region, 24);
  region.style.color = "#884422";
  assert.equal(region.custom, true);
  assert.equal(region.style.size, 24);
});

test("enabling custom style does not override a fixed size or an existing custom cap", () => {
  const fixed = { custom: false, style: { ...defaultStyle(32), autoFit: false } };
  const alreadyCustom = { custom: true, style: defaultStyle(18) };
  enableCustomTextStyle(fixed, 24);
  enableCustomTextStyle(alreadyCustom, 24);
  assert.equal(fixed.style.size, 32);
  assert.equal(alreadyCustom.style.size, 18);
});

test("hyphenated compounds break after the hyphen instead of splitting the suffix", () => {
  const style = { ...defaultStyle(12), autoFit: false };
  for (const hyphen of ["-", "‐"]) {
    const text = `Bánh cream${hyphen}pie.`;
    assert.deepEqual(fitText(metrics(), text, 52, 64, style).lines, ["Bánh", `cream${hyphen}`, "pie."]);
    assert.deepEqual(fitText(metrics(), text, 150, 64, style).lines, [text]);
    assert.deepEqual(fitText(metrics(), text, 70, 64, style).lines, ["Bánh", `cream${hyphen}pie.`]);
  }
  assert.deepEqual(fitText(metrics(), "Bánh cream-pie.", 44, 64, defaultStyle(12)).lines,
    ["Bánh", "cream-", "pie."]);
});

test("narrow boxes may overflow a word but never split it between letters", () => {
  const style = { ...defaultStyle(12), autoFit: false };
  assert.deepEqual(fitText(metrics(), "abc-def", 22, 64, style).lines, ["abc-", "def"]);
  assert.deepEqual(fitText(metrics(), "a\u0301-b", 22, 64, style).lines, ["a\u0301-", "b"]);
  assert.deepEqual(fitText(metrics(), "a-\nb", 100, 64, style).lines, ["a-", "b"]);
  assert.deepEqual(fitText(metrics(), "-Này.", 100, 64, style).lines, ["-Này."]);
});
