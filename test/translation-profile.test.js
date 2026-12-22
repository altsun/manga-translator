import assert from "node:assert/strict";
import test from "node:test";
import {
  buildProfileAssistantPrompt,
  buildProfileMetadataInstructions,
  buildProfilePromptGuidance,
  acceptProfileWarningGroup,
  activeProfileWarnings,
  defaultTranslationProfile,
  glossarySignature,
  groupProfileWarnings,
  markProfileStale,
  mergeProfileDraft,
  normalizeProfileMetadata,
  normalizeTranslationProfile,
  preserveManualChapterNotes,
  profileChangeImpact,
  profileDiffSummary,
  profileValidationErrors,
  profileWarningKey,
  resolveAddressRule,
  validateRegionTranslation,
} from "../src/translation-profile.js";

const characters = [
  { id: "hung", name: "Hùng", aliases: ["H"], socialGroup: "peer", role: "học sinh" },
  { id: "lan", name: "Lan", socialGroup: "peer", role: "học sinh" },
  { id: "co", name: "Cô Mai", socialGroup: "teacher", role: "giáo viên" },
];

const rule = (extra = {}) => ({
  id: "r", speakerId: "hung", listenerId: "lan", listenerGroup: "",
  selfTerm: "tớ", addressTerm: "cậu", enforcement: "soft",
  startChapter: null, endChapter: null, ...extra,
});

test("profile normalization is idempotent and fills safe defaults", () => {
  const raw = {
    style: { preset: "bogus", formality: "formal", textTypes: { dialogue: { preset: "localized" } } },
    characters: [
      { name: "A", id: "same", aliases: [" X ", "X", ""] },
      { name: "B", id: "same" },
      { name: "" },
    ],
    addressRules: [
      { speakerId: "same", listenerId: "same-2", listenerGroup: "teacher", selfTerm: "tôi", addressTerm: "bạn" },
      {},
    ],
    chapters: { c1: { summary: " Tóm tắt ", manualNotes: " Chắc chắn " } },
  };
  const normalized = normalizeTranslationProfile(raw);
  assert.equal(normalized.style.preset, defaultTranslationProfile().style.preset);
  assert.equal(normalized.style.formality, "formal");
  assert.equal(normalized.style.textTypes.dialogue.preset, "localized");
  assert.deepEqual(normalized.characters.map((item) => item.id), ["same", "same-2"]);
  assert.deepEqual(normalized.characters[0].aliases, ["X"]);
  assert.equal(normalized.addressRules.length, 1);
  assert.equal(normalized.addressRules[0].enforcement, "soft");
  assert.equal(normalized.addressRules[0].listenerGroup, "", "exact listener clears the group fallback");
  assert.equal(normalized.chapters.c1.summary, "Tóm tắt");
  assert.deepEqual(normalizeTranslationProfile(normalized), normalized);
});

test("address resolution follows pair, listener group, character and series precedence", () => {
  const profile = {
    characters,
    addressRules: [
      rule({ id: "series", speakerId: "", listenerId: "", selfTerm: "tôi", addressTerm: "bạn" }),
      rule({ id: "peer", listenerId: "", listenerGroup: "peer", selfTerm: "tớ", addressTerm: "cậu" }),
      rule({ id: "pair", selfTerm: "mình", addressTerm: "cậu", enforcement: "locked" }),
      rule({ id: "hung-default", listenerId: "", listenerGroup: "", selfTerm: "ta", addressTerm: "ngươi" }),
    ],
  };
  assert.equal(resolveAddressRule(profile, { speakerId: "hung", listenerId: "lan" }).rule.id, "pair");
  assert.equal(resolveAddressRule(profile, { speakerId: "hung", listenerId: "co" }).rule.id, "hung-default",
    "a character default is more specific than the series default");
  assert.equal(resolveAddressRule(profile, { speakerId: "lan", listenerId: "hung" }).rule.id, "series");
  const noExact = {
    characters: [
      { id: "s", name: "S", socialGroup: "peer" },
      { id: "l", name: "L", socialGroup: "teacher" },
    ],
    addressRules: [
      rule({ id: "series", speakerId: "", listenerId: "", selfTerm: "tôi", addressTerm: "bạn" }),
      rule({ id: "group", speakerId: "s", listenerId: "", listenerGroup: "teacher", selfTerm: "em", addressTerm: "cô" }),
      rule({ id: "speaker", speakerId: "s", listenerId: "", listenerGroup: "", selfTerm: "mình", addressTerm: "bạn" }),
    ],
  };
  assert.equal(resolveAddressRule(noExact, { speakerId: "s", listenerId: "l" }).rule.id, "group");
  assert.equal(resolveAddressRule(noExact, { speakerId: "l", listenerId: "s" }).rule.id, "series");
});

