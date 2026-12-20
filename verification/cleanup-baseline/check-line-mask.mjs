import assert from "node:assert/strict";
import { lineMask } from "./line-mask.mjs";
import { createCorpus } from "./corpus.mjs";
import { describeSide } from "./line-receipt.mjs";

const w = 28, h = 18;
const box = { x: 0, y: 0, width: w, height: h };
const at = (x, y) => y * w + x;

function scene({ dx = 0, dy = 0, paper = 249, ink = 12, extras = [] } = {}) {
  const glyphs = new Uint8Array(w * h);
  for (const left of [3 + dx, 9 + dx, 15 + dx]) for (let y = 5 + dy; y < 12 + dy; y++) {
    for (let x = left; x < left + 4; x++) if (x === left || y === 11 + dy) {
      glyphs[at(x, y)] = 1; // Independent coordinate oracle for three L glyphs.
    }
  }
  const source = new Uint8Array(w * h * 4);
  for (let p = 0; p < glyphs.length; p++) {
    const v = glyphs[p] || extras.includes(p) ? ink : paper;
    source.set([v, v, v, 255], p * 4);
  }
  return { source, glyphs };
}
const select = (source, keep = []) => lineMask({ source, width: w, height: h, box, keep });

let states = 0, allowed = 0, denied = 0;
for (const [paper, ink] of [[249, 12], [191, 8], [24, 247], [64, 222]]) {
  for (const dx of [0, 1, 2, 3]) for (const dy of [-2, -1, 0, 1]) {
    const { source, glyphs } = scene({ paper, ink, dx, dy });
    const original = source.slice();
    for (let p = 0; p < glyphs.length; p++) {
      const result = select(source, [{ x: p % w, y: Math.floor(p / w), width: 1, height: 1 }]);
      if (glyphs[p]) {
        assert.equal(result.reason, "manual-keep-conflict");
        assert.equal(result.mask, null, "known keep conflict must not produce a partial mask");
        denied++;
      } else {
        assert.equal(result.reason, null);
        assert.deepEqual(result.mask, glyphs, "known-safe case must emit exact source-glyph membership");
        allowed++;
      }
      assert.deepEqual(original, source, "source is read-only");
      states++;
    }
  }
}

const clear = scene();
assert.deepEqual(select(clear.source).mask, clear.glyphs);
for (const [sceneArgs, reason] of [
  [{ dx: -2 }, "near-box-boundary"],
  [{ extras: [at(20, 9)] }, "near-line-foreground"],
  [{ paper: 140, ink: 0 }, "non-flat-paper"],
]) {
  assert.deepEqual(select(scene(sceneArgs).source), { reason, mask: null });
}
const repeated = scene({ extras: [24, 25, 26].flatMap(x => [7, 8, 9].map(y => at(x, y))) });
assert.deepEqual(select(repeated.source).mask, repeated.glyphs);
const transparent = clear.source.slice();
transparent[3] = 0;
assert.deepEqual(select(transparent), { reason: "non-opaque-or-colored", mask: null });
assert.throws(() => select(clear.source, [{ x: 0, y: 0, width: w + 1, height: 1 }]), /invalid line-mask input/);

let crops = 0, maskSelected = 0, protectedSelected = 0, missedGlyph = 0;
for (const f of createCorpus({ split: "dev" })) {
  if (f.category !== "adjacent-art") continue;
  crops++;
  const mask = lineMask({ source: f.source, width: f.width, height: f.height, box: f.regions[0] }).mask;
  if (!mask) continue;
  maskSelected++;
  for (let p = 0; p < mask.length; p++) {
    protectedSelected += Number(mask[p] && f.protectedMask[p]);
    missedGlyph += Number(!mask[p] && f.glyphMask[p]);
  }
}
assert.deepEqual({ crops, maskSelected, protectedSelected, missedGlyph },
  { crops: 16, maskSelected: 16, protectedSelected: 0, missedGlyph: 0 });
console.log({ states, allowed, denied, crops, maskSelected, protectedSelected, missedGlyph });

// Independent witnesses for the JSON side receipt, not a second image oracle.
const comparablePixels = { glyph: 200, residual: 1, damage: 0 };
const dropped = { processed: 1, skipped: 1, flat: 1, fallback: 0, reconstructed: 0 };
const empty = { processed: 0, skipped: 0, flat: 0, fallback: 0, reconstructed: 0 };
const complete = { ...dropped, skipped: 0 };
const models = [
  [null, null, "model-required", "flagged", "model-required"],
  [null, null, "multi-region-not-supported", "flagged", "multi-region-not-supported"],
  [dropped, null, "model-required", "flagged", "pipeline-skipped"],
  [empty, null, "model-required", "flagged", "pipeline-no-output"],
  [complete, comparablePixels, "wrong", "accepted", null],
  [complete, { ...comparablePixels, damage: 1 }, "wrong", "missed", null],
];
function verifySide(fn) {
  for (const [receipt, pixels, absent, outcome, expectedReason] of models) {
    const actual = fn(receipt, pixels, null, absent);
    assert.deepEqual(actual, { receipt, reason: expectedReason, outcome, pixels, mask: null });
  }
}
verifySide(describeSide);
for (const corrupt of [
  (r, p, m, a) => ({ ...describeSide(r, p, m, a), receipt: null }),
  (r, p, m, a) => {
    const side = describeSide(r, p, m, a);
    return { ...side, reason: side.outcome === "flagged" ? "model-required" : side.reason };
  },
  (r, p, m, a) => {
    const side = describeSide(r, p, m, a);
    return { ...side, outcome: side.reason === "pipeline-skipped" ? "missed" : side.outcome };
  },
]) {
  assert.throws(() => verifySide(corrupt), { code: "ERR_ASSERTION" });
}
console.log("Comparison labels: 6 known-answer receipts, 3 rejected reporting controls.");
