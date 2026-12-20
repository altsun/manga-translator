import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const selectorSource = await readFile(new URL("./segmentation-mask.mjs", import.meta.url), "utf8");
function replaceOnce(text, needle, value, name) {
  assert.equal(text.split(needle).length, 2, `mutant anchor drift: ${name}`);
  return text.replace(needle, value);
}
const linkedSource = replaceOnce(
  selectorSource,
  '"../../src/cleanup-policy.js"',
  JSON.stringify(new URL("../../src/cleanup-policy.js", import.meta.url).href),
  "cleanup policy import",
);
const originalChecker = await readFile(new URL("./check-segmentation-mask.mjs", import.meta.url), "utf8");
let checker = replaceOnce(
  originalChecker,
  '"./corpus.mjs"',
  JSON.stringify(new URL("./corpus.mjs", import.meta.url).href),
  "corpus import",
);
checker = replaceOnce(
  checker,
  '"./segmentation-mask.mjs"',
  '"__SEGMENTATION_MASK_MODULE__"',
  "selector import",
);
const data = (text) => "data:text/javascript;base64," + Buffer.from(text).toString("base64");
const mutants = [
  ["ignore-manual-keep", "if (keep.some((item) => contains(item, px, py))) {", "if (false) {",
    /manual-keep-conflict/],
  ["shift-selected-pixels-one-column", "mask[py * width + px] = 1;", "mask[py * width + px + 1] = 1;",
    /exactly its source glyphs/],
  ["drop-crop-column-offset", "const px = crop.x + (p % crop.w);", "const px = p % crop.w;",
    /exactly its source glyphs/],
];
for (const [name, from, to, expected] of mutants) {
  const mutated = replaceOnce(linkedSource, from, to, name);
  const injected = checker.replace('"__SEGMENTATION_MASK_MODULE__"', JSON.stringify(data(mutated)));
  await assert.rejects(import(data(injected)),
    (error) => error?.code === "ERR_ASSERTION" && expected.test(error.message),
    `independent test did not reject ${name}`);
}
console.log(`Rejected ${mutants.length}/${mutants.length} deliberately wrong segmentation masks`);
