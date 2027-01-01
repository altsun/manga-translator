globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reconcileGeminiHearts, sameGeminiHeartMarks } from "../../src/gemini-hearts.js";
import { mergeGeminiResults, normalizeGeminiKeyedMap } from "../../src/gemini-batch.js";
import { fitText, regionBounds } from "../../src/regions.js";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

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

// Enumerate separators from the source grammar, with fixed known-answer output.
let separatorCases = 0;
for (const lineBreak of ["\n", "\r\n"]) {
  for (const gap of ["", lineBreak, lineBreak + " \t" + lineBreak]) {
    for (const [first, last] of [["♡", "♥"], ["❤️", "♡"], ["♥", "♥"]]) {
      const source = "Cute." + lineBreak + first + lineBreak + gap + last;
      const expected = "Hay!\n" + first + "\n" + last;
      assert.equal(reconcileGeminiHearts(source, "Hay!"), expected);
      assert.equal(reconcileGeminiHearts(source, expected), expected);
      separatorCases++;
    }
  }
}
assert.equal(reconcileGeminiHearts("Cute♡.\n\n♥", "Vẫn giữ ♡ và ♥"), "Vẫn giữ ♡ và ♥");
const tmStart = main.indexOf("function settlePendingTm(");
const tmEnd = main.indexOf("\nconst flushTm =", tmStart);
assert.ok(tmStart >= 0 && tmEnd > tmStart);
const makeSettle = (program, src, dst, active, owner) => {
  const writes = [];
  let cancels = 0;
  const execute = new Function("state", "tmPending", "flushTm", "tmRemember",
    "sameGeminiHeartMarks", program + "\nreturn (m) => [settlePendingTm(m), tmPending];")(
      active, { model: owner, src, dst }, { cancel() { cancels++; } },
      (...entry) => writes.push(entry), sameGeminiHeartMarks);
  const [saved, pending] = execute(active);
  return { saved, pending, writes, cancels };
};
const tmProgram = main.slice(tmStart, tmEnd);
const marks = ["", "♡", "♥", "♡♥", "❤️"];
const current = {}, obsolete = {};
let tmCases = 0;
for (let i = 0; i < marks.length; i++) {
  for (let j = 0; j < marks.length; j++) {
    for (const owner of [current, obsolete]) {
      const src = "Cute! " + marks[i], dst = "Hay! " + marks[j];
      const actual = makeSettle(tmProgram, src, dst, current, owner);
      // Independent oracle: each fixture index defines a unique decoration.
      const allowed = owner === current && i === j;
      assert.deepEqual(actual.writes, allowed ? [[src, dst]] : []);
      assert.equal(actual.saved, allowed);
      assert.equal(actual.cancels, owner === current ? 1 : 0);
      assert.equal(actual.pending === null, owner === current);
      tmCases++;
    }
  }
}
const tmGuard = "  if (!sameGeminiHeartMarks(src, dst)) return false;\n";
function removeTmGuard(program) {
  // Windows checkouts can have CRLF; normalize only the mutation input.
  const parts = program.replaceAll("\r\n", "\n").split(tmGuard);
  assert.equal(parts.length, 2, "expected exactly one delayed TM guard");
  return parts.join("");
}
const tmProgramLf = tmProgram.replaceAll("\r\n", "\n");
for (const eol of ["\n", "\r\n"]) {
  const program = tmProgramLf.replaceAll("\n", eol);
  const guard = tmGuard.replaceAll("\n", eol);
  assert.deepEqual(makeSettle(program, "Cute!", "Hay! ♡", current, current).writes, []);
  assert.deepEqual(makeSettle(program, "Cute!", "Hay!", current, current).writes, [["Cute!", "Hay!"]]);
  const naiveWriter = removeTmGuard(program);
  assert.deepEqual(makeSettle(naiveWriter, "Cute!", "Hay! ♡", current, current).writes,
    [["Cute!", "Hay! ♡"]], "removing the guard reproduces the rejected cross-key write");
  assert.throws(() => removeTmGuard(program.replace(guard, "")), /expected exactly one delayed TM guard/);
  assert.throws(() => removeTmGuard(program.replace(guard, guard + guard)), /expected exactly one delayed TM guard/);
}
console.log("PASS: " + separatorCases + " separator states; " + tmCases +
  " delayed TM states, LF/CRLF guard-removal counterexamples, and missing/duplicate guard rejection.");
