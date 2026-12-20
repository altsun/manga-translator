import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("./line-mask.mjs", import.meta.url), "utf8");
const originalChecker = await readFile(new URL("./check-line-mask.mjs", import.meta.url), "utf8");
function replaceOnce(text, needle, value, name) {
  assert.equal(text.split(needle).length, 2, `mutant anchor drift: ${name}`);
  return text.replace(needle, value);
}
const checkerWithCorpus = replaceOnce(originalChecker, '"./corpus.mjs"',
  JSON.stringify(new URL("./corpus.mjs", import.meta.url).href), "corpus import");
const checker = replaceOnce(checkerWithCorpus, '"./line-receipt.mjs"',
  JSON.stringify(new URL("./line-receipt.mjs", import.meta.url).href), "receipt import");
const data = text => "data:text/javascript," + encodeURIComponent(text);
const mutants = [
  ["ignore-manual-keep", "if (keep.some(k => contains(k, px, py)))", "if (false)", /manual-keep-conflict/],
  ["shift-selected-pixels-one-column", "mask[py * width + px] = 1;", "mask[py * width + px + 1] = 1;",
    /exact source-glyph membership/],
  ["ignore-box-boundary", "if (left < 2 || top < 2 || right >= w - 2 || bottom >= h - 2)",
    "if (false)", /near-box-boundary/],
];
for (const [name, from, to, expected] of mutants) {
  const injected = replaceOnce(checker, '"./line-mask.mjs"',
    JSON.stringify(data(replaceOnce(source, from, to, name))), "selector import");
  await assert.rejects(import(data(injected)), error => error?.code === "ERR_ASSERTION" && expected.test(error.message),
    `independent test did not reject ${name}`);
}
console.log(`Rejected ${mutants.length}/${mutants.length} deliberately wrong selectors`);