test("chapter-scoped relationship phases use the narrowest active rule and reject duplicates", () => {
  const profile = {
    characters,
    addressRules: [
      rule({ id: "base", selfTerm: "tớ", addressTerm: "cậu" }),
      rule({ id: "wide", selfTerm: "tao", addressTerm: "mày", startChapter: 4, endChapter: 10, enforcement: "locked" }),
      rule({ id: "narrow", selfTerm: "mình", addressTerm: "bạn", startChapter: 5, endChapter: 7, enforcement: "locked" }),
    ],
  };
  assert.equal(resolveAddressRule(profile, { speakerId: "hung", listenerId: "lan", chapterNumber: 3 }).rule.id, "base");
  assert.equal(resolveAddressRule(profile, { speakerId: "hung", listenerId: "lan", chapterNumber: 4 }).rule.id, "wide");
  assert.equal(resolveAddressRule(profile, { speakerId: "hung", listenerId: "lan", chapterNumber: 6 }).rule.id, "narrow");
  assert.equal(resolveAddressRule(profile, { speakerId: "hung", listenerId: "lan", chapterNumber: 9 }).rule.id, "wide");
  assert.equal(resolveAddressRule(profile, { speakerId: "hung", listenerId: "lan", chapterNumber: 11 }).rule.id, "base");
  assert.deepEqual(profileValidationErrors(profile), []);

  const duplicate = {
    characters,
    addressRules: [
      rule({ id: "one", startChapter: 5, endChapter: 7 }),
      rule({ id: "two", startChapter: 5, endChapter: 7, selfTerm: "tao", addressTerm: "mày" }),
    ],
  };
  assert.ok(profileValidationErrors(duplicate).some((error) => error.includes("chồng lấn")));
  const resolved = resolveAddressRule(duplicate, { speakerId: "hung", listenerId: "lan", chapterNumber: 6 });
  assert.equal(resolved.rule, null);
  assert.equal(resolved.conflict, true);
});

test("locked glossary and locked address rules produce warnings without rewriting text", () => {
  const glossary = [
    { src: "先輩", dst: "tiền bối", enforcement: "locked" },
    { src: "学校", dst: "trường", enforcement: "soft" },
  ];
  const profile = {
    characters,
    addressRules: [rule({ id: "locked", enforcement: "locked", selfTerm: "tớ/cậu", addressTerm: "cậu/bạn" })],
    chapters: {},
  };
  const region = {
    source: "先輩は学校へ", text: "Mày đến trường", speakerId: "hung", listenerId: "lan",
    appliedSelfTerm: "mày", appliedAddressTerm: "cậu",
  };
  const before = structuredClone(region);
  const warnings = validateRegionTranslation({ profile, glossary, region, chapterNumber: 1 });
  assert.deepEqual(warnings.map((warning) => warning.code), ["locked-glossary", "locked-address-self"]);
  assert.deepEqual(region, before, "validation reports warnings only and never mutates or rewrites text");
  assert.equal(validateRegionTranslation({
    profile, glossary, chapterNumber: 1,
    region: { source: "先輩は学校へ", text: "Tiền bối ơi", speakerId: "hung", listenerId: "lan" },
  }).length, 0, "pro-drop with no explicit pronoun metadata is allowed");
  assert.equal(validateRegionTranslation({
    profile, glossary, chapterNumber: 1,
    region: {
      source: "先輩", text: "Tiền bối ơi", speakerId: "hung", listenerId: "lan",
      appliedSelfTerm: "tớ", appliedAddressTerm: "cậu",
    },
  }).length, 0);
});

test("dialogue warnings group by pair/arc and explicit exceptions survive round trips", () => {
  const glossary = [{ src: "先輩", dst: "tiền bối", enforcement: "locked" }];
  const profile = {
    characters,
    addressRules: [rule({
      id: "locked", label: "Hùng gọi Lan", enforcement: "locked",
      selfTerm: "tớ", addressTerm: "cậu", startChapter: 1, endChapter: 4,
    })],
    chapters: {},
  };
  const region = {
    id: "r1", source: "先輩", text: "Mày ơi", speakerId: "hung", listenerId: "lan",
    appliedSelfTerm: "mày", appliedAddressTerm: "cậu",
  };
  region.validationWarnings = validateRegionTranslation({
    profile, glossary, region, chapterNumber: 2,
  });
  assert.equal(region.validationWarnings.length, 2);
  const chapters = [{
    id: "c1", number: 2, title: "Chương 2",
    pages: [{ id: "p1", regions: [region] }],
  }];
  const groups = groupProfileWarnings({ chapters, profile });
  assert.equal(groups.length, 1);
  assert.match(groups[0].pairLabel, /Hùng.*Lan/);
  assert.match(groups[0].arcLabel, /1.*4/);
  assert.equal(groups[0].rule.label, "Hùng gọi Lan");
  assert.equal(groups[0].items.length, 2);
  assert.equal(acceptProfileWarningGroup(groups[0], "2026-12-22T00:00:00.000Z"), 2);
  assert.equal(region.profileExceptions.length, 2);
  assert.equal(activeProfileWarnings(region).length, 0);
  assert.notEqual(
    profileWarningKey(region.validationWarnings[0]),
    profileWarningKey({ ...region.validationWarnings[0],
      scope: { ...region.validationWarnings[0].scope, listenerId: "co" } }),
    "an exception key includes the reviewed pair scope",
  );
  const roundTrip = JSON.parse(JSON.stringify(chapters));
  assert.equal(activeProfileWarnings(roundTrip[0].pages[0].regions[0]).length, 0);
  assert.equal(groupProfileWarnings({ chapters: roundTrip, profile }).length, 0);
});

