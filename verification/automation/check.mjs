import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { automaticMessage, processAutomaticPage, needsAutomation } from "../../src/automation.js";

// Two-bit reference model: bit i identifies slot i. The alphabet defines
// (required OCR, required translation, required erasure) independently of
// implementation predicates. All subsets of each provider's outputs occur.
const alphabet = [
  ["kept", 0, 0, 0],
  ["unread", 1, 1, 1],
  ["source", 0, 1, 1],
  ["translated", 0, 0, 1],
  ["text-only", 1, 1, 0],
  ["no-erase", 0, 0, 0],
];
function region([name]) {
  return {
    style: { keep: name === "kept", eraseMode: ["text-only", "no-erase"].includes(name) ? "none" : "text" },
    source: name === "source" ? "known" : "",
    text: ["translated", "no-erase"].includes(name) ? "target" : " ",
  };
}
const masks = [0, 1, 2, 3];
const seen = new Set();
let cases = 0;
for (const a of alphabet) for (const b of alphabet)
for (const offline of [true, false]) for (const keepOriginal of [true, false])
for (const prior of [true, false]) for (const reads of masks) for (const outputs of masks)
for (const paint of ["failed", "partial", "no-targets", "done"]) {
  const page = { keepOriginal, regions: [region(a), region(b)], cleanBlob: prior ? {} : null };
  const original = page.cleanBlob;
  const needRead = offline ? a[1] + 2 * b[1] : 0;
  const needWrite = a[2] + 2 * b[2];
  const needErase = a[3] + 2 * b[3];
  const skip = keepOriginal || (a[0] === "kept" && b[0] === "kept");
  const gaps = (needRead & ~reads) | (needWrite & ~outputs);
  const allow = !skip && !gaps && !!needErase && !prior;
  const calls = [];
  const apply = (slot, mask, field) => {
    page.regions.forEach((r, i) => { if (slot & mask & (1 << i)) r[field] = "ok"; });
  };
  const result = await processAutomaticPage(page, {
    offline, needsKey: () => false, isCurrent: () => true,
    ocr: async () => { calls.push("ocr"); apply(needRead, reads, "source"); return true; },
    translate: async () => { calls.push("translate"); apply(needWrite, outputs, "text"); return true; },
    cleanup: async () => {
      calls.push("cleanup");
      if (paint === "failed") return { failed: true };
      if (paint === "partial") return { skipped: 1 };
      if (paint === "no-targets") return { skipped: 0, processed: 0 };
      page.cleanBlob = {};
      return { skipped: 0, processed: 1 };
    },
  });
  assert.equal(calls.includes("cleanup"), allow);
  assert.equal(calls.includes("ocr"), !!needRead && !skip);
  assert.equal(calls.includes("translate"), !!needWrite && !skip && !(needRead & ~reads));
  assert.equal(result.status === "done", !skip && !gaps && (!needErase || (allow && paint === "done")));
  assert.equal(result.status === "kept", skip);
  assert.equal(result.status === "preserved", !gaps && !!needErase && prior && !skip);
  if (allow) {
    assert.equal(result.status, paint);
    assert.equal(needsAutomation(page), ["partial", "failed"].includes(paint));
  }
  if (!allow) assert.equal(page.cleanBlob, original);
  seen.add(result.stage || result.status);
  cases++;
}
assert.deepEqual([...seen].sort(), ["cleanup", "done", "kept", "ocr", "translate"]);

{
  const page = { keepOriginal: false, regions: [region(alphabet[3])], cleanBlob: null };
  const result = await processAutomaticPage(page, {
    offline: false, needsKey: () => false, isCurrent: () => true,
    cleanup: async () => ({ processed: 1, skipped: 0, review: 2 }),
  });
  assert.deepEqual(result, { stage: "cleanup", status: "review", review: 2, skipped: 0 });
  assert.equal(needsAutomation(page), false, "a pending review is not queued for another automatic pass");
  assert.match(automaticMessage(result), /2 vùng cần duyệt nền.*Duyệt nền/);
}

// Inject known faults into the coordinator source. A syntax error, unrelated
// throw, or a malformed fixture cannot pass as rejection of the intended bug.
const source = readFileSync(new URL("../../src/automation.js", import.meta.url), "utf8");
const body = source.slice(source.indexOf("const untranslated"), source.indexOf("export function automaticMessage"))
  .replaceAll("export ", "");
const policy = await import("../../src/page-policy.js");
for (const [guard, replacement, message] of [
  ["if (!ok || missing) return", "if (!ok) return", "ignored blank OCR"],
  ["filter(untranslated).length;", "filter(untranslated).length * 0;", "erased without translation"],
  ["if (!result || result.failed)", "if (result?.failed) return { status: 'done' }; if (!result)", "false success"],
  ["if (page.cleanBlob) return", "if (false) return", "overwritten prior cleanup"],
]) {
  const altered = body.replace(guard, replacement);
  assert.notEqual(altered, body);
  const mutant = new Function(...Object.keys(policy), altered + "\nreturn processAutomaticPage;")(...Object.values(policy));
  const page = { regions: [region(alphabet[1])], cleanBlob: message === "overwritten prior cleanup" ? {} : null };
  let translated = false, erased = false;
  const result = await mutant(page, {
    offline: true, needsKey: () => false, isCurrent: () => true,
    ocr: async () => { if (message !== "ignored blank OCR") page.regions[0].source = "read"; return true; },
    translate: async () => {
      translated = true;
      if (message !== "erased without translation") page.regions[0].text = "translated";
      return true;
    },
    cleanup: async () => { erased = true; return { failed: true }; },
  });
  const violation = message === "ignored blank OCR" ? translated :
    message === "false success" ? result.status === "done" && erased : erased;
  assert.equal(violation, true, `Surviving mutant: ${message}`);
}
console.log(`PASS: ${cases} two-slot automation cases, 4 mutation witnesses, 0 survivors.`);
