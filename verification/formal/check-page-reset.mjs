// Exhaustive finite abstraction: two distinguishable pages, each with every
// subset of {region, clean image, brush, keep}. See SPEC.md for the boundary.
import assert from "node:assert/strict";
import { canResetPage, originalPage, pageRenderPolicy, pageStatus } from "../../src/page-policy.js";

const source = [new Blob(["source A"]), new Blob(["source B"])];
const clean = [new Blob(["clean A"]), new Blob(["clean B"])];
// Known-answer oracle: start with an unedited reader slot, then superimpose
// edits. Expected output is the pristine fixture, not a filter of the result.
function pristine(i) {
  return {
    id: "page" + i, readerPageId: "slot" + i, readerIndex: i, pending: false,
    imageBlob: source[i], name: i + ".png", mime: "image/png", width: 9, height: 6,
    sourceUrl: "fixture:" + i, thumb: "thumbnail" + i,
    regions: [], keepOriginal: false, cleanBlob: null, brushMask: null,
  };
}
function edited(i, bits) {
  const p = pristine(i);
  if (bits & 1) p.regions.push({ source: "ocr" + i, text: "text" + i, style: {}, translationPosition: { x: 1, y: i } });
  if (bits & 2) p.cleanBlob = clean[i];
  if (bits & 4) p.brushMask = { strokes: [{ pts: [[1, i]] }] };
  if (bits & 8) p.keepOriginal = true;
  return p;
}
const valid = { eligible: canResetPage, clear: originalPage };
function check({ eligible, clear }) {
  let states = 0, accepted = 0, cancelled = 0;
  for (let bits = 0; bits < 256; bits++) {
    for (let guard = 0; guard < 64; guard++) {
      const index = guard & 1;
      const pages = [edited(0, bits & 15), edited(1, bits >> 4)];
      const target = pages[index];
      if (guard & 2) target.pending = true;
      if (guard & 4) target.imageBlob = null;
      const selectedId = guard & 8 ? "stale" : target.id;
      const blocked = !!(guard & 16);
      const confirmed = !!(guard & 32);
      const enabled = eligible(target, selectedId, blocked);
      const hasEdits = !!(bits & (index ? 240 : 15));
      assert.equal(enabled, hasEdits && (guard & 30) === 0, "eligibility");
      states++;
      if (!enabled) continue;
      if (!confirmed) { cancelled++; continue; }
      accepted++;
      pages[index] = clear(target);
      const reset = pages[index];
      assert.equal(reset.imageBlob, source[index], "original bytes");
      assert.deepEqual(reset, pristine(index), "pristine reader slot");
      assert.deepEqual(pages[1 - index], edited(1 - index, index ? bits & 15 : bits >> 4), "peer");
      assert.deepEqual(target, edited(index, index ? bits >> 4 : bits & 15), "preimage");
      assert.equal(pageStatus(reset), "empty");
      assert.equal(pageRenderPolicy(reset).source, "original");
      assert.equal(eligible(reset, selectedId, false), false);
      assert.deepEqual(clear(reset), reset);
    }
  }
  assert.deepEqual([states, accepted, cancelled], [16384, 480, 480]);
  return { states, accepted, cancelled };
}
const result = check(valid);
const mutants = [
  [{ eligible: () => true }, "eligibility"],
  [{ eligible: () => false }, "eligibility"],
  [{ clear: p => ({ ...originalPage(p), imageBlob: clean[p.readerIndex] }) }, "original bytes"],
  ...["regions", "brushMask", "keepOriginal", "cleanBlob"].map(key =>
    [{ clear: p => ({ ...originalPage(p), [key]: p[key] }) }, "pristine reader slot"]),
  [{ clear: p => Object.assign(p, originalPage(p)) }, "preimage"],
];
for (const [mutant, expected] of mutants) {
  assert.throws(() => check({ ...valid, ...mutant }),
    e => e instanceof assert.AssertionError && e.message.startsWith(expected), expected);
}
console.log({ model: "page-reset", ...result, rejectedMutants: mutants.length, verdict: "PASS" });
