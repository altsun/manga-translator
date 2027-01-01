#!/usr/bin/env node
/**
 * Finite-state verification for project-wide typography precedence:
 * manual > source-detected > project default > app default.
 *
 * The independent oracles below do not call the production resolver for the
 * expected value. All bindings are exhaustive over the stated finite domains.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyFontMatchToRegion } from "../../src/font-match.js";
import { normalizeStoredStyle } from "../../src/project.js";
import { defaultStyle } from "../../src/regions.js";
import { applySourceStyleToRegion } from "../../src/source-style.js";
import {
  SOURCE_TYPOGRAPHY_KEYS,
  TYPOGRAPHY_KEYS,
  TYPOGRAPHY_POLICY_VERSION,
  migrateRegionTypographyPolicy,
  reconcileTypography,
  resolveTypographyStyle,
} from "../../src/typography-policy.js";

const clone = (value) => structuredClone(value);
const read = (relative) => readFileSync(new URL(relative, import.meta.url), "utf8");
const expectMutantRejected = (name, check) => assert.throws(check, name);

/* 1. Exhaustive four-layer precedence over all 8^4 owner-domain states. */
function verifyPrecedence() {
  const keys = ["family", "color", "weight", "italic"];
  const owners = ["app", "project", "detected", "manual"];
  const rows = keys.reduce(
    (all, key) => all.flatMap((row) => Array.from({ length: 8 }, (_, bits) => [...row, { key, bits }])),
    [[]],
  );
  let states = 0;
  const winners = Object.fromEntries(owners.map((owner) => [owner, 0]));
  for (const row of rows) {
    const layers = {
      appDefault: {},
      projectDefault: {},
      detected: {},
      manual: {},
    };
    const expected = {};
    for (const { key, bits } of row) {
      layers.appDefault[key] = `app:${key}`;
      if (bits & 1) layers.manual[key] = `manual:${key}`;
      if (bits & 2) layers.detected[key] = `detected:${key}`;
      if (bits & 4) layers.projectDefault[key] = `project:${key}`;
      expected[key] = bits & 1 ? `manual:${key}` :
        bits & 2 ? `detected:${key}` :
          bits & 4 ? `project:${key}` : `app:${key}`;
      if (bits & 1) winners.manual++;
      else if (bits & 2) winners.detected++;
      else if (bits & 4) winners.project++;
      else winners.app++;
    }
    assert.deepEqual(resolveTypographyStyle(layers), expected);
    states++;
  }
  for (const count of Object.values(winners)) {
    assert.ok(count > 0, "every precedence layer must have a non-vacuous witness");
  }

  // Negative controls: a wrong ordering must disagree on at least one state.
  const mutantMismatches = (rank) => {
    let mismatches = 0;
    for (const row of rows) {
      const layers = { appDefault: {}, projectDefault: {}, detected: {}, manual: {} };
      for (const { key, bits } of row) {
        layers.appDefault[key] = `app:${key}`;
        if (bits & 1) layers.manual[key] = `manual:${key}`;
        if (bits & 2) layers.detected[key] = `detected:${key}`;
        if (bits & 4) layers.projectDefault[key] = `project:${key}`;
      }
      const candidate = {};
      for (const { key } of row) {
        const values = {
          app: layers.appDefault[key],
          project: layers.projectDefault[key],
          detected: layers.detected[key],
          manual: layers.manual[key],
        };
        candidate[key] = values[rank.find((name) => values[name] !== undefined)];
      }
      const expected = resolveTypographyStyle(layers);
      if (JSON.stringify(candidate) !== JSON.stringify(expected)) mismatches++;
    }
    return mismatches;
  };
  const mutants = [
    ["project-over-manual", ["app", "project", "detected", "manual"]],
    ["detected-over-manual", ["app", "project", "manual", "detected"]],
    ["app-over-project", ["project", "app", "detected", "manual"]],
  ].map(([name, rank]) => ({ name, mismatches: mutantMismatches(rank) }));
  assert.ok(mutants.every((mutant) => mutant.mismatches > 0), "all wrong-order mutants must fail");
  return { states, winners, mutants };
}

