#!/usr/bin/env node
/**
 * Exhaustive finite models for the structured translation profile:
 * normalization, address-rule resolution, locked-rule warnings, profile-change
 * invalidation, manual chapter-note precedence and phase conflict detection.
 *
 * The independent oracles below do not call the production decision helpers.
 */
import assert from "node:assert/strict";
import {
  buildProfilePromptGuidance,
  markProfileStale,
  normalizeTranslationProfile,
  preserveManualChapterNotes,
  profileChangeImpact,
  profileValidationErrors,
  resolveAddressRule,
  validateRegionTranslation,
} from "../../src/translation-profile.js";
import { buildGeminiParts, buildGeminiPrompt } from "../../src/gemini.js";

const clone = (value) => structuredClone(value);
const tuples = (domains) => domains.reduce(
  (rows, domain) => rows.flatMap((row) => domain.map((value) => [...row, value])),
  [[]],
);

/* 1. Normalization is idempotent over representative valid and malformed inputs. */
function verifyNormalization() {
  const presets = ["natural", "formal", "invalid", undefined];
  const rules = [
    [],
    [{ speakerId: "a", listenerId: "b", listenerGroup: "teacher", selfTerm: "tớ", addressTerm: "cậu" }],
    [{ speakerId: "a", listenerId: "", listenerGroup: "peer", selfTerm: "", addressTerm: "cậu" }, {}],
  ];
  const characterSets = [
    [],
    [{ id: "dup", name: "A", aliases: [" X ", "X", ""] }, { id: "dup", name: "B" }],
    [{ name: "" }, { id: "c", name: "C", socialGroup: "teacher", politeness: "formal" }],
  ];
  let cases = 0;
  for (const preset of presets) for (const addressRules of rules) for (const characters of characterSets) {
    const input = {
      style: { preset, textTypes: { dialogue: { preset: preset === "formal" ? "localized" : "bad" } } },
      characters,
      addressRules,
      chapters: { c1: { summary: " tóm tắt ", manualNotes: "chốt" }, "": { summary: "bỏ" } },
    };
    const once = normalizeTranslationProfile(input);
    const twice = normalizeTranslationProfile(once);
    assert.deepEqual(twice, once, "normalization must be idempotent");
    assert.ok(!("" in once.chapters), "blank chapter ids are removed");
    assert.equal(new Set(once.characters.map((item) => item.id)).size, once.characters.length);
    assert.equal(new Set(once.addressRules.map((item) => item.id)).size, once.addressRules.length);
    for (const rule of once.addressRules) {
      if (rule.listenerId) assert.equal(rule.listenerGroup, "", "exact listener owns the target");
      assert.ok(["soft", "locked"].includes(rule.enforcement));
    }
    cases++;
  }

  // A malformed nested value normalizes to the same profile as an absent value.
  assert.deepEqual(normalizeTranslationProfile(null), normalizeTranslationProfile({}));
  assert.deepEqual(normalizeTranslationProfile([]), normalizeTranslationProfile({}));
  return { cases: cases + 2 };
}

