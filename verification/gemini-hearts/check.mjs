import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { geminiHeartBandEnd, reconcileGeminiHearts } from "../../src/gemini-hearts.js";
import { mergeGeminiResults, normalizeGeminiKeyedMap } from "../../src/gemini-batch.js";
import { fitText, regionBounds } from "../../src/regions.js";

const box = { x: 20, y: 30, w: 60, h: 60 };
let geometry = 0;
for (const balloonStop of [92, 94, 104, 130, 160, 240]) {
  const bubble = { x: 10, y: 15, w: 85, h: balloonStop - 15 };
  for (const height of [94, 95, 106, 124, 220]) {
    for (const left of [0, 15, 16, 17, 50, 83, 84, 85]) {
      for (const top of [76, 85, 90, 93, 94, 95, 96, 110, 118, 200]) {
        const neighbor = { x: left, y: top, w: 7, h: 9 };
        const admitted = [];
        // Enumerate owned rows, comparing membership one pixel at a time.
        for (let row = 94; row < height && row < 118 && row < balloonStop - 2; row++) {
          let overlaps = false;
          for (let col = 16; col < 84; col++) {
            if (col >= left && col < left + 7 && row >= top && row < top + 9) {
              overlaps = true;
              break;
            }
          }
          if (overlaps) {
            admitted.splice(Math.max(0, admitted.length - 2));
            break;
          }
          admitted.push(row);
        }
        assert.equal(geminiHeartBandEnd(box, bubble, 94, 16, 84, height, [neighbor]),
          94 + admitted.length, "decoration band exceeded its permitted rows");
        geometry++;
      }
    }
  }
}
assert.equal(geminiHeartBandEnd(box, { x: 33, y: 20, w: 30, h: 180 }, 94, 16, 84, 220, []), 94);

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
  const build = new Function("getPageImage", "regionBounds", "geminiHeartBandEnd", "document",
    source + "\nreturn buildGeminiCropImages;")(
    async () => ({ img: { naturalWidth: 200, naturalHeight: 220 } }),
    regionBounds, geminiHeartBandEnd, { createElement: () => canvas },
  );
  await build(page, [page.regions[0]], ["K1"]);
  return reads;
}
const own = { ...box, shape: "rect", cls: "text_bubble", bubble: { x: 10, y: 10, w: 90, h: 145 } };
const other = { x: 26, y: 105, w: 40, h: 10, shape: "rect" };
const caller = main.slice(start, end);
assert.deepEqual(await observeCrops(caller, { regions: [own, other] }),
  [[16, 26, 68, 68], [16, 94, 68, 9]], "crop must stop before neighboring text");
assert.deepEqual(await observeCrops(caller, { regions: [{ ...own, bubble: null }] }),
  [[16, 26, 68, 68]], "an unowned crop has no decoration strip");
const ignoringNeighbors = caller.replace("page.regions.filter(other => other !== r).map(regionBounds)", "[]");
assert.notEqual(ignoringNeighbors, caller);
assert.notDeepEqual(await observeCrops(ignoringNeighbors, { regions: [own, other] }),
  [[16, 26, 68, 68], [16, 94, 68, 9]], "neighbor-ignoring mutant survived");
assert.notEqual(reconcileGeminiHearts("Cute.", "Hay! ♡"), "Hay! ♡");
assert.notEqual(reconcileGeminiHearts("Cute.\n♡", "Hay! ♡"), "Hay! ♡");
console.log("PASS: " + geometry + " crop states, " + translations + " text states, caller and renderer, three counterexamples.");
