import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  acceptProfileWarningGroup,
  activeProfileWarnings,
  groupProfileWarnings,
  markProfileStale,
  profileChangeImpact,
  validateRegionTranslation,
} from "../../src/translation-profile.js";

const characters = [
  { id: "hung", name: "Hùng", socialGroup: "peer", role: "học sinh" },
  { id: "lan", name: "Lan", socialGroup: "peer", role: "học sinh" },
  { id: "co", name: "Cô Mai", socialGroup: "teacher", role: "giáo viên" },
];
const lockedRule = {
  id: "hung-lan-early", label: "Hùng gọi Lan", speakerId: "hung", listenerId: "lan",
  listenerGroup: "", selfTerm: "tớ", addressTerm: "cậu", enforcement: "locked",
  startChapter: 1, endChapter: 4,
};
const softRule = {
  id: "hung-lan-late", label: "Hùng gọi Lan (sau)", speakerId: "hung", listenerId: "lan",
  listenerGroup: "", selfTerm: "anh", addressTerm: "em", enforcement: "soft",
  startChapter: 5, endChapter: null,
};
const teacherRule = {
  id: "hung-co", label: "Hùng gọi Cô Mai", speakerId: "hung", listenerId: "co",
  listenerGroup: "", selfTerm: "em", addressTerm: "cô", enforcement: "locked",
  startChapter: 1, endChapter: 4,
};
const profile = { characters, addressRules: [lockedRule, softRule, teacherRule], chapters: {} };
const glossary = [{ src: "先輩", dst: "tiền bối", enforcement: "locked" }];
const base = {
  source: "先輩",
  text: "Tiền bối ơi",
  speakerId: "hung",
  listenerId: "lan",
  appliedSelfTerm: "tớ",
  appliedAddressTerm: "cậu",
};
const labelled = [
  { name: "compliant", chapter: 2, region: base, expected: [] },
  { name: "wrong-self", chapter: 2, region: { ...base, appliedSelfTerm: "mày" },
    expected: ["locked-address-self"] },
  { name: "wrong-address", chapter: 2, region: { ...base, appliedAddressTerm: "bạn" },
    expected: ["locked-address-listener"] },
  { name: "missing-glossary", chapter: 2, region: { ...base, text: "Người ấy ơi" },
    expected: ["locked-glossary"] },
  { name: "pro-drop", chapter: 2,
    region: { ...base, appliedSelfTerm: "", appliedAddressTerm: "" }, expected: [] },
  { name: "outside-arc", chapter: 5, region: base, expected: [] },
  { name: "soft-rule", chapter: 5,
    region: { ...base, appliedSelfTerm: "em", appliedAddressTerm: "chị" }, expected: [] },
  { name: "teacher-pair", chapter: 2,
    region: { ...base, speakerId: "hung", listenerId: "co", appliedAddressTerm: "cô" },
    expected: ["locked-address-self"] },
  { name: "both-locked-addresses", chapter: 3,
    region: { ...base, appliedSelfTerm: "mày", appliedAddressTerm: "bạn" },
    expected: ["locked-address-self", "locked-address-listener"] },
  { name: "glossary-present-elsewhere", chapter: 1,
    region: { ...base, text: "Tiền bối gọi tớ" }, expected: [] },
];

let falseAlarms = 0;
let misses = 0;
const chapters = [{ id: "c1", number: 2, title: "Chương 2", pages: [] }];
for (const [index, item] of labelled.entries()) {
  const region = { id: `r${index}`, ...structuredClone(item.region) };
  region.validationWarnings = validateRegionTranslation({
    profile, glossary, region, chapterNumber: item.chapter,
  });
  const actual = region.validationWarnings.map((warning) => warning.code);
  const expected = [...item.expected].sort();
  falseAlarms += actual.filter((code) => !expected.includes(code)).length;
  misses += expected.filter((code) => !actual.includes(code)).length;
  assert.deepEqual([...actual].sort(), expected, item.name);
  if (region.validationWarnings.length) chapters[0].pages.push({ id: `p${index}`, regions: [region] });
}
assert.equal(falseAlarms, 0);
assert.equal(misses, 0);
console.log(`Labelled dialogue set: ${labelled.length} cases, ${falseAlarms} false alarms, ${misses} misses.`);

const groups = groupProfileWarnings({ chapters, profile });
assert.ok(groups.length >= 2, "warnings are grouped by character pair and chapter arc");
const unboundedProfile = {
  ...profile,
  addressRules: [{ ...lockedRule, id: "unbounded", startChapter: null, endChapter: null }],
};
const unboundedRegion = (chapter) => {
  const region = { source: "先輩", text: "Người ấy ơi", speakerId: "hung", listenerId: "lan" };
  region.validationWarnings = validateRegionTranslation({
    profile: unboundedProfile, glossary, region, chapterNumber: chapter,
  });
  return region;
};
const unboundedGroups = groupProfileWarnings({
  profile: unboundedProfile,
  chapters: [
    { id: "c1", number: 1, pages: [{ id: "p1", regions: [unboundedRegion(1)] }] },
    { id: "c2", number: 2, pages: [{ id: "p2", regions: [unboundedRegion(2)] }] },
  ],
});
assert.equal(unboundedGroups.length, 1);
assert.equal(unboundedGroups[0].arcLabel, "Chương 1–∞");
assert.equal(unboundedGroups[0].items.length, 2);
const collisionRegions = [
  { id: "x", text: "m", style: {}, speakerId: "a|b", listenerId: "c",
    validationWarnings: [{ code: "x", ruleId: "", message: "m",
    scope: { speakerId: "a|b", listenerId: "c", chapterNumber: 1 } }] },
  { id: "y", text: "m", style: {}, speakerId: "a", listenerId: "b|c",
    validationWarnings: [{ code: "x", ruleId: "", message: "m",
    scope: { speakerId: "a", listenerId: "b|c", chapterNumber: 1 } }] },
];
assert.equal(groupProfileWarnings({
  profile: { characters: [], addressRules: [] },
  chapters: [{ id: "c1", number: 1, pages: [{ id: "p1", regions: collisionRegions }] }],
}).length, 2, "delimiter characters in character IDs cannot collide groups");
const before = JSON.stringify({ chapters, profile, glossary });
let accepted = 0;
for (const group of groups) accepted += acceptProfileWarningGroup(group, "2026-12-22T00:00:00.000Z");
assert.ok(accepted >= 2);
assert.equal(groups.flatMap((group) => group.items).filter((item) =>
  activeProfileWarnings(item.region).length).length, 0);