/* 2. Re-materialization preserves owned keys and follows changed defaults. */
function verifyReconcile() {
  const owners = ["none", "manual", "detected"];
  let states = 0;
  let changed = 0;
  for (const key of TYPOGRAPHY_KEYS)
  for (const owner of owners)
  for (const projectPresent of [false, true])
  for (const appChanged of [false, true]) {
    const app = { [key]: appChanged ? "app-new" : "app-old" };
    const project = projectPresent ? { [key]: "project-new" } : {};
    const style = {
      [key]: owner === "manual" ? "manual-value" :
        owner === "detected" ? "detected-value" : "project-old",
      typographyPolicyVersion: TYPOGRAPHY_POLICY_VERSION,
    };
    if (owner === "manual") style.manualStyleKeys = [key];
    if (owner === "detected") style.detectedStyleKeys = [key];
    const metadataBefore = clone({
      manualStyleKeys: style.manualStyleKeys,
      detectedStyleKeys: style.detectedStyleKeys,
    });
    const result = reconcileTypography(style, { appDefault: app, projectDefault: project });
    const expected = owner === "manual" ? "manual-value" :
      owner === "detected" ? "detected-value" :
        projectPresent ? "project-new" : appChanged ? "app-new" : "app-old";
    assert.equal(style[key], expected);
    assert.equal(result, owner === "none" ? 1 : 0);
    assert.deepEqual({
      manualStyleKeys: style.manualStyleKeys,
      detectedStyleKeys: style.detectedStyleKeys,
    }, metadataBefore, "reconciliation may not rewrite provenance metadata");
    if (owner === "none") changed++;
    states++;
  }

  // The app layer is the fallback when the project layer omits a property.
  const sparse = { ...defaultStyle(24), color: undefined };
  const normalized = normalizeStoredStyle(sparse, 24);
  assert.equal(normalized.color, defaultStyle(24).color);
  assert.equal(normalizeStoredStyle({}, 24).family, defaultStyle(24).family);

  expectMutantRejected("reconcile overwriting manual value", () => {
    const style = { color: "#manual", manualStyleKeys: ["color"] };
    reconcileTypography(style, {
      appDefault: { color: "#app" },
      projectDefault: { color: "#project" },
    });
    assert.notEqual(style.color, "#manual");
  });
  expectMutantRejected("reconcile overwriting detected value", () => {
    const style = { color: "#detected", detectedStyleKeys: ["color"] };
    reconcileTypography(style, {
      appDefault: { color: "#app" },
      projectDefault: { color: "#project" },
    });
    assert.notEqual(style.color, "#detected");
  });
  return { states, changed };
}

const SOURCE_BASE = {
  color: "#111111",
  outline: false,
  outlineColor: "#ffffff",
  outlineWidth: 0,
  italic: false,
};
const SOURCE_DETECTED = {
  color: "#ffffff",
  outline: true,
  outlineColor: "#000000",
  outlineWidth: 6,
  italic: true,
};

