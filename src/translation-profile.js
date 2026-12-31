import { inferManualAddressRoles } from "./manual-address.js";
import { uiTextCanonical, uiTemplateCanonical, uiTextIn, uiTemplate } from "./ui-locale.js";

export const PROFILE_TEXT_TYPES = ["dialogue", "narration", "sign", "sfx"];

export const PROFILE_TEXT_TYPE_LABELS = {
  get dialogue() { return uiTextIn(null, "loi-thoai"); },
  get narration() { return uiTextIn(null, "dan-truyen"); },
  get sign() { return uiTextIn(null, "bien-chu-trong-canh"); },
  get sfx() { return uiTextIn(null, "tu-tuong-thanh"); },
};

export const STYLE_PRESETS = {
  get natural() { return uiTextIn(null, "tu-nhien-doi-thuong"); },
  get formal() { return uiTextIn(null, "trang-trong-chin-chu"); },
  get localized() { return uiTextIn(null, "viet-hoa-manh-giau-khau-ngu"); },
  get custom() { return uiTextIn(null, "tuy-chinh"); },
};

export const FORMALITY_LEVELS = {
  get casual() { return uiTextIn(null, "than-mat-khau-ngu"); },
  get neutral() { return uiTextIn(null, "trung-tinh"); },
  get formal() { return uiTextIn(null, "trang-trong"); },
};

export const FIDELITY_LEVELS = {
  get close() { return uiTextIn(null, "bam-sat-nghia-goc"); },
  get balanced() { return uiTextIn(null, "can-bang"); },
  get natural() { return uiTextIn(null, "uu-tien-tieng-viet-tu-nhien"); },
};

export const LOCALIZATION_LEVELS = {
  get low() { return uiTextIn(null, "it-viet-hoa"); },
  get medium() { return uiTextIn(null, "vua-phai"); },
  get high() { return uiTextIn(null, "viet-hoa-manh"); },
};

export const HONORIFIC_MODES = {
  get keep() { return uiTextIn(null, "giu-hau-to-nhat-san-kun-chan"); },
  get vietnamese() { return uiTextIn(null, "chuyen-thanh-cach-goi-viet"); },
  get omit() { return uiTextIn(null, "luoc-bo-khi-khong-can-thiet"); },
};

export const ADDRESS_GROUPS = {
  get peer() { return uiTextIn(null, "ban-cung-vai-cung-tuoi"); },
  get student() { return uiTextIn(null, "hoc-sinh"); },
  get adult() { return uiTextIn(null, "nguoi-lon"); },
  get teacher() { return uiTextIn(null, "giao-vien"); },
  get family() { return uiTextIn(null, "gia-dinh"); },
  get superior() { return uiTextIn(null, "cap-tren-dan-anh"); },
  get subordinate() { return uiTextIn(null, "cap-duoi-dan-em"); },
  get stranger() { return uiTextIn(null, "nguoi-la"); },
  get other() { return uiTextIn(null, "nhom-khac"); },
};

export const ENFORCEMENT_MODES = {
  get soft() { return uiTextIn(null, "uu-tien-2"); },
  get locked() { return uiTextIn(null, "khoa-cung-2"); },
};

export const POLITENESS_LEVELS = {
  get casual() { return uiTextIn(null, "than-mat"); },
  get neutral() { return uiTextIn(null, "trung-tinh-2"); },
  get formal() { return uiTextIn(null, "lich-su-2"); },
};

const STYLE_PRESET_IDS = new Set(Object.keys(STYLE_PRESETS));
const FORMALITY_IDS = new Set(Object.keys(FORMALITY_LEVELS));
const FIDELITY_IDS = new Set(Object.keys(FIDELITY_LEVELS));
const LOCALIZATION_IDS = new Set(Object.keys(LOCALIZATION_LEVELS));
const HONORIFIC_IDS = new Set(Object.keys(HONORIFIC_MODES));
const ADDRESS_GROUP_IDS = new Set(Object.keys(ADDRESS_GROUPS));
const ENFORCEMENT_IDS = new Set(Object.keys(ENFORCEMENT_MODES));
const POLITENESS_IDS = new Set(Object.keys(POLITENESS_LEVELS));

const asText = (value) => (typeof value === "string" ? value.trim() : "");
const asObject = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const pick = (value, allowed, fallback) => (allowed.has(value) ? value : fallback);
const uniqueId = (base, used, prefix) => {
  const root = asText(base) || prefix;
  let id = root;
  let n = 2;
  while (used.has(id)) id = `${root}-${n++}`;
  used.add(id);
  return id;
};

