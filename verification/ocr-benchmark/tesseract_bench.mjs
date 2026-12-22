#!/usr/bin/env node
// Dev-only OCR benchmark runner. Tesseract.js is already an app dependency.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import Tesseract from "tesseract.js";

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, "manifest.json"), "utf8"));
const langCodes = { en: "eng", vi: "vie", ja: "jpn" };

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
  return { value: editDistance(normalize(actual), truth) / Math.max(1, [...truth].length) };
}
function dirBytes(path) {
  try { return readdirSync(path, { withFileTypes: true }).reduce((sum, entry) =>
    sum + (entry.isDirectory() ? dirBytes(join(path, entry.name)) : statSync(join(path, entry.name)).size), 0); }
  catch { return 0; }
}
function rssMb() { return Math.round(process.memoryUsage().rss / 1024 / 1024 * 10) / 10; }

const cacheParent = process.env.OCR_TESS_CACHE || tmpdir();
mkdirSync(cacheParent, { recursive: true });
const cacheRoot = mkdtempSync(join(cacheParent, "manga-ocr-tess-"));
try {
  const results = [];
  const summaries = {};
  for (const language of Object.keys(langCodes)) {
    const cachePath = join(cacheRoot, language);
    mkdirSync(cachePath, { recursive: true });
    const coldStart = performance.now();
    const worker = await Tesseract.createWorker(langCodes[language], 1, { cachePath });
    try {
      await worker.setParameters({ tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" });
      const coldInitMs = Math.round(performance.now() - coldStart);
      const coldCacheBytes = dirBytes(cachePath);
      let maxRss = rssMb();
      for (const item of manifest.cases.filter((entry) => entry.language === language)) {
        const start = performance.now();
        const { data } = await worker.recognize(resolve(here, "fixtures", item.file), {}, { text: true });
        const timeMs = Math.round(performance.now() - start);
        const predicted = data.text || "";
        maxRss = Math.max(maxRss, rssMb());
        results.push({
          id: item.id, language: item.language, orientation: item.orientation,
          difficulty: item.difficulty, text: item.text, predicted: predicted.trim(),
          cer: Number(cer(predicted, item.text).value.toFixed(4)), timeMs, rssMb: maxRss,
        });
      }
      summaries[language] = {
        coldInitMs, coldCacheBytes, maxRssMb: maxRss,
        meanCer: Number((results.filter((row) => row.language === language)
          .reduce((sum, row) => sum + row.cer, 0) /
          results.filter((row) => row.language === language).length).toFixed(4)),
      };
    } finally {
      await worker.terminate();
    }
  }
  const report = {
    engine: "tesseract.js",
    version: "7.0.0",
    node: process.version,
    platform: process.platform,
    fixtureSet: manifest.version,
    settings: { psm: "6", preprocessing: "none (raw synthetic crop)" },
    summaries,
    cases: results,
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  // Only this invocation's fresh child can be removed, never the supplied parent.
  rmSync(cacheRoot, { recursive: true, force: true });
}
