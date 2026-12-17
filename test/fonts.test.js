import assert from "node:assert/strict";
import test from "node:test";
import { FONT_FAMILIES, fontFamilyName } from "../src/regions.js";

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
