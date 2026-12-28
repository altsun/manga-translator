import assert from "node:assert/strict";
import test from "node:test";
import {
  autoUppercaseEnabled,
  effectiveTextTransform,
  isAllUppercase,
} from "../src/text-case.js";
import { applyTransform, defaultStyle, regionTextTransform } from "../src/regions.js";
import { computeLayout } from "../src/render.js";

test("all-caps detection ignores punctuation, digits and uncased scripts", () => {
  for (const source of [
    "I AM YATSUHASHI MIYAKO!",
    "THEN THE REP. FOR CLASS 2 WILL BE...",
    "ĐÂY LÀ TIẾNG VIỆT VIẾT HOA.",
    "第2話 — OK!",
  ]) assert.equal(isAllUppercase(source), true, source);
  for (const source of [
    "",
    " \n\t",
    "1234 — !!!",
    "Hello world",
    "I am Yatsuhashi",
    "Đây là tiếng Việt",
    "日本語だけ",
    "HELLO thế giới",
    "Straße",
  ]) assert.equal(isAllUppercase(source), false, source);
});

test("Greek and Cyrillic source obey the automatic uppercase policy", () => {
  const style = defaultStyle(24);
  const cases = [
    ["ΔΟΚΙΜΗ 42!", true], ["Δοκιμή!", false], ["δοκιμή", false],
    ["ПРИМЕР 42!", true], ["Пример!", false], ["пример", false],
    ["42 — ?!", false], ["ΔΟΚΙΜΗ 日本語!", true], ["ПРИМЕР 日本語!", true],
  ];
  for (const [source, expected] of cases) {
    assert.equal(isAllUppercase(source), expected, source);
    assert.equal(effectiveTextTransform(style, source), expected ? "uppercase" : "none", source);
  }
  const manual = { ...style, autoUppercase: false, textTransform: "lowercase" };
  assert.equal(effectiveTextTransform(manual, "ΔΟΚΙΜΗ"), "lowercase");
  assert.equal(effectiveTextTransform(manual, "ПРИМЕР"), "lowercase");
});

test("automatic uppercase defaults on for all-caps source and off otherwise", () => {
  const style = defaultStyle(24);
  assert.equal(autoUppercaseEnabled(style), true);
  assert.equal(effectiveTextTransform(style, "I AM READY."), "uppercase");
  assert.equal(effectiveTextTransform(style, "I am ready."), "none");
  assert.equal(effectiveTextTransform(style, "日本語"), "none");
  assert.equal(applyTransform("Mình đã sẵn sàng.", effectiveTextTransform(style, "I AM READY.")),
    "MÌNH ĐÃ SẴN SÀNG.");
});

test("manual transform overrides the automatic source default", () => {
  const forcedOff = { ...defaultStyle(24), autoUppercase: false, textTransform: "none" };
  assert.equal(effectiveTextTransform(forcedOff, "ALL CAPS SOURCE"), "none");
  const forcedOn = { ...defaultStyle(24), autoUppercase: false, textTransform: "uppercase" };
  assert.equal(effectiveTextTransform(forcedOn, "mixed Source"), "uppercase");
  const legacyManual = { textTransform: "lowercase" };
  assert.equal(autoUppercaseEnabled(legacyManual), false);
  assert.equal(effectiveTextTransform(legacyManual, "ALL CAPS SOURCE"), "lowercase");
  assert.equal(autoUppercaseEnabled({ textTransform: "none" }), true);
});

test("layout and rendering apply uppercase to the complete translated string", () => {
  const ctx = {
    font: "",
    measureText(text) { return { width: [...text].length * 6 }; },
  };
  const previous = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  try {
    const region = {
      x: 0, y: 0, w: 400, h: 80,
      source: "I AM READY.",
      text: "Mình đã sẵn sàng.",
      style: { ...defaultStyle(24), prefix: "… ", suffix: " !", autoFit: false },
    };
    assert.equal(regionTextTransform(region), "uppercase");
    assert.deepEqual(computeLayout(region, 24).lines,
      ["… MÌNH ĐÃ SẴN SÀNG. !"]);
    region.source = "I am ready.";
    assert.equal(regionTextTransform(region), "none");
    assert.deepEqual(computeLayout(region, 24).lines,
      ["… Mình đã sẵn sàng. !"]);
  } finally { globalThis.document = previous; }
});