test("assistant metadata resolves ids, names and aliases while roster metadata stays opaque", () => {
  const profile = { characters };
  assert.deepEqual(normalizeProfileMetadata({
    speaker: "H", listener: "Lan", self: "tớ", address: "cậu",
  }, profile), {
    speakerId: "hung", listenerId: "lan", appliedSelfTerm: "tớ", appliedAddressTerm: "cậu",
  });
  assert.deepEqual(normalizeProfileMetadata({ speaker: "unknown", listener: "" }, profile), {
    speakerId: "", listenerId: "", appliedSelfTerm: "", appliedAddressTerm: "",
  });
});

test("draft changes preserve manual chapter notes and report a concise diff", () => {
  const base = normalizeTranslationProfile({
    chapters: { c1: { summary: "nháp", manualNotes: "Đã xác nhận" } },
  });
  const merged = preserveManualChapterNotes(base, mergeProfileDraft(base, {
    characters: [{ id: "a", name: "A" }],
    chapters: { c1: { summary: "AI sửa", manualNotes: "AI định ghi đè" } },
  }, { chapterId: "c1" }));
  assert.equal(merged.chapters.c1.summary, "AI sửa");
  assert.equal(merged.chapters.c1.manualNotes, "Đã xác nhận");
  assert.match(profileDiffSummary(base, merged), /nhân vật 0 → 1/);
  const prompt = buildProfileAssistantPrompt({ profile: merged, chapterId: "c1", mode: "chapter" });
  assert.match(prompt, /manualNotes are user-confirmed/);
  assert.match(prompt, /Return ONLY one minified JSON object/);
});

test("profile changes mark only affected non-manual translations stale", () => {
  const before = normalizeTranslationProfile({ characters, addressRules: [rule()] });
  const after = normalizeTranslationProfile({
    characters, addressRules: [rule({ selfTerm: "tao", addressTerm: "mày" })],
  });
  const manualRegion = {
    id: "manual", text: "Bản tự sửa", manual: true, speakerId: "hung", listenerId: "lan",
  };
  const aiRegion = {
    id: "ai", text: "Bản AI", speakerId: "hung", listenerId: "lan",
  };
  const unrelatedRegion = {
    id: "other", text: "Bản khác", speakerId: "co", listenerId: "lan",
  };
  const chapters = [{
    id: "c1", number: 1, pages: [{ id: "p1", regions: [manualRegion, aiRegion, unrelatedRegion] }],
  }];
  const plan = profileChangeImpact(before, after, { chapters, oldGlossary: [], newGlossary: [] });
  assert.deepEqual(plan.affected.map((item) => item.regionId), ["ai"]);
  assert.equal(plan.manualPreserved, 1);
  assert.equal(markProfileStale(plan, "now"), 1);
  assert.equal(manualRegion.profileStale, undefined);
  assert.equal(aiRegion.profileStale, true);
  assert.equal(aiRegion.profileStaleAt, "now");
  assert.equal(unrelatedRegion.profileStale, undefined);

  const glossaryPlan = profileChangeImpact(before, before, {
    chapters,
    oldGlossary: [{ src: "a", dst: "b", enforcement: "soft" }],
    newGlossary: [{ src: "a", dst: "c", enforcement: "soft" }],
  });
  assert.deepEqual(glossaryPlan.affected.map((item) => item.regionId), ["ai", "other"]);
  assert.notEqual(
    glossarySignature([{ src: "a", dst: "b", enforcement: "soft" }]),
    glossarySignature([{ src: "a", dst: "b", enforcement: "locked" }]),
  );
});

test("profile prompt separates hard and soft guidance and exposes rule precedence", () => {
  const profile = {
    characters,
    addressRules: [
      rule({ id: "base", selfTerm: "tớ", addressTerm: "cậu" }),
      rule({ id: "locked", enforcement: "locked", startChapter: 5, endChapter: 7 }),
    ],
    chapters: { c1: { summary: "Tóm tắt AI", manualNotes: "Lan đang giận" } },
  };
  const prompt = buildProfilePromptGuidance({
    profile,
    chapterNumber: 6,
    chapterContext: profile.chapters.c1,
    glossary: [
      { src: "A", dst: "Á", enforcement: "locked" },
      { src: "B", dst: "Bê", enforcement: "soft" },
    ],
  });
  assert.match(prompt, /exact listener pair > listener group/);
  assert.match(prompt, /LOCKED glossary/);
  assert.match(prompt, /A => Á/);
  assert.match(prompt, /PREFERRED glossary/);
  assert.match(prompt, /CONFIRMED MANUAL NOTES/);
  assert.match(prompt, /Lan đang giận/);
  assert.match(buildProfileMetadataInstructions(), /pro-drop/);
});