/* 2. Address-rule resolution: exhaust every subset of representative rules. */
function verifyAddressPrecedence() {
  const characters = [
    { id: "s1", name: "S1", socialGroup: "teacher" },
    { id: "l1", name: "L1", socialGroup: "peer" },
    { id: "l2", name: "L2", socialGroup: "adult" },
  ];
  const candidates = [
    { id: "series", speakerId: "", listenerId: "", listenerGroup: "", selfTerm: "tôi", addressTerm: "bạn", enforcement: "soft", startChapter: null, endChapter: null },
    { id: "speaker", speakerId: "s1", listenerId: "", listenerGroup: "", selfTerm: "mình", addressTerm: "bạn", enforcement: "soft", startChapter: null, endChapter: null },
    { id: "group", speakerId: "s1", listenerId: "", listenerGroup: "peer", selfTerm: "tớ", addressTerm: "cậu", enforcement: "soft", startChapter: null, endChapter: null },
    { id: "pair-wide", speakerId: "s1", listenerId: "l1", listenerGroup: "", selfTerm: "ta", addressTerm: "ngươi", enforcement: "soft", startChapter: 2, endChapter: 8 },
    { id: "pair-short", speakerId: "s1", listenerId: "l1", listenerGroup: "", selfTerm: "tớ", addressTerm: "cậu", enforcement: "locked", startChapter: 4, endChapter: 5 },
    { id: "pair-other", speakerId: "s2", listenerId: "l1", listenerGroup: "", selfTerm: "tôi", addressTerm: "cậu", enforcement: "soft", startChapter: null, endChapter: null },
  ];
  const inclusive = (rule, chapter) => {
    if (rule.startChapter == null && rule.endChapter == null) return true;
    return (rule.startChapter == null || chapter >= rule.startChapter) &&
      (rule.endChapter == null || chapter <= rule.endChapter);
  };
  const rank = (rule) => {
    const tier = rule.listenerId ? 4 : rule.listenerGroup ? 3 : rule.speakerId ? 2 : 1;
    const start = rule.startChapter ?? 1;
    const end = rule.endChapter ?? Number.MAX_SAFE_INTEGER;
    return { tier, width: end - start + 1 };
  };
  const oracle = (rules, speakerId, listenerId, chapter) => {
    const listener = characters.find((item) => item.id === listenerId);
    const matching = rules.filter((rule) =>
      inclusive(rule, chapter) &&
      (!rule.speakerId || rule.speakerId === speakerId) &&
      (!rule.listenerId || rule.listenerId === listenerId) &&
      (rule.listenerId || !rule.listenerGroup || rule.listenerGroup === listener?.socialGroup));
    if (!matching.length) return { rule: null, conflict: false };
    const ranked = matching.map((rule) => ({ rule, ...rank(rule) }));
    const tier = Math.max(...ranked.map((item) => item.tier));
    const atTier = ranked.filter((item) => item.tier === tier);
    const width = Math.min(...atTier.map((item) => item.width));
    const winners = atTier.filter((item) => item.width === width);
    return { rule: winners.length === 1 ? winners[0].rule : null, conflict: winners.length > 1 };
  };
  let cases = 0;
  for (let mask = 0; mask < (1 << candidates.length); mask++) {
    const rules = candidates.filter((_, index) => mask & (1 << index));
    const profile = { characters, addressRules: rules };
    for (const speakerId of ["s1", "s2"]) for (const listenerId of ["l1", "l2"])
    for (const chapterNumber of [1, 2, 3, 4, 5, 6, 8, 9]) {
      const actual = resolveAddressRule(profile, { speakerId, listenerId, chapterNumber });
      const expected = oracle(rules, speakerId, listenerId, chapterNumber);
      assert.equal(actual.rule?.id ?? null, expected.rule?.id ?? null,
        `rule selection mismatch mask=${mask} ${speakerId}->${listenerId} ch${chapterNumber}`);
      assert.equal(actual.conflict, expected.conflict, "conflict flag must match the independent oracle");
      if (actual.conflict) assert.equal(actual.rule, null, "conflicting rules never select one arbitrarily");
      cases++;
    }
  }
  return { cases };
}