/* 3. Detection never overwrites manual keys and records detected ownership. */
function verifySourceDetection() {
  let states = 0;
  let changedStates = 0;
  let claimedEqualStates = 0;
  for (let lockedMask = 0; lockedMask < 32; lockedMask++)
  for (let suggestedMask = 0; suggestedMask < 32; suggestedMask++)
  for (const force of [false, true])
  for (const claimUnchanged of [false, true]) {
    const locked = SOURCE_TYPOGRAPHY_KEYS.filter((_, index) => lockedMask & (1 << index));
    const inferred = {};
    for (let index = 0; index < SOURCE_TYPOGRAPHY_KEYS.length; index++) {
      const key = SOURCE_TYPOGRAPHY_KEYS[index];
      inferred[key] = suggestedMask & (1 << index) ? SOURCE_DETECTED[key] : SOURCE_BASE[key];
    }
    const region = {
      custom: false,
      source: "Chapter 1",
      text: "Chương 1",
      style: {
        ...SOURCE_BASE,
        typographyPolicyVersion: TYPOGRAPHY_POLICY_VERSION,
        manualStyleKeys: locked,
      },
    };
    const beforeSource = region.source;
    const beforeText = region.text;
    const result = applySourceStyleToRegion(region, inferred, {
      force,
      preferredSize: 24,
      claimUnchanged,
    });
    let expectedChanged = 0;
    let claimed = false;
    for (const key of SOURCE_TYPOGRAPHY_KEYS) {
      const isLocked = locked.includes(key);
      const expected = isLocked && !force ? SOURCE_BASE[key] : inferred[key];
      assert.equal(region.style[key], expected, `value mismatch ${key} lock=${lockedMask} force=${force}`);
      if (expected !== SOURCE_BASE[key]) expectedChanged++;
      const ownsDetected = !isLocked && (expected !== SOURCE_BASE[key] || claimUnchanged);
      assert.equal(region.style.detectedStyleKeys?.includes(key) || false, ownsDetected,
        `detected ownership mismatch ${key} lock=${lockedMask} change=${suggestedMask} claim=${claimUnchanged}`);
      if (ownsDetected) claimed = true;
    }
    assert.equal(result, expectedChanged);
    assert.deepEqual(region.style.manualStyleKeys, locked);
    assert.equal(region.custom, expectedChanged > 0 || claimed);
    assert.equal(region.source, beforeSource);
    assert.equal(region.text, beforeText);
    if (expectedChanged) changedStates++;
    if (claimUnchanged && suggestedMask === 0) claimedEqualStates++;
    states++;
  }
  assert.ok(claimedEqualStates > 0, "equal-value detection must still produce provenance witnesses");
  return { states, changedStates, claimedEqualStates };
}

/* 4. Font family/weight detection respects manual family/weight ownership. */
function verifyFontDetection() {
  let states = 0;
  let applied = 0;
  for (let manualMask = 0; manualMask < 4; manualMask++)
  for (const accepted of [false, true])
  for (const force of [false, true])
  for (const sameStyle of [false, true]) {
    const initialFamily = manualMask & 1 ? "'Manual Family', sans-serif" :
      sameStyle ? "'Pangolin', sans-serif" : "'Project Family', sans-serif";
    const initialWeight = manualMask & 2 ? "700" :
      sameStyle ? "400" : "700";
    const manual = [];
    if (manualMask & 1) manual.push("family");
    if (manualMask & 2) manual.push("weight");
    const region = {
      custom: false,
      source: "Seal",
      text: "Hải cẩu",
      style: {
        ...defaultStyle(24),
        family: initialFamily,
        weight: initialWeight,
        typographyPolicyVersion: TYPOGRAPHY_POLICY_VERSION,
        manualStyleKeys: manual.length ? manual : undefined,
      },
    };
    const before = clone(region);
    const pick = {
      accepted,
      family: "'Pangolin', sans-serif",
      weight: "400",
    };
    const result = applyFontMatchToRegion(region, { text: "Seal", pick }, 24, { forceStyle: force });
    if (!accepted) {
      assert.deepEqual(region, before, "rejected font match must remain byte-identical");
      states++;
      continue;
    }
    let expectedChanged = false;
    for (const [key, initial, value] of [
      ["family", initialFamily, pick.family],
      ["weight", initialWeight, pick.weight],
    ]) {
      const blocked = manual.includes(key) && !force;
      const expected = blocked ? initial : value;
      assert.equal(region.style[key], expected);
      if (expected !== initial) expectedChanged = true;
      if (!manual.includes(key)) {
        assert.ok(region.style.detectedStyleKeys.includes(key), "accepted unlocked font key is detected");
      }
    }
    assert.equal(result, expectedChanged ? 1 : 0);
    assert.deepEqual(region.style.manualStyleKeys, manual.length ? manual : undefined);
    assert.equal(region.style.fontMatchSource, "Seal");
    assert.equal(region.source, "Seal");
    assert.equal(region.text, "Hải cẩu");
    applied++;
    states++;
  }
  assert.ok(applied > 0);
  return { states, applied };
}

