#!/usr/bin/env node
globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
/**
 * Exhaustive finite model for the export-time translation-profile review gate.
 *
 * The checker executes the production gate helpers extracted from src/main.js
 * against independent selection and confirmation oracles. It does not execute
 * the browser dialog or IndexedDB scheduler; those callbacks are explicit
 * model inputs, and the export-handler call order is checked separately.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { keepOriginalEnabled } from "../../src/page-policy.js";
import { activeProfileWarnings, profileWarningKey } from "../../src/translation-profile.js";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const gateStart = main.indexOf("function pendingProfileReviewRegions(");
const gateEnd = main.indexOf("async function exportPng(", gateStart);
assert.ok(gateStart >= 0 && gateEnd > gateStart, "the production export-review gate slice must exist");
const productionGate = main.slice(gateStart, gateEnd);

function buildGate(source, decision) {
  const calls = { confirm: [], persist: 0 };
  const api = new Function("keepOriginalEnabled", "activeProfileWarnings", "confirm", "schedulePersist",
    source + "\nreturn { pendingProfileReviewRegions, confirmProfileReviewForExport };")(
    keepOriginalEnabled,
    activeProfileWarnings,
    (message) => {
      calls.confirm.push(message);
      return decision;
    },
    () => { calls.persist++; },
  );
  return { ...api, calls };
}

function expectedPending(page, region, warnings, stale) {
  const pageEligible = !page.pending && keepOriginalEnabled(page) === false;
  const regionEligible = !region.style?.keep && (region.text || "").trim().length > 0;
  return pageEligible && regionEligible && !region.reviewAccepted &&
    (warnings.length > 0 || stale === true);
}

function verifyGate(source = productionGate) {
  const keepValues = [false, true, "true", 1, null];
  let selections = 0;
  let confirmations = 0;
  let pendingWitnesses = 0;
  let acceptedWitnesses = 0;
  let cancelledWitnesses = 0;

  for (const rawKeep of keepValues)
  for (const pagePending of [false, true])
  for (const regionKeep of [false, true])
  for (const text of ["", "   ", "bản dịch"])
  for (const warnings of [[], [{ code: "locked-glossary" }]])
  for (const stale of [false, true])
  for (const reviewAccepted of [false, true]) {
    const makePage = () => ({
      keepOriginal: rawKeep,
      pending: pagePending,
      regions: [{
        id: "r",
        text,
        style: { keep: regionKeep },
        validationWarnings: structuredClone(warnings),
        profileStale: stale,
        reviewAccepted,
      }],
    });
    const page = makePage();
    const region = page.regions[0];
    const before = structuredClone(page);
    const shouldBePending = expectedPending(page, region, warnings, stale);
    const chapters = [{ pages: [page] }];
    selections++;

    for (const decision of [false, true]) {
      const gate = buildGate(source, decision);
      const workingChapters = structuredClone(chapters);
      const workingRegion = workingChapters[0].pages[0].regions[0];
      const selected = gate.pendingProfileReviewRegions(workingChapters);
      assert.equal(selected.length, shouldBePending ? 1 : 0,
        `selection mismatch keep=${String(rawKeep)} pagePending=${pagePending} regionKeep=${regionKeep} ` +
        `text=${JSON.stringify(text)} warnings=${warnings.length} stale=${stale} accepted=${reviewAccepted}`);
      if (shouldBePending) assert.equal(selected[0], workingRegion);
      assert.deepEqual(workingChapters, chapters, "review selection must not mutate page state");

      const confirmed = gate.confirmProfileReviewForExport(workingChapters, "xuất ZIP");
      if (!shouldBePending) {
        assert.equal(confirmed, true, "export proceeds when there is nothing to review");
        assert.deepEqual(gate.calls.confirm, [], "confirmation is never requested without a pending region");
        assert.equal(gate.calls.persist, 0, "no persistence is scheduled without a pending region");
        assert.deepEqual(workingChapters, chapters, "unaffected state stays byte-identical");
      } else {
        pendingWitnesses++;
        assert.equal(gate.calls.confirm.length, 1, "one confirmation covers the whole pending set");
        assert.match(gate.calls.confirm[0], new RegExp(`còn 1 bong bóng cần xác nhận`));
        assert.match(gate.calls.confirm[0],
          new RegExp(`${warnings.length ? 1 : 0} bong bóng có cảnh báo quy tắc hồ sơ`));
        assert.match(gate.calls.confirm[0],
          new RegExp(`${stale ? 1 : 0} bong bóng được đánh dấu có thể đã cũ`));
        if (!decision) {
          cancelledWitnesses++;
          assert.equal(confirmed, false, "cancelling review blocks export");
          assert.equal(gate.calls.persist, 0, "cancelling review does not persist");
          assert.deepEqual(workingChapters, chapters, "cancelling review leaves the region unchanged");
          assert.equal(gate.pendingProfileReviewRegions(workingChapters).length, 1,
            "cancelling keeps the region pending");
        } else {
          acceptedWitnesses++;
          assert.equal(confirmed, true, "accepting review permits export");
          assert.equal(gate.calls.persist, 1, "accepting review schedules one persistence pass");
          const expected = structuredClone(chapters);
          expected[0].pages[0].regions[0].reviewAccepted = true;
          assert.deepEqual(workingChapters, expected,
            "accepting review changes only reviewAccepted on pending regions");
          assert.equal(gate.pendingProfileReviewRegions(workingChapters).length, 0,
            "accepted regions are no longer pending");
        }
      }
      confirmations++;
    }
    assert.deepEqual(page, before, "the original fixture is never mutated");
  }

  const bulkGate = buildGate(source, true);
  const pendingRegion = (id, extra = {}) => ({
    id, text: "bản dịch", style: { keep: false },
    validationWarnings: [], profileStale: false, reviewAccepted: false, ...extra,
  });
  const bulkPage = {
    pending: false, keepOriginal: false,
    regions: [
      pendingRegion("warning", { validationWarnings: [{ code: "locked-glossary" }] }),
      pendingRegion("stale", { profileStale: true }),
      pendingRegion("both", { validationWarnings: [{ code: "locked-address" }], profileStale: true }),
      pendingRegion("kept-region", { style: { keep: true }, profileStale: true }),
      pendingRegion("blank", { text: "   ", profileStale: true }),
      pendingRegion("already-accepted", { reviewAccepted: true, profileStale: true }),
    ],
  };
  const skippedPages = [
    { pending: true, keepOriginal: false, regions: [pendingRegion("pending-page", { profileStale: true })] },
    { pending: false, keepOriginal: true, regions: [pendingRegion("kept-page", { profileStale: true })] },
  ];
  const bulkChapters = [{ pages: [bulkPage, ...skippedPages] }];
  const bulkBefore = structuredClone(bulkChapters);
  assert.deepEqual(
    bulkGate.pendingProfileReviewRegions(bulkChapters).map((region) => region.id),
    ["warning", "stale", "both"],
  );
  assert.equal(bulkGate.confirmProfileReviewForExport(bulkChapters, "xuất ZIP"), true);
  assert.equal(bulkGate.calls.confirm.length, 1);
  assert.match(bulkGate.calls.confirm[0], /còn 3 bong bóng cần xác nhận/);
  assert.match(bulkGate.calls.confirm[0], /2 bong bóng có cảnh báo quy tắc hồ sơ/);
  assert.match(bulkGate.calls.confirm[0], /2 bong bóng được đánh dấu có thể đã cũ/);
  assert.equal(bulkGate.calls.persist, 1);
  assert.deepEqual(bulkChapters[0].pages[0].regions.map((region) => region.reviewAccepted),
    [true, true, true, false, false, true],
    "every and only pending region is accepted");
  assert.deepEqual(bulkChapters[0].pages.slice(1), bulkBefore[0].pages.slice(1),
    "pending and keep-original pages are untouched by export review");
  assert.equal(bulkGate.pendingProfileReviewRegions(bulkChapters).length, 0);

  const exceptedWarning = {
    code: "locked-glossary", ruleId: "先輩", message: "Thuật ngữ khóa cứng phải dùng tiền bối.",
    scope: { speakerId: "hung", listenerId: "lan", chapterNumber: 2,
      resolvedRuleId: "r", conflictRuleIds: [] },
  };
  const exceptedGate = buildGate(source, true);
  const exceptedChapters = [{ pages: [{ pending: false, keepOriginal: false, regions: [{
    id: "excepted", text: "bản dịch", style: { keep: false },
    validationWarnings: [exceptedWarning], profileStale: false, reviewAccepted: false,
    profileExceptions: [{ key: profileWarningKey(exceptedWarning), acceptedAt: "now" }],
  }] }] }];
  assert.equal(exceptedGate.pendingProfileReviewRegions(exceptedChapters).length, 0,
    "an explicitly excepted warning does not block export");
  exceptedChapters[0].pages[0].regions[0].profileExceptions = [];
  assert.equal(exceptedGate.pendingProfileReviewRegions(exceptedChapters).length, 1,
    "the same warning still blocks export without its exception");

  return { selections, confirmations, pendingWitnesses, acceptedWitnesses, cancelledWitnesses };
}

function verifyWiring(source = main) {
  const pngStart = source.indexOf("async function exportPng(");
  const zipStart = source.indexOf("async function exportZipChapters(", pngStart);
  const zipEnd = source.indexOf("async function exportZip(", zipStart);
  assert.ok(pngStart >= 0 && zipStart > pngStart && zipEnd > zipStart);
  const png = source.slice(pngStart, zipStart);
  const zip = source.slice(zipStart, zipEnd);
  const ordered = (block, fragments) => {
    const positions = fragments.map((fragment) => block.indexOf(fragment));
    assert.ok(positions.every((position) => position >= 0), "all export wiring markers must exist");
    assert.deepEqual(positions, [...positions].sort((a, b) => a - b),
      "export handlers must confirm review before encoding or downloading");
  };
  ordered(png, [
    "confirmProfileReviewForExport([{ pages: [page] }], uiTextIn(null, \"xuat-png-2\"))",
    "encodePagePng(page, globalTextStyle().size)",
    "download(blob, filename)",
  ]);
  ordered(zip, [
    "confirmProfileReviewForExport(chapters, label.toLowerCase())",
    "await loadJSZip()",
    "if (!cancelCheck()) return;",
    "new JSZip()",
    "encodePagePng(page, preferredSize)",
    "download(out, filename)",
  ]);
  return 2;
}

const result = verifyGate();
const wirings = verifyWiring();
const mutants = [
  ["keep-original pages must be skipped",
    (source) => source.replace(
      "if (page.pending || keepOriginalEnabled(page)) continue;",
      "if (page.pending) continue;")],
  ["already accepted regions must stay excluded",
    (source) => source.replace(
      "if (!region.reviewAccepted && (warnings || region.profileStale)) pending.push(region);",
      "if (warnings || region.profileStale) pending.push(region);")],
  ["cancel must block export",
    (source) => source.replace("if (!confirm(message)) return false;", "confirm(message);")],
  ["acceptance must persist its state change",
    (source) => source.replace(
      "for (const region of pending) region.reviewAccepted = true;\n  schedulePersist();",
      "schedulePersist();")],
  ["acceptance must cover every pending region",
    (source) => source.replace(
      "for (const region of pending) region.reviewAccepted = true;",
      "pending[0].reviewAccepted = true;")],
];
for (const [name, mutate] of mutants) {
  const mutant = mutate(productionGate);
  assert.notEqual(mutant, productionGate, name);
  assert.throws(() => verifyGate(mutant), assert.AssertionError, name);
}
const missingPngGate = main.replace(
  "  if (!confirmProfileReviewForExport([{ pages: [page] }], uiTextIn(null, \"xuat-png-2\"))) return;",
  "",
);
assert.notEqual(missingPngGate, main);
assert.throws(() => verifyWiring(missingPngGate), assert.AssertionError,
  "export handlers must not omit the profile-review gate");

console.log(
  `PASS exportReviewPolicy: ${result.selections} selection states, ${result.confirmations} confirmation outcomes ` +
  `(${result.pendingWitnesses} pending, ${result.acceptedWitnesses} accepted, ${result.cancelledWitnesses} cancelled), ` +
  `1 bulk witness, ${wirings} handler orders; ${mutants.length + 1} mutants rejected`,
);