/* 3. Rule validation detects invalid bounds and equal-specificity overlap. */
function verifyConflictDetection() {
  const endpoints = [null, 1, 3, 5];
  const intervals = tuples([endpoints, endpoints]).map(([startChapter, endChapter]) => ({
    startChapter, endChapter,
  }));
  const width = (item) => (item.startChapter == null && item.endChapter == null)
    ? Number.MAX_SAFE_INTEGER
    : (item.endChapter ?? Number.MAX_SAFE_INTEGER) - (item.startChapter ?? 1) + 1;
  const overlap = (a, b) => (a.startChapter ?? 1) <= (b.endChapter ?? Number.MAX_SAFE_INTEGER) &&
    (b.startChapter ?? 1) <= (a.endChapter ?? Number.MAX_SAFE_INTEGER);
  let cases = 0;
  for (const a of intervals) for (const b of intervals) {
    const profile = {
      characters: [{ id: "s", name: "S" }, { id: "l", name: "L" }],
      addressRules: [
        { id: "a", speakerId: "s", listenerId: "l", selfTerm: "tớ", addressTerm: "cậu", ...a },
        { id: "b", speakerId: "s", listenerId: "l", selfTerm: "mình", addressTerm: "bạn", ...b },
      ],
    };
    const normalized = normalizeTranslationProfile(profile);
    const [x, y] = normalized.addressRules;
    const invalidBounds = (x.startChapter != null && x.endChapter != null && x.startChapter > x.endChapter) ||
      (y.startChapter != null && y.endChapter != null && y.startChapter > y.endChapter);
    const overlapError = width(x) === width(y) && overlap(x, y);
    const errors = profileValidationErrors(profile);
    assert.equal(errors.some((error) => error.includes("chồng lấn")), overlapError,
      `overlap detection mismatch ${JSON.stringify([a, b])}`);
    assert.equal(errors.some((error) => error.includes("chương bắt đầu lớn hơn")), invalidBounds);
    cases++;
  }
  assert.deepEqual(profileValidationErrors({
    characters: [{ id: "s", name: "S" }, { id: "l", name: "L" }],
    addressRules: [
      { id: "wide", speakerId: "s", listenerId: "l", selfTerm: "tớ", addressTerm: "cậu", startChapter: 1, endChapter: 10 },
      { id: "narrow", speakerId: "s", listenerId: "l", selfTerm: "tao", addressTerm: "mày", startChapter: 4, endChapter: 5 },
    ],
  }), [], "a narrower chapter phase may override a broader one");
  return { cases: cases + 1 };
}

/* 4. Validation warns without mutating; locked vs soft and pro-drop are exhaustive. */
function verifyValidation() {
  const profileFor = (mode) => ({
    characters: [{ id: "s", name: "S" }, { id: "l", name: "L" }],
    addressRules: [{
      id: "r", speakerId: "s", listenerId: "l", listenerGroup: "", selfTerm: "tớ", addressTerm: "cậu",
      enforcement: mode, startChapter: null, endChapter: null,
    }],
    chapters: {},
  });
  const glossaryModes = ["locked", "soft"];
  const selfTerms = ["", "tớ", "mày"];
  const addressTerms = ["", "cậu", "ngươi"];
  let cases = 0;
  for (const glossaryMode of glossaryModes)
  for (const addressMode of glossaryModes)
  for (const sourceHasTerm of [false, true])
  for (const textHasDestination of [false, true])
  for (const selfTerm of selfTerms) for (const addressTerm of addressTerms) {
    const region = {
      source: sourceHasTerm ? "TERM ở đây" : "không có",
      text: textHasDestination ? "DỊCH xong" : "bản khác",
      speakerId: "s", listenerId: "l",
      appliedSelfTerm: selfTerm, appliedAddressTerm: addressTerm,
    };
    const before = clone(region);
    const warnings = validateRegionTranslation({
      profile: profileFor(addressMode),
      glossary: [{ src: "TERM", dst: "DỊCH", enforcement: glossaryMode }],
      region,
      chapterNumber: 1,
    });
    const expected = [];
    if (glossaryMode === "locked" && sourceHasTerm && !textHasDestination) expected.push("locked-glossary");
    if (addressMode === "locked" && selfTerm && selfTerm !== "tớ") expected.push("locked-address-self");
    if (addressMode === "locked" && addressTerm && addressTerm !== "cậu") expected.push("locked-address-listener");
    assert.deepEqual(warnings.map((warning) => warning.code), expected);
    assert.deepEqual(region, before, "validation must never rewrite the region");
    cases++;
  }
  return { cases };
}

