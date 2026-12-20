import assert from "node:assert/strict";
import test from "node:test";
import { mergeCleanupReviewPixels } from "../src/cleanup-review.js";

const pixels = (values) => new Uint8ClampedArray(values.flatMap((value) => (
  Array.isArray(value) ? value : [value, value, value, 255]
)));

test("reviewed cleanup replaces only its mask and preserves protected pixels", () => {
  const base = pixels([1, 2, 3, 4, 5]);
  const candidate = pixels([10, 20, 30, 40, 50]);
  const originalBase = base.slice();
  const originalCandidate = candidate.slice();
  assert.deepEqual(Array.from(mergeCleanupReviewPixels(base, candidate, [0, 1, 0, 0, 1], [0, 1, 0, 0, 0])),
    Array.from(pixels([1, 2, 3, 4, 50])));
  assert.deepEqual(Array.from(mergeCleanupReviewPixels(base, candidate, [0, 1, 0, 0, 1], [0, 0, 0, 0, 0])),
    Array.from(pixels([1, 20, 3, 4, 50])));
  assert.deepEqual(Array.from(mergeCleanupReviewPixels(base, candidate, [0, 0, 1, 0, 1])),
    Array.from(pixels([1, 2, 30, 4, 50])));
  assert.deepEqual(base, originalBase, "base input is not mutated");
  assert.deepEqual(candidate, originalCandidate, "candidate input is not mutated");
});

test("a mask only changes complete RGBA pixels and keeps alpha", () => {
  const base = new Uint8ClampedArray([
    1, 2, 3, 4, 5, 6, 7, 8,
    9, 10, 11, 12, 13, 14, 15, 16,
  ]);
  const candidate = new Uint8ClampedArray([
    101, 102, 103, 104, 105, 106, 107, 108,
    109, 110, 111, 112, 113, 114, 115, 116,
  ]);
  const out = mergeCleanupReviewPixels(base, candidate, [1, 0, 0, 1]);
  assert.deepEqual(Array.from(out), [
    101, 102, 103, 104, 5, 6, 7, 8,
    9, 10, 11, 12, 113, 114, 115, 116,
  ]);
  assert.equal(out.constructor, Uint8ClampedArray);
});

test("all finite mask/protect states keep exactly the expected pixel source", () => {
  let states = 0;
  for (let bits = 0; bits < 16; bits++) {
    const mask = [0, 1, 2, 3].map((p) => (bits >> p) & 1);
    for (let guard = 0; guard < 16; guard++) {
      const protect = [0, 1, 2, 3].map((p) => (guard >> p) & 1);
      const base = pixels([10, 11, 12, 13]);
      const candidate = pixels([110, 111, 112, 113]);
      const out = mergeCleanupReviewPixels(base, candidate, mask, protect);
      for (let p = 0; p < 4; p++) {
        const expected = mask[p] && !protect[p] ? candidate : base;
        assert.deepEqual(Array.from(out.subarray(p * 4, p * 4 + 4)),
          Array.from(expected.subarray(p * 4, p * 4 + 4)),
          `mask=${mask} protect=${protect} pixel=${p}`);
      }
      states++;
    }
  }
  assert.equal(states, 256);
});

test("invalid mask dimensions and partial pixels fail closed", () => {
  const base = pixels([1, 2]);
  const candidate = pixels([3, 4]);
  assert.throws(() => mergeCleanupReviewPixels(base, candidate, [1]), /invalid cleanup review pixels/);
  assert.throws(() => mergeCleanupReviewPixels(base, candidate, [1, 0], [1]), /invalid cleanup review pixels/);
  assert.throws(() => mergeCleanupReviewPixels(base, new Uint8ClampedArray(7), [1, 0]),
    /invalid cleanup review pixels/);
  assert.throws(() => mergeCleanupReviewPixels(null, candidate, [1, 0]), /invalid cleanup review pixels/);
  assert.throws(() => mergeCleanupReviewPixels(base, candidate, null), /invalid cleanup review pixels/);
});
