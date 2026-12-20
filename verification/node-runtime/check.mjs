import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const readJson = (path) => JSON.parse(read(path));
const specRange = ">=24 <25";
const isStable24 = (version) =>
  typeof version === "string" && /^24\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(version) &&
  !version.endsWith("\n") && !version.endsWith("\r");

function check({ manifest, lock, pin, npmrc, ci, appVersion, actual }) {
  assert.equal(manifest.engines?.node, specRange, "manifest runtime range");
  assert.equal(lock.packages?.[""]?.engines?.node, specRange, "lock root engine range");
  assert.equal(lock.lockfileVersion, 3, "lockfile format");
  assert.equal(lock.version, manifest.version, "lock version");
  assert.equal(lock.packages?.[""]?.version, manifest.version, "lock root version");
  assert.equal(appVersion, 'export const APP_VERSION = "' + manifest.version + '";\n', "app version");
  assert.ok(pin.endsWith("\n") && isStable24(pin.slice(0, -1)), "strict stable toolchain pin");
  assert.ok(npmrc.split("\n").includes("engine-strict=true"), "strict npm engine check");
  assert.ok(npmrc.split("\n").includes("ignore-scripts=true"), "dependency scripts remain disabled");
  assert.deepEqual(ci.split("\n").filter((line) => /^\s+node-version(?:-file)?:/.test(line)),
    ["          node-version-file: '.node-version'"], "CI must follow the single toolchain pin");
  assert.ok(isStable24(actual), "runtime must be stable Node.js 24.x");
}

// Independent expected results: for canonical stable tuples ordered lexicographically,
// 24.0.0 <= tuple < 25.0.0 iff the major coordinate is 24, irrespective of minor/patch.
// Generate tuples separately from the recognizer; malformed/unsupported cases have
// hand-labeled outcomes and reach fail-closed branches.
let states = 0;
for (let major = 0; major <= 32; major++) {
  for (const minor of [0, 1, 24, 999]) {
    for (const patch of [0, 1, 24, 999]) {
      const tuple = [major, minor, patch];
      assert.equal(isStable24(tuple.join(".")), major === 24, tuple.join("."));
      states++;
    }
  }
}
const controls = [
  ["24.0.0", true], ["24.999.999", true], ["23.999.999", false],
  ["25.0.0", false], ["26.0.0", false], ["24.0.0-rc.1", false],
  ["24.0.0+meta", false], ["24.00.0", false], ["24.0.00", false],
  ["24.0", false], ["v24.0.0", false], ["24.0.0\n", false], ["24.0.0\r", false],
  ["", false], [undefined, false],
];
for (const [value, expected] of controls) assert.equal(isStable24(value), expected, String(value));

const evidence = {
  manifest: readJson("package.json"),
  lock: readJson("package-lock.json"),
  pin: read(".node-version"),
  npmrc: read(".npmrc"),
  ci: read(".github/workflows/ci.yml"),
  appVersion: read("src/version.js"),
  actual: process.versions.node,
};
check({ ...evidence, actual: "24.0.0" });
check(evidence);
const mutations = [
  [(x) => { x.manifest.engines.node = ">=20"; }, /manifest runtime range/],
  [(x) => { x.manifest.engines.node = ">=24"; }, /manifest runtime range/],
  [(x) => { delete x.lock.packages[""].engines; }, /lock root engine range/],
  [(x) => { x.lock.packages[""].version = "0.0.0"; }, /lock root version/],
  [(x) => { x.appVersion = 'export const APP_VERSION = "0.0.0";\n'; }, /app version/],
  [(x) => { x.pin = "26.0.0\n"; }, /stable toolchain pin/],
  [(x) => { x.pin = "24.0.0-rc.1\n"; }, /stable toolchain pin/],
  [(x) => { x.npmrc = x.npmrc.replace("engine-strict=true", "engine-strict=false"); }, /strict npm engine/],
  [(x) => { x.npmrc = x.npmrc.replace("ignore-scripts=true", "ignore-scripts=false"); }, /dependency scripts/],
  [(x) => { x.ci = x.ci.replace("node-version-file: '.node-version'", "node-version: '22'"); }, /single toolchain pin/],
  [(x) => { x.actual = "22.24.0"; }, /stable Node.js/],
  [(x) => { x.actual = "26.0.0"; }, /stable Node.js/],
];
for (const [mutate, expected] of mutations) {
  const candidate = structuredClone(evidence);
  mutate(candidate);
  assert.throws(() => check(candidate), expected);
}
console.log("Node tooling policy: " + states + " bounded states, " + controls.length +
  " known answers and " + mutations.length + " rejected metadata/runtime mutations on " +
  process.versions.node);