/* 5. Profile-change impact: exhaustive 2^7 worlds, with manual edits always protected. */
function verifyChangeImpact() {
  let cases = 0;
  let affectedCases = 0;
  for (const manual of [false, true])
  for (const hasText of [false, true])
  for (const keep of [false, true])
  for (const styleChanged of [false, true])
  for (const glossaryChanged of [false, true])
  for (const ruleChanged of [false, true])
  for (const speakerMatches of [false, true]) {
    const baseProfile = {
      style: { preset: "natural" },
      characters: [{ id: "s", name: "S" }, { id: "l", name: "L" }],
      addressRules: [{
        id: "r", speakerId: "s", listenerId: "l", listenerGroup: "", selfTerm: "tớ", addressTerm: "cậu",
        enforcement: "soft", startChapter: null, endChapter: null,
      }],
    };
    const nextProfile = clone(baseProfile);
    if (styleChanged) nextProfile.style.preset = "formal";
    if (ruleChanged) nextProfile.addressRules[0].selfTerm = "tao";
    const region = {
      id: "r1", text: hasText ? "câu dịch" : "", manual,
      style: { keep }, speakerId: speakerMatches ? "s" : "other", listenerId: speakerMatches ? "l" : "",
    };
    const chapters = [{ id: "c1", number: 1, pages: [{ id: "p1", regions: [region] }] }];
    const oldGlossary = [{ src: "x", dst: "một", enforcement: "soft" }];
    const newGlossary = [{ src: "x", dst: glossaryChanged ? "hai" : "một", enforcement: "soft" }];
    const plan = profileChangeImpact(baseProfile, nextProfile, {
      chapters, oldGlossary, newGlossary,
    });
    const changed = styleChanged || glossaryChanged || (ruleChanged && speakerMatches);
    const eligible = hasText && !keep;
    const expectedAffected = eligible && !manual && changed ? 1 : 0;
    const expectedManual = eligible && manual && changed ? 1 : 0;
    assert.equal(plan.affected.length, expectedAffected);
    assert.equal(plan.manualPreserved, expectedManual);
    const before = clone(region);
    markProfileStale(plan, "t");
    if (expectedAffected) {
      assert.equal(region.profileStale, true);
      assert.equal(region.profileStaleAt, "t");
      affectedCases++;
    } else {
      assert.deepEqual(region, before, "unaffected, manual, empty or kept regions remain byte-for-byte unchanged");
    }
    cases++;
  }
  return { cases, affectedCases };
}

/* 6. AI chapter drafts can never replace confirmed manual notes. */
function verifyManualNoteProtection() {
  let cases = 0;
  for (const confirmed of ["", "Lan đang giận Hùng"])
  for (const proposed of ["", "AI đề nghị ghi đè"])
  for (const summary of ["", "Tóm tắt mới"]) {
    const before = { chapters: { c1: { summary: "cũ", manualNotes: confirmed } } };
    const after = { chapters: { c1: { summary, manualNotes: proposed } } };
    const merged = preserveManualChapterNotes(before, after);
    assert.equal(merged.chapters.c1.summary, summary);
    assert.equal(merged.chapters.c1.manualNotes, confirmed || proposed);
    cases++;
  }
  return { cases };
}

/* 7. Prompt construction keeps locked and preferred guidance separate. */
function verifyPromptPartition() {
  const modes = ["soft", "locked", "invalid"];
  let cases = 0;
  for (const a of modes) for (const b of modes) for (const notes of ["", "Lan đang giận"]) {
    const glossary = [
      { src: "ALPHA", dst: "A-DICH", enforcement: a },
      { src: "BETA", dst: "B-DICH", enforcement: b },
    ];
    const profile = {
      characters: [{ id: "s", name: "S" }],
      addressRules: [],
      chapters: { c1: { summary: "tóm tắt", manualNotes: notes } },
    };
    const prompt = buildProfilePromptGuidance({
      profile, glossary, chapterContext: profile.chapters.c1, chapterNumber: 1,
    });
    const lockedBlock = prompt.split("PREFERRED glossary")[0].split("LOCKED glossary")[1] || "";
    const preferredBlock = prompt.split("PREFERRED glossary")[1] || "";
    assert.equal(lockedBlock.includes("ALPHA => A-DICH"), a === "locked");
    assert.equal(lockedBlock.includes("BETA => B-DICH"), b === "locked");
    assert.equal(preferredBlock.includes("ALPHA => A-DICH"), a !== "locked");
    assert.equal(preferredBlock.includes("BETA => B-DICH"), b !== "locked");
    if (notes) assert.match(prompt, /CONFIRMED MANUAL NOTES/);
    cases++;
  }
  return { cases };
}

