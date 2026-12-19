import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reconcileGeminiHearts } from "../../src/gemini-hearts.js";
import { mergeGeminiResults, normalizeGeminiKeyedMap } from "../../src/gemini-batch.js";
import { fitText, regionBounds } from "../../src/regions.js";

const box = { x: 20, y: 30, w: 60, h: 60 };
const sources = [
  ["Cute.", ""], ["Cute.\n♡", "\n♡"], ["Cute.\r\n♥", "\n♥"],
  ["Cute.\n❤️\n♡", "\n❤️\n♡"], ["Cute.\n♡\n♡", "\n♡\n♡"],
];
let translations = 0;
for (const [source, decorate] of sources) {
  for (const output of ["Hay!", "Hay! ♡", "Hay!\n♥", "Hay! ❤\n♡", "Hay!♡♥❤️"]) {
    const actual = reconcileGeminiHearts(source, output);
    assert.equal(actual, "Hay!" + decorate, "only the crop's source decoration may appear");
    assert.equal(reconcileGeminiHearts(source, actual), actual, "reapplying must not duplicate");
    translations++;
  }
}
const targets = [{ id: "a" }, { id: "b" }];
const result = mergeGeminiResults(targets, normalizeGeminiKeyedMap({
  K2: { src: "Other.", vi: "Khác." },
  K1: { src: "Cute.\n♡", vi: "Hay!" },
  K3: { src: "Foreign.\n♥", vi: "Sai." },
}, ["K1", "K2"]));
assert.deepEqual(result.updates.map(u => u.text), ["Hay!\n♡", "Khác."]);
const ctx = { measureText: str => ({ width: str.length * 7 }) };
assert.deepEqual(fitText(ctx, result.updates[0].text, 120, 100,
  { size: 14, lineHeight: 1.2, autoFit: false }).lines, ["Hay!", "♡"]);

// Observe pixel reads from the real crop caller without booting the app.
const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
const start = main.indexOf("async function buildGeminiCropImages(");
const end = main.indexOf("\nasync function buildGeminiPageContextImage", start);
assert.ok(start >= 0 && end > start);
async function observeCrops(source, page) {
  const reads = [];
  const canvas = {
    getContext: () => ({
      fillRect() {}, fillText() {}, strokeRect() {},
      drawImage(_img, x, y, w, h) { reads.push([x, y, w, h]); },
    }),
    toDataURL: () => "data:image/png;base64,TEST",
  };
  const build = new Function("getPageImage", "regionBounds", "document",
    source + "\nreturn buildGeminiCropImages;")(
    async () => ({ img: { naturalWidth: 200, naturalHeight: 220 } }),
    regionBounds, { createElement: () => canvas },
  );
  await build(page, [page.regions[0]], ["K1"]);
  return reads;
}
const own = { ...box, shape: "rect", cls: "text_bubble", bubble: { x: 10, y: 10, w: 90, h: 145 } };
const other = { x: 26, y: 105, w: 40, h: 10, shape: "rect" };
const caller = main.slice(start, end);
let geometry = 0;
for (const x of [0, 2, 20, 139, 140]) {
  for (const y of [0, 1, 30, 157, 160]) {
    for (const withBalloon of [false, true]) {
      const region = { ...own, x, y, bubble: withBalloon ? { x: 0, y: 0, w: 200, h: 220 } : null };
      const cols = Array.from({ length: 200 }, (_, i) => i).filter(i => i >= x - 4 && i < x + box.w + 4);
      const rows = Array.from({ length: 220 }, (_, i) => i).filter(i => i >= y - 4 && i < y + box.h + 4);
      const expected = [[cols[0], rows[0], cols.length, rows.length]];
      assert.deepEqual(await observeCrops(caller, { regions: [region, other] }), expected,
        "a heart outside the normal dialogue crop must not be copied into the translation");
      geometry++;
    }
  }
}
const extendedCrop = caller.replace("ctx.drawImage(img, cropX, cropY, cropW, cropH, bodyX, bodyY, bodyW, bodyH);",
  "ctx.drawImage(img, cropX, cropY, cropW, cropH, bodyX, bodyY, bodyW, bodyH); ctx.drawImage(img, cropX, cropY + cropH, cropW, 16, bodyX, bodyY + bodyH, bodyW, 16);");
assert.notEqual(extendedCrop, caller);
assert.notDeepEqual(await observeCrops(extendedCrop, { regions: [own, other] }),
  [[16, 26, 68, 68]], "outside-decoration duplication mutant survived");
assert.notEqual(reconcileGeminiHearts("Cute.", "Hay! ♡"), "Hay! ♡");
assert.notEqual(reconcileGeminiHearts("Cute.\n♡", "Hay! ♡"), "Hay! ♡");
console.log("PASS: " + geometry + " crop states, " + translations + " text states, caller and renderer, three counterexamples.");
