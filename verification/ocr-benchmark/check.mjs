import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, "manifest.json"), "utf8"));
const tesseract = JSON.parse(readFileSync(join(here, "results-tesseract.json"), "utf8"));
const paddle = JSON.parse(readFileSync(join(here, "results-paddle.json"), "utf8"));
const pkg = JSON.parse(readFileSync(join(here, "..", "..", "package.json"), "utf8"));

function normalize(text) {
  return String(text || "").normalize("NFC").toLocaleLowerCase("vi")
    .replace(/[ \t\n\r\f\v]+/g, " ").replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, "");
}
function editDistance(a, b) {
  const left = [...a], right = [...b];
  const row = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const hold = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (left[i - 1] === right[j - 1] ? 0 : 1));
      previous = hold;
    }
  }
  return row[right.length];
}
function cer(actual, expected) {
  const truth = normalize(expected);
  return editDistance(normalize(actual), truth) / Math.max(1, [...truth].length);
}

assert.equal(manifest.cases.length, 12);
assert.deepEqual([...new Set(manifest.cases.map((entry) => entry.language))].sort(),
  ["en", "ja", "vi"]);
for (const language of ["en", "vi", "ja"]) {
  assert.deepEqual(
    manifest.cases.filter((entry) => entry.language === language).map((entry) => entry.difficulty).sort(),
    ["low-contrast", "orientation", "plain", "small"],
    `${language} keeps the documented difficulty matrix`,
  );
}
assert.ok(manifest.cases.some((entry) => entry.orientation === "vertical"));
assert.ok(manifest.cases.some((entry) => entry.orientation === "horizontal"));
assert.ok(manifest.cases.some((entry) => entry.difficulty === "low-contrast"));
for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) {
  assert.equal(Object.hasOwn(pkg[section] || {}, "paddleocr"), false,
    `PaddleOCR stays outside package.json ${section}`);
}
const manifestIds = new Set(manifest.cases.map((entry) => entry.id));
assert.equal(manifestIds.size, manifest.cases.length, "fixture IDs are unique");
for (const [label, report, engine] of [
  ["Tesseract.js", tesseract, "tesseract.js"], ["PaddleOCR", paddle, "PaddleOCR"],
]) {
  assert.equal(report.engine, engine);
  assert.equal(report.fixtureSet, manifest.version);
  assert.equal(report.cases.length, manifest.cases.length, `${label} covers every fixture`);
  assert.equal(new Set(report.cases.map((entry) => entry.id)).size,
    report.cases.length, `${label} report IDs are unique`);
  for (const item of manifest.cases) {
    const row = report.cases.find((entry) => entry.id === item.id);
    assert.ok(row, `${label} result for ${item.id}`);
    assert.equal(row.text, item.text);
    assert.ok(Number.isFinite(row.cer), `${label} ${item.id} CER is numeric`);
    assert.ok(Math.abs(row.cer - cer(row.predicted, item.text)) < 0.0002,
      `${label} ${item.id} CER is reproducible`);
    assert.ok(Number.isFinite(row.timeMs) && row.timeMs >= 0);
    assert.ok(Number.isFinite(row.rssMb) && row.rssMb > 0);
  }
  for (const language of ["en", "vi", "ja"]) {
    const summary = report.summaries[language];
    assert.ok(Number.isFinite(summary.meanCer));
    const languageRows = report.cases.filter((entry) => entry.language === language);
    assert.equal(languageRows.length, 4, `${label} ${language} has four cases`);
    const recomputed = languageRows.reduce((sum, entry) => sum + entry.cer, 0) / languageRows.length;
    assert.ok(Math.abs(summary.meanCer - recomputed) <= 0.00005,
      `${label} ${language} mean CER matches its case rows`);
    assert.ok(summary.coldInitMs >= 0 && summary.coldCacheBytes > 0 && summary.maxRssMb > 0);
  }
}
console.log(`PASS: ${manifest.cases.length} labelled hard crops, 2 engines, 3 languages, horizontal+rotated coverage, CER reproducible; app dependencies contain no PaddleOCR.`);