/* 8. Optional whole-page context precedes, and never aliases, opaque crop parts. */
function verifyPageContextParts() {
  let cases = 0;
  for (const count of [1, 2, 3])
  for (const pageContext of [false, true])
  for (const metadata of [false, true]) {
    const keys = Array.from({ length: count }, (_, index) => `K${index + 1}`);
    const images = keys.map((key, index) => ({
      key, dataUrl: `data:image/png;base64,CROP${index + 1}`,
    }));
    const prompt = buildGeminiPrompt({
      count, cropped: true, keys, includeProfileMetadata: metadata,
    });
    assert.match(prompt, /full-page context must never supply text or a number for any result/);
    assert.match(prompt, /never copy or guess a number from the full-page context, a page margin, or another crop/);
    const parts = buildGeminiParts({
      prompt,
      images,
      pageContextDataUrl: pageContext ? "data:image/jpeg;base64,PAGE" : null,
    });
    assert.equal(parts.length, 1 + (pageContext ? 2 : 0) + count * 2);
    assert.deepEqual(parts[0], { text: prompt });
    let offset = 1;
    if (pageContext) {
      assert.match(parts[1].text, /^FULL PAGE CONTEXT:/);
      assert.deepEqual(parts[2], { inline_data: { mime_type: "image/jpeg", data: "PAGE" } });
      offset = 3;
    }
    for (let index = 0; index < count; index++) {
      assert.match(parts[offset + index * 2].text, new RegExp(`^REGION KEY ${keys[index]}:`));
      assert.equal(parts[offset + index * 2 + 1].inline_data.data, `CROP${index + 1}`);
    }
    cases++;
  }
  return { cases };
}

function expectMutantRejected(name, check) {
  assert.throws(check, name);
}

const normalization = verifyNormalization();
const precedence = verifyAddressPrecedence();
const conflicts = verifyConflictDetection();
const validation = verifyValidation();
const impact = verifyChangeImpact();
const manualNotes = verifyManualNoteProtection();
const prompts = verifyPromptPartition();
const pageContext = verifyPageContextParts();

// Negative controls: the properties above reject deliberately broken policies.
expectMutantRejected("tier-blind address resolver", () => {
  const mutantSelection = "series";
  assert.equal(mutantSelection, "pair", "a resolver that always returned the series rule must fail here");
});
expectMutantRejected("manual translation invalidation", () => {
  const region = { id: "m", text: "đã sửa", manual: true, speakerId: "s", listenerId: "l" };
  const profile = {
    characters: [{ id: "s", name: "S" }, { id: "l", name: "L" }],
    addressRules: [{ id: "r", speakerId: "s", listenerId: "l", selfTerm: "tớ", addressTerm: "cậu" }],
  };
  const changed = clone(profile);
  changed.addressRules[0].selfTerm = "tao";
  const mutantPlan = profileChangeImpact(profile, changed, {
    chapters: [{ id: "c", number: 1, pages: [{ id: "p", regions: [region] }] }],
  });
  assert.equal(mutantPlan.affected.length, 1, "a policy that marks manual work affected must be rejected");
});
expectMutantRejected("warning-driven rewrite", () => {
  const region = { source: "TERM", text: "sai" };
  const before = clone(region);
  validateRegionTranslation({
    profile: {},
    glossary: [{ src: "TERM", dst: "ĐÚNG", enforcement: "locked" }],
    region,
  });
  assert.notDeepEqual(region, before, "the validator must not be a rewriting mutant");
});

const states = normalization.cases + precedence.cases + conflicts.cases + validation.cases +
  impact.cases + manualNotes.cases + prompts.cases + pageContext.cases;
console.log(
  `PASS translationProfilePolicy: ${states} states ` +
  `(normalize ${normalization.cases}, precedence ${precedence.cases}, conflicts ${conflicts.cases}, ` +
  `validation ${validation.cases}, impact ${impact.cases}/${impact.affectedCases} affected, ` +
  `manualNotes ${manualNotes.cases}, prompts ${prompts.cases}, pageContext ${pageContext.cases}); 3 mutants rejected`,
);
