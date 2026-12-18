import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_FONT,
  FONT_FAMILIES,
  fontFamilyForDirection,
  fontFamilyName,
  isForeignToVietnamese,
  selectableFontFamilies,
} from "../src/regions.js";

const NEW_VIETNAMESE_HANDWRITING_FONTS = [
  "Pangolin",
  "Itim",
  "Playpen Sans",
  "Shantell Sans",
  "Fuzzy Bubbles",
];

test("Vietnamese handwriting fonts are selectable with a safe fallback stack", () => {
  for (const family of NEW_VIETNAMESE_HANDWRITING_FONTS) {
    const matches = FONT_FAMILIES.filter((font) => fontFamilyName(font.value) === family);
    assert.equal(matches.length, 1, `${family} must appear exactly once`);
    assert.match(matches[0].label, new RegExp(`^${family} \\(`));
    assert.match(matches[0].value, new RegExp(`^'${family}', 'Be Vietnam Pro', sans-serif$`));
    assert.equal(matches[0].vietnamese, true);
  }
});

test("built-in font options have unique labels and generic fallbacks", () => {
  assert.equal(new Set(FONT_FAMILIES.map((font) => font.label)).size, FONT_FAMILIES.length);
  assert.equal(new Set(FONT_FAMILIES.map((font) => font.value)).size, FONT_FAMILIES.length);
  for (const font of FONT_FAMILIES) {
    assert.ok(font.label.trim());
    assert.match(font.value, /sans-serif$/);
  }
});

test("foreign-to-Vietnamese translation hides fonts without Vietnamese support", () => {
  const expected = FONT_FAMILIES.filter((font) => font.vietnamese === true);
  for (const direction of ["en-vi", "ja-vi", "ko-vi", "zh-vi", "EN-VI"]) {
    assert.equal(isForeignToVietnamese(direction), true);
    assert.deepEqual(selectableFontFamilies(direction), expected);
    assert.ok(selectableFontFamilies(direction).every((font) => font.vietnamese === true));
    const families = selectableFontFamilies(direction).map((font) => fontFamilyName(font.value));
    assert.ok(!families.includes("Comic Neue"));
    assert.ok(!families.includes("system-ui"));
  }
});

test("non-Vietnamese targets and malformed directions keep every built-in font", () => {
  for (const direction of ["vi-en", "vi-vi", "en-en", "auto", "", null, undefined, "en-vi-extra"]) {
    assert.equal(isForeignToVietnamese(direction), false);
    assert.equal(selectableFontFamilies(direction), FONT_FAMILIES);
  }
});

test("unsupported built-ins fall back while compatible and custom fonts stay", () => {
  const unsupported = FONT_FAMILIES.filter((font) => font.vietnamese !== true);
  assert.equal(unsupported.length, 2);
  for (const font of unsupported) {
    assert.equal(fontFamilyForDirection(font.value, "en-vi"), DEFAULT_FONT);
    assert.equal(fontFamilyForDirection(font.value, "vi-en"), font.value);
  }
  const supported = FONT_FAMILIES.find((font) => fontFamilyName(font.value) === "Pangolin");
  assert.equal(fontFamilyForDirection(supported.value, "en-vi"), supported.value);
  const custom = "'Custom Local', 'Be Vietnam Pro', sans-serif";
  assert.equal(fontFamilyForDirection(custom, "en-vi"), custom);
});