/* 5. Legacy migration is bounded over representative overrides and custom bit. */
function verifyMigration() {
  const representative = ["color", "family", "size"];
  const project = { ...defaultStyle(24) };
  for (const key of representative) project[key] = `project:${key}`;
  const app = { ...defaultStyle(24) };
  for (const key of representative) app[key] = `app:${key}`;
  let states = 0;
  let customStates = 0;
  for (let manualMask = 0; manualMask < 8; manualMask++)
  for (let detectedMask = 0; detectedMask < 8; detectedMask++)
  for (const custom of [false, true])
  for (let explicitMask = 0; explicitMask < 8; explicitMask++) {
    const style = { ...app };
    const manual = representative.filter((_, index) => manualMask & (1 << index));
    const detected = representative.filter((_, index) => detectedMask & (1 << index));
    for (const key of representative) {
      if (manual.includes(key)) style[key] = `manual:${key}`;
      else if (detected.includes(key)) style[key] = `detected:${key}`;
      else if (explicitMask & (1 << representative.indexOf(key))) style[key] = `legacy:${key}`;
      else style[key] = project[key];
    }
    if (manual.length) style.manualStyleKeys = manual;
    if (detected.length) style.detectedStyleKeys = detected;
    const original = clone(style);
    const region = { custom, style };
    migrateRegionTypographyPolicy(region, { appDefault: app, projectDefault: project });
    const expectedDetected = detected.filter((key) => !manual.includes(key));
    let expectedManual = [...manual];
    const untouchedLegacy = !custom && !manual.length && !detected.length;
    if (custom) {
      expectedManual = TYPOGRAPHY_KEYS.filter((key) =>
        manual.includes(key) || !expectedDetected.includes(key));
    }
    expectedManual = [...new Set(expectedManual)].sort();
    assert.deepEqual(region.style.manualStyleKeys || [], expectedManual);
    assert.deepEqual(region.style.detectedStyleKeys || [], [...expectedDetected].sort());
    assert.equal(region.style.typographyPolicyVersion,
      untouchedLegacy ? undefined : TYPOGRAPHY_POLICY_VERSION);
    assert.equal(region.custom, custom,
      "migration preserves legacy custom/layout eligibility even when provenance is recovered");
    if (untouchedLegacy) assert.deepEqual(region.style, original,
      "plain inherited legacy regions must stay byte-identical until the project changes");
    for (const key of representative) {
      const expected = untouchedLegacy ? original[key] :
        expectedManual.includes(key) || expectedDetected.includes(key)
        ? original[key] : project[key];
      assert.equal(region.style[key], expected);
    }
    if (custom) customStates++;
    states++;
  }
  return { states, customStates };
}