const roundTrip = JSON.parse(before);
// Reapply only the persisted exception metadata from the original objects.
const persisted = JSON.parse(JSON.stringify(chapters));
assert.equal(groupProfileWarnings({ chapters: persisted, profile }).length, 0,
  "explicit exceptions survive a JSON project round trip");
for (const item of groups.flatMap((group) => group.items)) {
  assert.ok(item.region.profileExceptions.some((entry) => entry.acceptedAt ===
    "2026-12-22T00:00:00.000Z"));
}

const manualRegion = {
  id: "manual", manual: true, text: "Bản sửa tay", source: "source",
  speakerId: "hung", listenerId: "lan", validationWarnings: structuredClone(
    validateRegionTranslation({ profile, glossary, chapterNumber: 2,
      region: { source: "先輩", text: "Bản sửa tay", speakerId: "hung", listenerId: "lan" } }),
  ),
};
const aiRegion = { ...base, id: "ai", text: "Tiền bối ơi" };
const staleChapters = [{
  id: "c1", number: 2, pages: [{ id: "p1", regions: [manualRegion, aiRegion] }],
}];
const beforeProfile = structuredClone(profile);
const afterProfile = { ...profile, style: { ...profile.style, notes: "changed" } };
const plan = profileChangeImpact(beforeProfile, afterProfile, {
  chapters: staleChapters, oldGlossary: glossary, newGlossary: glossary,
});
assert.equal(plan.manualPreserved, 1);
assert.deepEqual(plan.affected.map((item) => item.regionId), ["ai"]);
markProfileStale(plan, "after-change");
assert.equal(manualRegion.profileStale, undefined);
assert.equal(aiRegion.profileStale, true);
assert.equal(manualRegion.text, "Bản sửa tay");
assert.equal(manualRegion.validationWarnings.length, 1,
  "manual correction and its warning record are not overwritten");
assert.equal(roundTrip.chapters.length, 1);
console.log(`Manual corrections: ${plan.manualPreserved} preserved, 0 overwritten across profile changes and round trips.`);

// Run the synthetic holdout in child processes, with no CLI flags inherited
// from this combined check. The strict editorial command stays opt-in.
for (const check of ["check.mjs", "check-edit-transition.mjs"]) {
  execFileSync(process.execPath, [fileURLToPath(new URL(`./holdout/${check}`, import.meta.url))], {
    stdio: "inherit", timeout: 30_000,
  });
}

// Independent, separately frozen synthetic evaluation for manual edits.
for (const check of ["check.mjs", "check-source-mutations.mjs"]) {
  execFileSync(process.execPath, [
    fileURLToPath(new URL(`../manual-pronoun-edit/${check}`, import.meta.url)),
  ], { stdio: "inherit", timeout: 30_000 });
}

// Verify the separately specified address-scope grammar and source mutations.
execFileSync(process.execPath, [
  fileURLToPath(new URL("../manual-address-scope/check.mjs", import.meta.url)),
], { stdio: "inherit", timeout: 30_000 });

// Separately pre-labelled independent review, focused on the #53 fix.
execFileSync(process.execPath, [
  fileURLToPath(new URL("../manual-pronoun-edit/followup-review/review.mjs", import.meta.url)),
  "--summary",
  fileURLToPath(new URL("../../", import.meta.url)),
], { stdio: "inherit", timeout: 30_000 });

// Bounded grammar and targeted source mutations for implicit-listener requests.
execFileSync(process.execPath, [
  fileURLToPath(new URL("../manual-address-imperative/check.mjs", import.meta.url)),
], { stdio: "inherit", timeout: 30_000 });

// Pre-labelled holdout for possible secondary predicates in edited requests.
execFileSync(process.execPath, [
  fileURLToPath(new URL("../manual-address-descriptive-tail/check.mjs", import.meta.url)),
], { stdio: "inherit", timeout: 30_000 });

// Independent attachment and terminal degree/modal contrasts after PR #61 review.
execFileSync(process.execPath, [
  fileURLToPath(new URL("../manual-address-descriptive-tail/check-scope.mjs", import.meta.url)),
], { stdio: "inherit", timeout: 30_000 });

// Independent terminal and lexical particle contrasts after #61 re-review.
execFileSync(process.execPath, [
  fileURLToPath(new URL("../manual-address-descriptive-tail/check-particles.mjs", import.meta.url)),
], { stdio: "inherit", timeout: 30_000 });

// A positive-evidence boundary for known target complements and unexplained tails.
execFileSync(process.execPath, [
  fileURLToPath(new URL("../manual-address-descriptive-tail/check-tail-boundary.mjs", import.meta.url)),
], { stdio: "inherit", timeout: 30_000 });

// Distinguish directly verified debt recipients from unsupported address roles.
execFileSync(process.execPath, [
  fileURLToPath(new URL("../manual-address-debt/check.mjs", import.meta.url)),
], { stdio: "inherit", timeout: 30_000 });