function normalizeNullableChapter(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function emptyTextTypeStyle(preset = "inherit") {
  return { preset, notes: "" };
}

export function defaultTranslationProfile() {
  return {
    version: 1,
    style: {
      preset: "natural",
      formality: "neutral",
      fidelity: "balanced",
      localization: "medium",
      honorifics: "keep",
      notes: "",
      textTypes: Object.fromEntries(PROFILE_TEXT_TYPES.map((type) => [type, emptyTextTypeStyle()])),
    },
    characters: [],
    addressRules: [],
    chapters: {},
  };
}

export function normalizeTranslationProfile(value) {
  const raw = asObject(value);
  const defaults = defaultTranslationProfile();
  const rawStyle = asObject(raw.style);
  const rawTypes = asObject(rawStyle.textTypes);
  const style = {
    preset: pick(rawStyle.preset, STYLE_PRESET_IDS, defaults.style.preset),
    formality: pick(rawStyle.formality, FORMALITY_IDS, defaults.style.formality),
    fidelity: pick(rawStyle.fidelity, FIDELITY_IDS, defaults.style.fidelity),
    localization: pick(rawStyle.localization, LOCALIZATION_IDS, defaults.style.localization),
    honorifics: pick(rawStyle.honorifics, HONORIFIC_IDS, defaults.style.honorifics),
    notes: asText(rawStyle.notes),
    textTypes: {},
  };
  for (const type of PROFILE_TEXT_TYPES) {
    const entry = asObject(rawTypes[type]);
    const preset = entry.preset === "inherit" || STYLE_PRESET_IDS.has(entry.preset) ? entry.preset : "inherit";
    style.textTypes[type] = emptyTextTypeStyle(preset);
    style.textTypes[type].notes = asText(entry.notes);
  }

  const characterIds = new Set();
  const characters = [];
  for (const item of Array.isArray(raw.characters) ? raw.characters : []) {
    const entry = asObject(item);
    const name = asText(entry.name);
    if (!name) continue;
    const id = uniqueId(entry.id, characterIds, `char-${characters.length + 1}`);
    const aliases = [...new Set((Array.isArray(entry.aliases) ? entry.aliases : [])
      .map(asText).filter(Boolean))];
    characters.push({
      id,
      name,
      aliases,
      ageGroup: asText(entry.ageGroup),
      gender: asText(entry.gender),
      role: asText(entry.role),
      socialGroup: pick(entry.socialGroup, ADDRESS_GROUP_IDS, ""),
      politeness: pick(entry.politeness, POLITENESS_IDS, "neutral"),
      dialect: asText(entry.dialect),
      notes: asText(entry.notes),
    });
  }

  const ruleIds = new Set();
  const addressRules = [];
  for (const item of Array.isArray(raw.addressRules) ? raw.addressRules : []) {
    const entry = asObject(item);
    const listenerId = asText(entry.listenerId);
    const selfTerm = asText(entry.selfTerm);
    const addressTerm = asText(entry.addressTerm);
    const listenerGroup = listenerId ? "" : pick(entry.listenerGroup, ADDRESS_GROUP_IDS, "");
    if (!asText(entry.speakerId) && !listenerId && !listenerGroup && !selfTerm && !addressTerm) continue;
    const id = uniqueId(entry.id, ruleIds, `rule-${addressRules.length + 1}`);
    addressRules.push({
      id,
      label: asText(entry.label),
      speakerId: asText(entry.speakerId),
      listenerId,
      listenerGroup,
      selfTerm,
      addressTerm,
      enforcement: pick(entry.enforcement, ENFORCEMENT_IDS, "soft"),
      startChapter: normalizeNullableChapter(entry.startChapter),
      endChapter: normalizeNullableChapter(entry.endChapter),
    });
  }

  const chapters = {};
  for (const [id, item] of Object.entries(asObject(raw.chapters))) {
    const chapterId = asText(id);
    if (!chapterId) continue;
    const entry = asObject(item);
    chapters[chapterId] = {
      summary: asText(entry.summary),
      castNotes: asText(entry.castNotes),
      manualNotes: asText(entry.manualNotes),
    };
  }

  return { version: 1, style, characters, addressRules, chapters };
}

export function normalizeGlossaryEntries(entries) {
  const result = [];
  for (const item of Array.isArray(entries) ? entries : []) {
    const entry = asObject(item);
    const src = asText(entry.src);
    const dst = asText(entry.dst);
    if (!src && !dst) continue;
    result.push({
      ...entry,
      src,
      dst,
      note: asText(entry.note),
      enforcement: entry.enforcement === "locked" ? "locked" : "soft",
    });
  }
  return result;
}

export function glossarySignature(entries) {
  return JSON.stringify(normalizeGlossaryEntries(entries)
    .map((entry) => [entry.src, entry.dst, entry.enforcement]));
}

export function styleSignature(profile) {
  return JSON.stringify(normalizeTranslationProfile(profile).style);
}

function chapterRules(profile, chapterNumber) {
  const normalized = normalizeTranslationProfile(profile);
  return normalized.addressRules.filter((rule) => ruleCoversChapter(rule, chapterNumber));
}

export function ruleCoversChapter(rule, chapterNumber) {
  const chapter = Number.isInteger(chapterNumber) && chapterNumber > 0 ? chapterNumber : null;
  if (rule.startChapter == null && rule.endChapter == null) return true;
  if (chapter == null) return false;
  if (rule.startChapter != null && chapter < rule.startChapter) return false;
  if (rule.endChapter != null && chapter > rule.endChapter) return false;
  return true;
}

function ruleSpecificity(rule) {
  if (rule.listenerId) return 4;
  if (rule.listenerGroup) return 3;
  if (rule.speakerId) return 2;
  return 1;
}

function ruleRangeWidth(rule) {
  if (rule.startChapter == null && rule.endChapter == null) return Number.MAX_SAFE_INTEGER;
  const start = rule.startChapter ?? 1;
  const end = rule.endChapter ?? Number.MAX_SAFE_INTEGER;
  return end - start + 1;
}

function ruleMatches(rule, { speakerId, listenerId, listenerGroup }) {
  if (rule.speakerId && rule.speakerId !== speakerId) return false;
  if (rule.listenerId && rule.listenerId !== listenerId) return false;
  if (!rule.listenerId && rule.listenerGroup) {
    if (!listenerGroup || rule.listenerGroup !== listenerGroup) return false;
  }
  return true;
}

export function characterById(profile, id) {
  return normalizeTranslationProfile(profile).characters.find((item) => item.id === id) || null;
}

export function activeAddressRules(profile, chapterNumber) {
  return chapterRules(profile, chapterNumber).sort((a, b) =>
    ruleSpecificity(b) - ruleSpecificity(a) ||
    ruleRangeWidth(a) - ruleRangeWidth(b) ||
    a.id.localeCompare(b.id));
}

export function resolveAddressRule(profile, {
  speakerId = "",
  listenerId = "",
  chapterNumber = null,
} = {}) {
  const normalized = normalizeTranslationProfile(profile);
  const listener = normalized.characters.find((item) => item.id === listenerId);
  const listenerGroup = listener?.socialGroup || "";
  const matches = activeAddressRules(normalized, chapterNumber)
    .filter((rule) => ruleMatches(rule, { speakerId, listenerId, listenerGroup }));
  if (!matches.length) return { rule: null, conflict: false, matches: [] };
  const bestSpecificity = Math.max(...matches.map(ruleSpecificity));
  const sameSpecificity = matches.filter((rule) => ruleSpecificity(rule) === bestSpecificity);
  const bestWidth = Math.min(...sameSpecificity.map(ruleRangeWidth));
  const winners = sameSpecificity.filter((rule) => ruleRangeWidth(rule) === bestWidth);
  return {
    rule: winners.length === 1 ? winners[0] : null,
    conflict: winners.length > 1,
    matches,
  };
}

function rangesOverlap(a, b) {
  const aStart = a.startChapter ?? 1;
  const aEnd = a.endChapter ?? Number.MAX_SAFE_INTEGER;
  const bStart = b.startChapter ?? 1;
  const bEnd = b.endChapter ?? Number.MAX_SAFE_INTEGER;
  return aStart <= bEnd && bStart <= aEnd;
}

export function profileValidationErrors(profile) {
  const normalized = normalizeTranslationProfile(profile);
  const errors = [];
  const characterIds = new Set(normalized.characters.map((item) => item.id));
  for (const rule of normalized.addressRules) {
    if (rule.startChapter != null && rule.endChapter != null && rule.startChapter > rule.endChapter) {
      errors.push(uiTemplateCanonical("quy-tac-0-chuong-bat-dau-lon-hon-chuong-ket-thuc", undefined, rule.label || rule.id));
    }
    if (rule.speakerId && !characterIds.has(rule.speakerId)) {
      errors.push(uiTemplateCanonical("quy-tac-0-khong-tim-thay-nguoi-noi", undefined, rule.label || rule.id));
    }
    if (rule.listenerId && !characterIds.has(rule.listenerId)) {
      errors.push(uiTemplateCanonical("quy-tac-0-khong-tim-thay-nguoi-nghe", undefined, rule.label || rule.id));
    }
    if (!rule.selfTerm && !rule.addressTerm) {
      errors.push(uiTemplateCanonical("quy-tac-0-can-it-nhat-mot-cach-tu-xung-hoac-goi-", undefined, rule.label || rule.id));
    }
    if (rule.enforcement === "locked" && (!rule.selfTerm || !rule.addressTerm)) {
      errors.push(uiTemplateCanonical("quy-tac-khoa-cung-0-can-du-ca-tu-xung-va-cach-go", undefined, rule.label || rule.id));
    }
  }
  for (let i = 0; i < normalized.addressRules.length; i++) {
    for (let j = i + 1; j < normalized.addressRules.length; j++) {
      const a = normalized.addressRules[i];
      const b = normalized.addressRules[j];
      if (ruleSpecificity(a) !== ruleSpecificity(b)) continue;
      if (ruleRangeWidth(a) !== ruleRangeWidth(b)) continue;
      if (!rangesOverlap(a, b)) continue;
      const sameTarget = a.speakerId === b.speakerId && a.listenerId === b.listenerId &&
        a.listenerGroup === b.listenerGroup;
      if (sameTarget) {
        errors.push(uiTemplateCanonical("hai-quy-tac-cung-pham-vi-dang-chong-lan-0-va-1", undefined, a.label || a.id, b.label || b.id));
      }
    }
  }
  return [...new Set(errors)];
}

function declaredTerms(value) {
  return asText(value).split(/[\/|,]/).map((item) => item.trim()).filter(Boolean);
}

function includesTerm(text, term) {
  return text.toLocaleLowerCase("vi").includes(term.toLocaleLowerCase("vi"));
}

export function validateRegionTranslation({
  profile,
  glossary = [],
  region,
  chapterNumber = null,
}) {
  const warnings = [];
  if (!region || region.style?.keep || !asText(region.text)) return warnings;
  const source = asText(region.source);
  const text = asText(region.text);
  for (const entry of normalizeGlossaryEntries(glossary)) {
    if (entry.enforcement !== "locked" || !entry.src || !entry.dst) continue;
    if (includesTerm(source, entry.src) && !includesTerm(text, entry.dst)) {
      warnings.push({
        code: "locked-glossary",
        ruleId: entry.src,
        message: uiTemplateCanonical("thuat-ngu-khoa-cung-0-phai-dung-1", undefined, entry.src, entry.dst),
      });
    }
  }
  const resolved = resolveAddressRule(profile, {
    speakerId: asText(region.speakerId),
    listenerId: asText(region.listenerId),
    chapterNumber,
  });
  if (resolved.conflict) {
    warnings.push({
      code: "address-conflict",
      ruleId: "",
      get message() { return uiTextIn(null, "nhieu-quy-tac-xung-ho-cung-do-cu-the-dang-chong-"); },
    });
  } else if (resolved.rule?.enforcement === "locked") {
    const allowedSelf = declaredTerms(resolved.rule.selfTerm);
    const allowedAddress = declaredTerms(resolved.rule.addressTerm);
    if (region.manual === true) {
      const inferred = inferManualAddressRoles({ source, text });
      const exact = (value) => value.normalize("NFC").toLocaleLowerCase("vi");
      for (const [role, allowed, label] of [
        ["self", allowedSelf, uiTextCanonical( "tu-xung")],
        ["listener", allowedAddress, uiTextCanonical( "goi-nguoi-nghe")],
      ]) {
        if (!allowed.length) continue;
        const { status, term } = inferred[role];
        if (status === "unverified") {
          warnings.push({
            code: `unverified-address-${role}`,
            ruleId: resolved.rule.id,
            message: uiTemplateCanonical("chua-xac-minh-cach-0-sau-khi-sua-ban-dich", undefined, label),
          });
        } else if (status === "explicit" && !allowed.some((value) => exact(value) === exact(term))) {
          warnings.push({
            code: `locked-address-${role}`,
            ruleId: resolved.rule.id,
            message: uiTemplateCanonical("cach-0-1-trai-quy-tac-khoa-cung-2", undefined, label, term, allowed.join(" / ")),
          });
        }
      }
    } else {
      const usedSelf = asText(region.appliedSelfTerm);
      const usedAddress = asText(region.appliedAddressTerm);
      if (usedSelf && !allowedSelf.some((term) => includesTerm(usedSelf, term))) {
        warnings.push({
          code: "locked-address-self",
          ruleId: resolved.rule.id,
          message: uiTemplateCanonical("cach-tu-xung-0-trai-quy-tac-khoa-cung-1", undefined, usedSelf, allowedSelf.join(" / ")),
        });
      }
      if (usedAddress && !allowedAddress.some((term) => includesTerm(usedAddress, term))) {
        warnings.push({
          code: "locked-address-listener",
          ruleId: resolved.rule.id,
          message: uiTemplateCanonical("cach-goi-0-trai-quy-tac-khoa-cung-1", undefined, usedAddress, allowedAddress.join(" / ")),
        });
      }
    }
  }
  const scope = {
    speakerId: asText(region.speakerId),
    listenerId: asText(region.listenerId),
    chapterNumber,
    resolvedRuleId: resolved.rule?.id || "",
    conflictRuleIds: resolved.conflict ? resolved.matches.map((item) => item.id).sort() : [],
  };
  return warnings.map((warning) => ({ ...warning, scope }));
}

export function profileWarningKey(warning) {
  const scope = asObject(warning?.scope);
  return JSON.stringify([
    asText(warning?.code),
    asText(warning?.ruleId),
    asText(warning?.message),
    asText(scope.speakerId),
    asText(scope.listenerId),
    scope.chapterNumber ?? null,
    asText(scope.resolvedRuleId),
    Array.isArray(scope.conflictRuleIds) ? scope.conflictRuleIds.map(asText) : [],
  ]);
}

function isUnverifiedAddressWarning(warning) {
  return warning?.code === "unverified-address-self" || warning?.code === "unverified-address-listener";
}

export function isProfileWarningExcepted(region, warning) {
  if (isUnverifiedAddressWarning(warning)) return false;
  const key = profileWarningKey(warning);
  return Array.isArray(region?.profileExceptions) &&
    region.profileExceptions.some((entry) => entry?.key === key);
}

export function activeProfileWarnings(region) {
  return (Array.isArray(region?.validationWarnings) ? region.validationWarnings : [])
    .filter((warning) => isUnverifiedAddressWarning(warning) ||
      (!region.reviewAccepted && !isProfileWarningExcepted(region, warning)));
}

export function actionableProfileWarnings(region) {
  return activeProfileWarnings(region).filter((warning) => !isUnverifiedAddressWarning(warning));
}

export function acceptProfileWarnings(region, warnings, at = new Date().toISOString()) {
  if (!region || !Array.isArray(warnings) || !warnings.length) return 0;
  const exceptions = Array.isArray(region.profileExceptions) ? region.profileExceptions.slice() : [];
  let added = 0;
  for (const warning of warnings) {
    if (isUnverifiedAddressWarning(warning)) continue;
    const key = profileWarningKey(warning);
    if (exceptions.some((entry) => entry?.key === key)) continue;
    exceptions.push({
      key,
      code: asText(warning.code),
      ruleId: asText(warning.ruleId),
      message: asText(warning.message),
      acceptedAt: at,
    });
    added++;
  }
  region.profileExceptions = exceptions;
  return added;
}

function characterReviewLabel(profile, id) {
  const character = profile.characters.find((item) => item.id === id);
  return character ? character.name : (id || uiTextIn(null, "chua-gan-2"));
}

export function groupProfileWarnings({ chapters = [], profile } = {}) {
  const normalized = normalizeTranslationProfile(profile);
  const groups = new Map();
  for (const [chapterIndex, chapter] of (Array.isArray(chapters) ? chapters : []).entries()) {
    const chapterNumber = Number.isInteger(chapter?.number) ? chapter.number : chapterIndex + 1;
    for (const page of Array.isArray(chapter?.pages) ? chapter.pages : []) {
      if (page?.pending) continue;
      for (const region of Array.isArray(page?.regions) ? page.regions : []) {
        const warnings = actionableProfileWarnings(region);
        if (!warnings.length) continue;
        const speakerId = asText(region.speakerId);
        const listenerId = asText(region.listenerId);
        const resolved = resolveAddressRule(normalized, { speakerId, listenerId, chapterNumber });
        const rule = resolved.rule;
        const arcKey = rule
          ? [rule.startChapter ?? 1, rule.endChapter ?? "end", rule.id]
          : ["chapter", chapterNumber];
        const pairKey = JSON.stringify([speakerId, listenerId]);
        const groupKey = JSON.stringify([speakerId, listenerId, arcKey]);
        let group = groups.get(groupKey);
        if (!group) {
          const arcLabel = rule
            ? uiTemplate("chuong-0-1", undefined, rule.startChapter ?? 1, rule.endChapter ?? "∞")
            : uiTemplate("chuong-0-5", undefined, chapterNumber);
          group = {
            key: groupKey,
            pairKey,
            pairLabel: `${characterReviewLabel(normalized, speakerId)} → ${characterReviewLabel(normalized, listenerId)}`,
            arcKey,
            arcLabel,
            rule: rule ? {
              id: rule.id,
              label: rule.label,
              selfTerm: rule.selfTerm,
              addressTerm: rule.addressTerm,
              enforcement: rule.enforcement,
              startChapter: rule.startChapter,
              endChapter: rule.endChapter,
            } : resolved.conflict ? { conflict: true, matchIds: resolved.matches.map((item) => item.id) } : null,
            items: [],
          };
          groups.set(groupKey, group);
        }
        for (const warning of warnings) {
          group.items.push({
            key: profileWarningKey(warning),
            warning,
            chapterNumber,
            chapterId: chapter.id,
            chapterTitle: chapter.title || "",
            pageId: page.id,
            regionId: region.id,
            region,
          });
        }
      }
    }
  }
  return [...groups.values()];
}

export function acceptProfileWarningGroup(group, at = new Date().toISOString()) {
  if (!Array.isArray(group?.items)) return 0;
  let added = 0;
  for (const item of group.items) {
    if (!item?.region || !item.warning) continue;
    added += acceptProfileWarnings(item.region, [item.warning], at);
  }
  return added;
}

function resolveCharacterReference(profile, value) {
  const ref = asText(value).toLocaleLowerCase("vi");
  if (!ref) return "";
  for (const character of profile.characters) {
    if (character.id.toLocaleLowerCase("vi") === ref) return character.id;
    if (character.name.toLocaleLowerCase("vi") === ref) return character.id;
    if (character.aliases.some((alias) => alias.toLocaleLowerCase("vi") === ref)) return character.id;
  }
  return "";
}

export function normalizeProfileMetadata(raw, profile) {
  const normalized = normalizeTranslationProfile(profile);
  const entry = asObject(raw);
  return {
    speakerId: resolveCharacterReference(normalized, entry.speakerId ?? entry.speaker),
    listenerId: resolveCharacterReference(normalized, entry.listenerId ?? entry.listener),
    appliedSelfTerm: asText(entry.selfTerm ?? entry.self),
    appliedAddressTerm: asText(entry.addressTerm ?? entry.address),
  };
}

function ruleSignature(profile, speakerId, listenerId, chapterNumber) {
  const resolved = resolveAddressRule(profile, { speakerId, listenerId, chapterNumber });
  if (resolved.conflict) return "conflict";
  const rule = resolved.rule;
  return rule ? JSON.stringify([
    rule.id, rule.selfTerm, rule.addressTerm, rule.enforcement,
    rule.startChapter, rule.endChapter,
  ]) : "none";
}

export function profileChangeImpact(oldProfile, newProfile, {
  chapters = [],
  oldGlossary = [],
  newGlossary = [],
} = {}) {
  const before = normalizeTranslationProfile(oldProfile);
  const after = normalizeTranslationProfile(newProfile);
  const styleChanged = styleSignature(before) !== styleSignature(after);
  const glossaryChanged = glossarySignature(oldGlossary) !== glossarySignature(newGlossary);
  const affected = [];
  let manualPreserved = 0;
  for (let chapterIndex = 0; chapterIndex < (Array.isArray(chapters) ? chapters.length : 0); chapterIndex++) {
    const chapter = chapters[chapterIndex];
    const chapterNumber = Number.isInteger(chapter?.number) ? chapter.number : chapterIndex + 1;
    for (const page of Array.isArray(chapter?.pages) ? chapter.pages : []) {
      for (const region of Array.isArray(page?.regions) ? page.regions : []) {
        if (region?.style?.keep || !asText(region?.text)) continue;
        const addressChanged = ruleSignature(before, region.speakerId || "", region.listenerId || "", chapterNumber) !==
          ruleSignature(after, region.speakerId || "", region.listenerId || "", chapterNumber);
        if (!styleChanged && !glossaryChanged && !addressChanged) continue;
        if (region.manual) {
          manualPreserved++;
          continue;
        }
        affected.push({
          region,
          chapterId: chapter.id,
          pageId: page.id,
          regionId: region.id,
          reason: styleChanged ? "style" : glossaryChanged ? "glossary" : "address",
        });
      }
    }
  }
  return { affected, manualPreserved };
}

export function markProfileStale(plan, now = new Date().toISOString()) {
  for (const item of plan?.affected || []) {
    const region = item.region;
    if (!region || region.manual || region.style?.keep || !asText(region.text)) continue;
    region.profileStale = true;
    region.profileStaleAt = now;
    region.profileStaleReason = item.reason;
    region.reviewAccepted = false;
  }
  return plan?.affected?.length || 0;
}

export function mergeProfileDraft(base, patch, { chapterId = "" } = {}) {
  const current = normalizeTranslationProfile(base);
  const incoming = asObject(patch);
  const incomingStyle = asObject(incoming.style);
  const incomingTypes = asObject(incomingStyle.textTypes);
  const textTypes = {};
  for (const type of PROFILE_TEXT_TYPES) {
    textTypes[type] = {
      ...current.style.textTypes[type],
      ...asObject(incomingTypes[type]),
    };
  }
  const style = incoming.style
    ? { ...current.style, ...incomingStyle, textTypes }
    : current.style;
  const chapters = { ...current.chapters };
  for (const [id, value] of Object.entries(asObject(incoming.chapters))) {
    chapters[id] = { ...(chapters[id] || {}), ...asObject(value) };
  }
  if (chapterId && incoming.chapter) {
    chapters[chapterId] = { ...(chapters[chapterId] || {}), ...asObject(incoming.chapter) };
  }
  return normalizeTranslationProfile({
    ...current,
    ...incoming,
    style,
    chapters,
    characters: Array.isArray(incoming.characters) ? incoming.characters : current.characters,
    addressRules: Array.isArray(incoming.addressRules) ? incoming.addressRules : current.addressRules,
  });
}

export function profileDiffSummary(before, after) {
  const a = normalizeTranslationProfile(before);
  const b = normalizeTranslationProfile(after);
  const parts = [];
  if (styleSignature(a) !== styleSignature(b)) parts.push(uiTextIn(null, "van-phong-2"));
  if (a.characters.length !== b.characters.length) {
    parts.push(uiTemplate("nhan-vat-0-1", undefined, a.characters.length, b.characters.length));
  } else if (JSON.stringify(a.characters) !== JSON.stringify(b.characters)) {
    parts.push(uiTextIn(null, "ho-so-nhan-vat"));
  }
  if (a.addressRules.length !== b.addressRules.length) {
    parts.push(uiTemplate("quy-tac-xung-ho-0-1", undefined, a.addressRules.length, b.addressRules.length));
  } else if (JSON.stringify(a.addressRules) !== JSON.stringify(b.addressRules)) {
    parts.push(uiTextIn(null, "quy-tac-xung-ho"));
  }
  if (JSON.stringify(a.chapters) !== JSON.stringify(b.chapters)) parts.push(uiTextIn(null, "ngu-canh-chuong-2"));
  return parts.length ? uiTemplate("thay-doi-0", undefined, parts.join(", ")) : uiTextIn(null, "khong-co-thay-doi");
}

export function preserveManualChapterNotes(previous, proposed) {
  const base = normalizeTranslationProfile(previous);
  const next = normalizeTranslationProfile(proposed);
  for (const [id, entry] of Object.entries(base.chapters)) {
    if (!entry.manualNotes) continue;
    next.chapters[id] = { ...(next.chapters[id] || {}), manualNotes: entry.manualNotes };
  }
  return next;
}

export function buildProfilePromptGuidance({
  profile,
  glossary = [],
  chapterContext = null,
  chapterNumber = null,
} = {}) {
  const normalized = normalizeTranslationProfile(profile);
  const style = normalized.style;
  const lines = [];
  lines.push("TRANSLATION PROFILE — follow these project instructions after explicit per-bubble instructions:");
  lines.push(
    `Series style: ${STYLE_PRESETS[style.preset]}; formality=${FORMALITY_LEVELS[style.formality]}; ` +
    `fidelity=${FIDELITY_LEVELS[style.fidelity]}; localization=${LOCALIZATION_LEVELS[style.localization]}; ` +
    `honorifics=${HONORIFIC_MODES[style.honorifics]}.`,
  );
  if (style.notes) lines.push(`Series style notes: ${style.notes}`);
  for (const type of PROFILE_TEXT_TYPES) {
    const item = style.textTypes[type];
    if (item.preset === "inherit" && !item.notes) continue;
    lines.push(
      `${PROFILE_TEXT_TYPE_LABELS[type]}: ` +
      `${item.preset === "inherit" ? "inherit series style" : STYLE_PRESETS[item.preset]}` +
      `${item.notes ? `; notes: ${item.notes}` : ""}.`,
    );
  }
  if (normalized.characters.length) {
    lines.push("Characters (use the exact id in speaker/listener JSON fields):");
    for (const character of normalized.characters) {
      const attrs = [
        character.aliases.length ? `aliases=${character.aliases.join("|")}` : "",
        character.ageGroup ? `age=${character.ageGroup}` : "",
        character.gender ? `gender=${character.gender}` : "",
        character.role ? `role=${character.role}` : "",
        character.socialGroup ? `group=${character.socialGroup}` : "",
        `politeness=${character.politeness}`,
        character.dialect ? `dialect=${character.dialect}` : "",
        character.notes ? `notes=${character.notes}` : "",
      ].filter(Boolean);
      lines.push(`- ${character.id} = ${character.name} (${attrs.join("; ")}).`);
    }
  }
  const rules = activeAddressRules(normalized, chapterNumber);
  if (rules.length) {
    lines.push(
      "Active address rules, highest priority first. Precedence is exact listener pair > listener group > " +
      "character default > series default; within the same level a narrower chapter range wins:",
    );
    for (const rule of rules) {
      const target = rule.listenerId
        ? `listener=${rule.listenerId}`
        : rule.listenerGroup
          ? `listenerGroup=${rule.listenerGroup}`
          : "listener=any";
      const range = rule.startChapter != null || rule.endChapter != null
        ? ` chapters=${rule.startChapter ?? 1}-${rule.endChapter ?? "end"}`
        : "";
      lines.push(
        `- ${rule.enforcement.toUpperCase()} ${rule.label ? `[${rule.label}] ` : ""}` +
        `speaker=${rule.speakerId || "any"} ${target}${range}: self=${rule.selfTerm || "unspecified"}, ` +
        `address=${rule.addressTerm || "unspecified"}.`,
      );
    }
    lines.push("Locked address rules constrain the pronoun system whenever pronouns are explicit. Natural pro-drop is allowed; never force pronouns into every sentence.");
  }
  const context = asObject(chapterContext);
  if (context.manualNotes || context.summary || context.castNotes) {
    lines.push("Chapter context:");
    if (context.summary) lines.push(`- AI/context summary: ${context.summary}`);
    if (context.castNotes) lines.push(`- Cast/context notes: ${context.castNotes}`);
    if (context.manualNotes) lines.push(`- CONFIRMED MANUAL NOTES (override the draft fields above): ${context.manualNotes}`);
  }
  const terms = normalizeGlossaryEntries(glossary).filter((entry) => entry.src && entry.dst);
  const locked = terms.filter((entry) => entry.enforcement === "locked");
  const soft = terms.filter((entry) => entry.enforcement !== "locked");
  if (locked.length) {
    lines.push("LOCKED glossary — the destination text MUST appear whenever the source term appears:");
    for (const entry of locked) lines.push(`- ${entry.src} => ${entry.dst}`);
  }
  if (soft.length) {
    lines.push("PREFERRED glossary — prefer the suggested wording, adapting grammar naturally:");
    for (const entry of soft) lines.push(`- ${entry.src} => ${entry.dst}`);
  }
  return lines.join("\n");
}

export function buildProfileMetadataInstructions() {
  return [
    "Additionally return these per-entry fields: speaker, listener, self, address.",
    "speaker and listener must be exact character ids from the profile when identifiable, otherwise empty strings.",
    "self is the Vietnamese self-reference actually used; address is the Vietnamese term used for the listener; either may be empty for pro-drop.",
  ].join(" ");
}

export function buildProfileAssistantPrompt({
  profile,
  instruction = "",
  chapterId = "",
  chapterLabel = "",
  samples = [],
  mode = "profile",
} = {}) {
  const normalized = normalizeTranslationProfile(profile);
  const baseRules = [
    "You edit a structured Vietnamese manga translation profile.",
    "Return ONLY one minified JSON object, no markdown, using this complete schema:",
    '{"version":1,"style":{"preset":"natural|formal|localized|custom","formality":"casual|neutral|formal","fidelity":"close|balanced|natural","localization":"low|medium|high","honorifics":"keep|vietnamese|omit","notes":"","textTypes":{"dialogue":{"preset":"inherit|natural|formal|localized","notes":""},"narration":{"preset":"inherit|natural|formal|localized","notes":""},"sign":{"preset":"inherit|natural|formal|localized","notes":""},"sfx":{"preset":"inherit|natural|formal|localized","notes":""}}},"characters":[{"id":"","name":"","aliases":[],"ageGroup":"","gender":"","role":"","socialGroup":"peer|student|adult|teacher|family|superior|subordinate|stranger|other|","politeness":"casual|neutral|formal","dialect":"","notes":""}],"addressRules":[{"id":"","label":"","speakerId":"","listenerId":"","listenerGroup":"","selfTerm":"","addressTerm":"","enforcement":"soft|locked","startChapter":null,"endChapter":null}],"chapters":{}}',
    "Keep existing fields unless the user instruction or evidence requires a change.",
    "Only propose the profile draft; never claim that it has been applied.",
    "Use stable character ids and reference those ids in rules. A locked rule needs both selfTerm and addressTerm.",
  ];
  if (mode === "chapter") {
    baseRules.push(
      "Focus on the chapters object for the target chapter. Put observations into summary/castNotes and preserve manualNotes exactly.",
      "manualNotes are user-confirmed and must not be rewritten.",
    );
  }
  return [
    ...baseRules,
    chapterId ? `Target chapter id: ${chapterId}${chapterLabel ? ` (${chapterLabel})` : ""}.` : "",
    `Current profile:\n${JSON.stringify(normalized)}`,
    instruction ? `User instruction:\n${instruction}` : "",
    samples.length ? `Observed project text (use only as evidence):\n${samples.join("\n---\n")}` : "",
  ].filter(Boolean).join("\n\n");
}
