import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createBrowserDependency } from "../../src/browser-deps.js";

const source = file => readFileSync(new URL(file, import.meta.url), "utf8");

async function verify(factory) {
  let histories = 0;
  // Cartesian trace model: at most three epochs; each epoch delivers a batch
  // of simultaneous requests or stays idle. Simulating in order stops counting
  // transport once a value is successfully installed.
  const epochs = [
    { size: 0, outcome: "idle" },
    ...[1, 2, 3].flatMap(size => ["network", "missing", "good"].map(outcome => ({ size, outcome }))),
  ];
  for (const installedInitially of [false, true]) for (const a of epochs) for (const b of epochs) for (const c of epochs) {
    const value = {};
    let installed = installedInitially ? value : undefined;
    let transportCalls = 0;
    let finish;
    let fail;
    const use = factory(() => installed, () => {
      transportCalls++;
      return new Promise((resolve, reject) => { finish = resolve; fail = reject; });
    });
    let expectedCalls = 0;
    let ready = installedInitially;
    await Promise.resolve();
    assert.equal(transportCalls, expectedCalls, "idle must not fetch");
    for (const { size, outcome } of [a, b, c]) {
      const waits = Array.from({ length: size }, () => use());
      const results = Promise.allSettled(waits);
      await Promise.resolve();
      const shouldTry = size > 0 && !ready;
      expectedCalls += Number(shouldTry);
      assert.equal(transportCalls, expectedCalls, "each cold batch has exactly one attempt");
      if (shouldTry) {
        if (outcome === "network") fail(new Error("network"));
        else {
          if (outcome === "good") installed = value;
          finish();
        }
        ready = outcome === "good";
      }
      const settled = await results;
      assert.deepEqual(settled.map(result => result.status),
        Array(size).fill(ready ? "fulfilled" : "rejected"));
      if (ready) settled.forEach(result => assert.equal(result.value, value));
    }
    histories++;
  }
  return histories;
}

assert.equal(await verify(createBrowserDependency), 2000);
const localeUrl = new URL("../../src/ui-locale.js", import.meta.url).href;
const original = source("../../src/browser-deps.js").split("function browserDependency(key)")[0].replace("./ui-locale.js", localeUrl);
for (const [before, after] of [
  ["  let pending;", "  append(); let pending;"],
  ["if (!pending) {", "if (true) {"],
  ["pending = undefined;", "void pending;"],
  ["if (!value) throw new Error", "if (false) throw new Error"],
]) {
  assert.ok(original.includes(before));
  const altered = original.replace(before, after);
  const mutant = await import("data:text/javascript," + encodeURIComponent(altered));
  await assert.rejects(() => verify(mutant.createBrowserDependency),
    { name: "AssertionError" }, "a distinct state defect should not pass the oracle");
}

const html = source("../../index.html");
assert.equal((html.match(/<script\b[^>]+src=/g) ?? []).length, 2,
  "only Lucide and main should be startup scripts");
assert.match(html, /<script[^>]+lucide@1\.54\.0/);
assert.doesNotMatch(html, /onnxruntime-web|tesseract\.js|jszip|\/vendor\//i);
assert.match(source("../../src/ocr.js"), /async function getWorker\([^)]*\)[\s\S]*?await loadTesseract\(\)/);
assert.match(source("../../src/detector.js"), /async function ensureDetector\([\s\S]*?await loadOrt\(\)/);
assert.match(source("../../src/inpaint.js"), /async function ensureInpaintModel\([\s\S]*?await loadOrt\(\)/);
assert.match(source("../../src/inpaint.js"), /async function inpaintRaster\([^]*?await ensureInpaintModel[^]*?const ort = getOrt\(\)/);
for (const file of ["main", "project", "workspace"]) {
  assert.match(source("../../src/" + file + ".js"), /await loadJSZip\(\)/);
}
assert.deepEqual(source("../../.npmrc").trim().split(/\r?\n/),
  ["ignore-scripts=true", "engine-strict=true"]);
const lock = JSON.parse(source("../../package-lock.json"));
const pkg = JSON.parse(source("../../package.json"));
const versions = { jszip: "3.10.2", "tesseract.js": "7.0.0" };
assert.deepEqual(pkg.dependencies, versions);
assert.deepEqual(lock.packages[""].dependencies, versions);
assert.equal(lock.packages[""].version, pkg.version);
for (const [name, version] of Object.entries(versions)) {
  const record = lock.packages["node_modules/" + name];
  assert.equal(record.version, version);
  assert.match(record.integrity, /^sha512-/);
}
console.log("2,000 bounded lazy-loading histories, four mutant rejections, startup/action wiring and locked direct pins passed.");