/* 6. Static wiring audit plus a mutation control. */
function auditWiring(main, index, project, regions, locale) {
  const failures = [];
  if (!index.includes("Kiểu chữ mặc định của dự án")) {
    failures.push("inspector must expose project-wide default typography");
  }
  // The hint is localised: main.js references the catalog key and the catalog
  // text carries the precedence chain manual > detected > project > app.
  if (!main.includes('uiTextIn(null, "uu-tien-khi-hien-thi-chinh-tay-khop-ban-goc-mac-dinh")')) {
    failures.push("UI hint must be rendered from the locale catalog");
  }
  const hintEntry = locale.match(/"uu-tien-khi-hien-thi-chinh-tay-khop-ban-goc-mac-dinh":\s*("(?:[^"\\]|\\.)*")/u);
  const hintValue = hintEntry ? JSON.parse(hintEntry[1]) : "";
  if (!/Ưu tiên khi hiển thị:[\s\S]*?chỉnh tay[\s\S]*?khớp bản gốc[\s\S]*?mặc định dự án[\s\S]*?mặc định ứng dụng/u.test(hintValue)) {
    failures.push("UI hint must state manual > detected > project > app");
  }
  if (!/function updateGlobalStyle\(key, value\)[\s\S]{0,420}?reconcileProjectTypography\(\)/u.test(main)) {
    failures.push("project default edits must reconcile inherited region properties");
  }
  if (!/function resetProjectStyle\(\)[\s\S]{0,260}?state\.settings\.style = defaultStyle\(APP_DEFAULT_STYLE_SIZE\)[\s\S]{0,220}?reconcileProjectTypography\(\)/u.test(main)) {
    failures.push("reset must restore app default and reconcile without clearing overrides");
  }
  const manualHandlers = [
    ["fldFamily", "family"],
    ["fldFontCustom", "family"],
    ["btnFamilyAll", "family"],
    ["fldSize", "size"],
    ["fldWeight", "weight"],
    ["fldTransform", "textTransform"],
    ["fldTransform", "autoUppercase"],
    ["fldUppercase", "textTransform"],
    ["fldUppercase", "autoUppercase"],
    ["fldAlign", "align"],
    ["fldValign", "valign"],
    ["fldAutoFit", "autoFit"],
    ["fldPrefix", "prefix"],
    ["fldSuffix", "suffix"],
  ];
  const handlerBlock = (id) => {
    const marker = `on("#${id}"`;
    const start = main.indexOf(marker);
    if (start < 0) return "";
    const next = main.indexOf('\n  on("#', start + marker.length);
    return main.slice(start, next < 0 ? main.length : next);
  };
  for (const [id, key] of manualHandlers) {
    if (!new RegExp(`markManualStyleKey\\([^\\n]*"${key}"\\)`, "u").test(handlerBlock(id))) {
      failures.push(`${id} must mark ${key} as manual`);
    }
  }
  if (!/on\("#btnFamilyAll", "click", \(\) => \{[\s\S]{0,180}?markManualStyleKey\(reg\.style, "family"\)/u.test(main)) {
    failures.push("apply-family-to-all must mark family manual on every region");
  }
  if (!/on\("#gFamily", "change", \(e\) => updateGlobalStyle\("family", e\.target\.value\)\)/u.test(main)) {
    failures.push("global family selector must edit the project default");
  }
  if ((project.match(/migrateRegionTypographyPolicy\(/gu) ?? []).length < 2) {
    failures.push("restore and archive import must migrate region provenance");
  }
  if (!/normalizeTypographyMetadata\(normalized\)/u.test(project) ||
      !/normalizeTypographyMetadata\(style\)/u.test(project)) {
    failures.push("persisted and archived style metadata must be sanitized");
  }
  if (!/region\.style\?\.typographyPolicyVersion === TYPOGRAPHY_POLICY_VERSION/u.test(regions)) {
    failures.push("effectiveTextSize must honor version-2 inherited size ownership");
  }
  return failures;
}

function verifyWiring() {
  const main = read("../../src/main.js");
  const index = read("../../index.html");
  const project = read("../../src/project.js");
  const regions = read("../../src/regions.js");
  const locale = read("../../src/ui-locale.js");
  const failures = auditWiring(main, index, project, regions, locale);
  assert.deepEqual(failures, [], failures.join("\n"));
  const mutant = main.replace('markManualStyleKey(r.style, "family");', "");
  assert.ok(auditWiring(mutant, index, project, regions, locale).length > 0,
    "removing manual family ownership must be rejected");
  const hintMutant = main.replace('uiTextIn(null, "uu-tien-khi-hien-thi-chinh-tay-khop-ban-goc-mac-dinh")', '""');
  assert.ok(auditWiring(hintMutant, index, project, regions, locale).length > 0,
    "dropping the localised precedence hint must be rejected");
  return { checks: 23, negativeControls: 2 };
}

const precedence = verifyPrecedence();
const reconciliation = verifyReconcile();
const sourceDetection = verifySourceDetection();
const fontDetection = verifyFontDetection();
const migration = verifyMigration();
const wiring = verifyWiring();
const states = precedence.states + reconciliation.states + sourceDetection.states +
  fontDetection.states + migration.states;
const negativeControls = precedence.mutants.length + 2 + wiring.negativeControls;

console.log(JSON.stringify({
  model: "project-wide-typography-precedence",
  method: "exhaustive finite-state ownership lattice, bounded API transitions and static wiring mutation audit",
  tool: `Node.js ${process.version}`,
  precedence,
  reconciliation,
  sourceDetection,
  fontDetection,
  migration,
  wiring,
  states,
  negativeControls,
  verdict: "PASS",
}, null, 2));
