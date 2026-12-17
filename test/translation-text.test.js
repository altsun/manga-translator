import assert from "node:assert/strict";
import test from "node:test";
import {
  numberTokens,
  preserveTrailingNumber,
  trailingNumber,
} from "../src/translation-text.js";

test("a trailing table page number is restored deterministically", () => {
  const source = "Chapter 7 [Miyakanojou-san Has a Poor Sense of Personal Space] 69";
  assert.equal(
    preserveTrailingNumber(source, "Chương 7 [Miyakanojou-san không biết giữ khoảng cách]"),
    "Chương 7 [Miyakanojou-san không biết giữ khoảng cách] 69",
  );
  assert.equal(
    preserveTrailingNumber(source, "Chương 7 [Miyakanojou-san không biết giữ khoảng cách] 69"),
    "Chương 7 [Miyakanojou-san không biết giữ khoảng cách] 69",
  );
});

test("numeric preservation is token-exact and leaves non-tabular text unchanged", () => {
  assert.equal(preserveTrailingNumber("Chapter 7 Title 169", "Chương 7 [69]"), "Chương 7 [69] 169");
  assert.equal(preserveTrailingNumber("Dialogue without digits", "  Lời thoại  "), "Lời thoại");
  assert.equal(preserveTrailingNumber("Page 7", "   "), "");
  assert.equal(preserveTrailingNumber("Page 7", "Trang 7."), "Trang 7.");
  assert.equal(trailingNumber("Chapter 7.5"), "5");
  assert.equal(trailingNumber("no number"), null);
  assert.deepEqual(numberTokens("Chương 7 [69]"), ["7", "69"]);
  assert.deepEqual(numberTokens("không số"), []);
});
