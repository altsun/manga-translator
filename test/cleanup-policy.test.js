import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseCleanup,
  cleanupCrop,
  detectedEraseEligible,
  fallbackEraseShape,
} from "../src/cleanup-policy.js";

const region = {
  cls: "text_free",
  shape: "rect",
  rot: 0,
  x: 5,
  y: 5,
  w: 12,
  h: 10,
  text: "Translated",
  style: { eraseMode: "text", fill: true },
};

test("cleanup analysis adds context on every side and reports the original focus", () => {
  assert.deepEqual(cleanupCrop(region, 30, 30), {
    x: 0, y: 0, w: 23, h: 21,
    focus: { x: 5, y: 5, w: 12, h: 10 },
  });
  assert.deepEqual(cleanupCrop({ ...region, x: 20, y: 22 }, 30, 30), {
    x: 14, y: 16, w: 16, h: 14,
    focus: { x: 6, y: 6, w: 10, h: 8 },
  });
  assert.equal(cleanupCrop({ ...region, x: 40, y: 40 }, 30, 30), null);
});

test("the geometric fallback covers the whole detected box with an edge allowance", () => {
  assert.deepEqual(fallbackEraseShape(region), {
    kind: "rect", x: 2, y: 2, w: 18, h: 16, rot: 0,
  });
  assert.equal(fallbackEraseShape({ ...region, style: { eraseMode: "bubble" } }), null);
  assert.equal(fallbackEraseShape({ ...region, style: { eraseMode: "text", keep: true } }), null);
});

test("an active detected region always chooses sparse runs or a fallback, never none", () => {
  const fallback = fallbackEraseShape(region);
  assert.equal(detectedEraseEligible(region), true);
  assert.equal(detectedEraseEligible({ ...region, text: "" }), true);
  assert.equal(detectedEraseEligible({ ...region, text: "" }, { requireText: true }), false);
  assert.equal(chooseCleanup(null, fallback).kind, "fallback");
  assert.equal(chooseCleanup([], fallback).kind, "fallback");
  assert.equal(chooseCleanup(undefined, fallback).kind, "fallback");
  assert.deepEqual(chooseCleanup([[1, 2, 3]], fallback),
    { kind: "runs", runs: [[1, 2, 3]] });
  assert.deepEqual(chooseCleanup(null, null), { kind: "none" });
});
