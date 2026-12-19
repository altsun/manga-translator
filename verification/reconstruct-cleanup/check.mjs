import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as app from "../../src/reconstruct-cleanup.js";
import { balloon, balloonBox, stripe, stripeBox } from "./fixtures.mjs";

function checkStripes(subject) {
  let accepted = 0, rejected = 0;
  function run(bad, ink) {
    const {w, h, original, truth} = stripe(bad, ink);
    const actual = subject.screentoneCleanup(original, w, h, stripeBox);
    if (bad === 0) {
      assert.deepEqual(actual, truth, "valid stripe must be complete and match the printed pixels");
      accepted++;
    } else {
      assert.equal(actual === null, true, "incomplete donor coverage must not publish");
      rejected++;
    }
  }
  // Exhaust every 8-block donor vector. Lettering in each block witnesses a
  // counterexample to treating fewer than eight trusted blocks as complete.
  for (let bad = 0; bad < 256; bad++) run(bad, 255);
  for (let bit = 0; bit < 8; bit++) {
    const bad = 1 << bit;
    run(bad, 255 ^ bad); // lettering only outside the uncertain block
    run(bad, bad | (1 << ((bit + 1) % 8))); // inside and on a known-good neighbor
  }
  return {accepted, rejected};
}

function checkPaper(subject) {
  let flat = 0, ambiguous = 0;
  for (let left = 245; left <= 255; left++) for (let right = 245; right <= 255; right++) {
    // Two equal glyphs, independently chosen paper shades, distant white
    // distractor. A single exact swatch exists for both iff the shades agree.
    const {w, h, original, truth} = balloon(left, right, 255);
    const runs = subject.balloonInk(original, w, h, balloonBox);
    assert.ok(runs?.length, "non-vacuous glyph selection");
    const rgb = subject.balloonPaperColor(original, w, h, runs);
    if (left !== right) {
      assert.equal(rgb, null, "conflicting local fields must not receive a single flat fill");
      ambiguous++;
    } else {
      assert.deepEqual(rgb, [left, left, left], "must use the observed paper swatch");
      const restored = original.slice();
      for (const [x, y, n] of runs) for (let dx = 0; dx < n; dx++)
        restored.set(rgb, 4 * (y * w + x + dx));
      assert.deepEqual(restored, truth, "changed glyphs and never touched off-mask artwork");
      flat++;
    }
  }
  const tint = [246, 249, 247], f = balloon(tint, tint, 255);
  assert.deepEqual(subject.balloonPaperColor(f.original, f.w, f.h,
    subject.balloonInk(f.original, f.w, f.h, balloonBox)), tint);
  return {flat, ambiguous, tint: 1};
}

const actual = {...checkStripes(app), ...checkPaper(app)};
const original = await readFile(new URL("../../src/reconstruct-cleanup.js", import.meta.url), "utf8");
async function rejectMutation(from, to, check, reason) {
  assert.equal(original.split(from).length, 2, "mutate exactly one production site");
  const source = original.replace(from, to);
  const mutant = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  assert.throws(() => check(mutant), error => error.code === "ERR_ASSERTION" && error.message.includes(reason));
}
await rejectMutation("x + end + 4))) return null;", "x + end + 4))) continue;",
  checkStripes, "incomplete donor coverage");
await rejectMutation("return paper;", "return [255, 255, 255];",
  checkPaper, "observed paper swatch");
await rejectMutation("return paper;", "return null;",
  checkPaper, "observed paper swatch");
console.log({...actual, mutantsRejected: 3});
