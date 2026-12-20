import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const readJson = (path) => JSON.parse(read(path));
const specRange = ">=24 <25";
const isStable24 = (version) =>
  typeof version === "string" && /^24\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(version) &&
  !version.endsWith("\n") && !version.endsWith("\r");

const canonicalCheckoutText = (text, label) => {
  const normalized = text.replace(/\r\n/g, "\n");
  assert.ok(!normalized.includes("\r"), label + " contains a bare CR");
  return normalized;
};
const npmPolicyIsExact = (canonical) =>
  canonical === "ignore-scripts=true\nengine-strict=true\n" ||
  canonical === "ignore-scripts=true\nengine-strict=true";

function check({ manifest, lock, pin, npmrc, ci, appVersion, actual }) {
  assert.equal(manifest.engines?.node, specRange, "manifest runtime range");
  assert.equal(lock.packages?.[""]?.engines?.node, specRange, "lock root engine range");
  assert.equal(lock.lockfileVersion, 3, "lockfile format");
  assert.equal(lock.version, manifest.version, "lock version");
  assert.equal(lock.packages?.[""]?.version, manifest.version, "lock root version");
  assert.equal(canonicalCheckoutText(appVersion, "app version"),
    'export const APP_VERSION = "' + manifest.version + '";\n', "app version");
  const stablePin = canonicalCheckoutText(pin, "toolchain pin");
  assert.ok(stablePin.endsWith("\n") && isStable24(stablePin.slice(0, -1)), "strict stable toolchain pin");
  assert.ok(npmPolicyIsExact(canonicalCheckoutText(npmrc, "npm policy")),
    "npm policy must contain exactly two canonical unique guards");
  assert.deepEqual(canonicalCheckoutText(ci, "CI configuration").split("\n")
    .filter((line) => /^\s+node-version(?:-file)?:/.test(line)),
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

// Model all combinations of LF and CRLF checkouts of the four text files.
// The independent oracle maps every complete line to the pre-checkout logical
// record; each variant must accept without normalizing process.versions.node.
const metaFields = ["pin", "npmrc", "ci", "appVersion"];
for (let mask = 0; mask < 2 ** metaFields.length; mask++) {
  const fixture = { ...evidence, actual: "24.0.0" };
  for (const [i, field] of metaFields.entries()) {
    const to = mask & (1 << i) ? "\r\n" : "\n";
    fixture[field] = fixture[field].replace(/\r?\n/g, to);
  }
  check(fixture);
}

// Independent ordering/count oracle over a bounded vocabulary. Repeated true
// values are rejected as well as conflicting values (in either order). Use
// index identities instead of parsing the text checked by the implementation.
const lines = ["ignore-scripts=true", "engine-strict=true", "ignore-scripts=false",
  "engine-strict=false", " engine-strict = false", "ENGINE-STRICT=false"];
let npmStates = 0;
function verifyNpmRecords(records, max) {
  const expected = records.length === 2 && records[0] === 0 && records[1] === 1;
  for (const end of ["", "\n"]) {
    const value = records.length === 0 ? end : records.map(i => lines[i]).join("\n") + end;
    assert.equal(npmPolicyIsExact(value), expected, JSON.stringify(value));
    npmStates++;
  }
  if (records.length < max) for (let i = 0; i < lines.length; i++) {
    verifyNpmRecords([...records, i], max);
  }
}
verifyNpmRecords([], 4);
const mutations = [
  [(x) => { x.manifest.engines.node = ">=20"; }, /manifest runtime range/],
  [(x) => { x.manifest.engines.node = ">=24"; }, /manifest runtime range/],
  [(x) => { delete x.lock.packages[""].engines; }, /lock root engine range/],
  [(x) => { x.lock.packages[""].version = "0.0.0"; }, /lock root version/],
  [(x) => { x.appVersion = 'export const APP_VERSION = "0.0.0";\n'; }, /app version/],
  [(x) => { x.pin = "26.0.0\n"; }, /stable toolchain pin/],
  [(x) => { x.pin = "24.0.0-rc.1\n"; }, /stable toolchain pin/],
  [(x) => { x.npmrc = x.npmrc.replace("engine-strict=true", "engine-strict=false"); }, /unique guards/],
  [(x) => { x.npmrc = x.npmrc.replace("ignore-scripts=true", "ignore-scripts=false"); }, /unique guards/],
  [(x) => { x.npmrc += "engine-strict=false\n"; }, /unique guards/],
  [(x) => { x.npmrc = "ignore-scripts=false\n" + x.npmrc; }, /unique guards/],
  [(x) => { x.npmrc += "ignore-scripts=true\n"; }, /unique guards/],
  [(x) => { x.npmrc += "  engine-strict = false\n"; }, /unique guards/],
  [(x) => { x.npmrc = x.npmrc.replace(/\r?\n/, "\r"); }, /npm policy contains a bare CR/],
  [(x) => { x.pin = "24.0.0\r"; }, /toolchain pin contains a bare CR/],
  [(x) => { x.ci += "\r"; }, /CI configuration contains a bare CR/],
  [(x) => { x.appVersion = x.appVersion.replace(/\r?\n/, "\r"); }, /app version contains a bare CR/],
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
  process.versions.node + "; 16 line-ending states, " + npmStates + " bounded npm policy states.");
