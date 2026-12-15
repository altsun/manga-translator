import assert from "node:assert/strict";
import test from "node:test";
import { detectedInkFill, usesDetectedInk } from "../src/detected-fill.js";
import { cleanupCrop } from "../src/cleanup-policy.js";

const region = { cls: "text_bubble", shape: "rect", x: 10, y: 12, w: 16, h: 12,
  text: "Translated", style: { eraseMode: "text", fill: true } };

function cropPage() {
  const crop = cleanupCrop(region, 100, 100);
  assert.deepEqual([crop.x, crop.y, crop.w, crop.h], [4, 6, 28, 24]);
  const rgba = new Uint8ClampedArray(crop.w * crop.h * 4).fill(255);
  const setDark = (x, y) => {
    const at = (y * crop.w + x) * 4;
    rgba.fill(0, at, at + 3);
  };
  // Artwork touching the expanded crop edge stays excluded.
  for (let y = 0; y < crop.h; y++) setDark(0, y);
  // Context-only artwork outside the original detector box is not selected.
  setDark(2, 5);
  // A glyph at the original detector's left edge is no longer a crop-edge
  // component, so it receives a full one-pixel halo.
  setDark(6, 11);
  return { rgba, crop };
}

test("detection alone does not touch the preview or read any pixels", () => {
  for (const text of ["", " \t\n"]) {
    let calls = 0;
    assert.equal(detectedInkFill({ ...region, text }, 100, 100, () => { calls++; }), null);
    assert.equal(calls, 0);
  }
});

test("tight-edge lettering gets a halo while edge artwork stays excluded", () => {
  const { rgba, crop } = cropPage();
  const result = detectedInkFill(region, 100, 100, (...bounds) => {
    assert.deepEqual(bounds, [crop.x, crop.y, crop.w, crop.h]);
    return rgba;
  });
  assert.equal(result.kind, "runs");
  assert.deepEqual([result.x, result.y], [4, 6]);
  assert.deepEqual(result.runs, [[6, 10, 1], [5, 11, 3], [6, 12, 1]]);
});

test("ambiguous, unreadable and rotated pixels use a bounded text-box fallback", () => {
  const expected = { kind: "rect", x: 7, y: 9, w: 22, h: 18, rot: 0 };
  assert.deepEqual(detectedInkFill(region, 100, 100, () => new Uint8Array(28 * 24 * 4)), expected);
  assert.deepEqual(detectedInkFill(region, 100, 100, () => { throw Error("unreadable"); }), expected);
  assert.deepEqual(
    detectedInkFill({ ...region, rot: 5 }, 100, 100, () => {
      throw Error("rotated regions do not invoke the sparse crop path");
    }),
    { kind: "rect", cx: 18, cy: 18, w: 20, h: 16, rot: 5 },
  );
  assert.equal(usesDetectedInk({ ...region, cls: "manual" }), false);
  assert.equal(usesDetectedInk({ ...region, style: { eraseMode: "bubble" } }), false);
});

test("disabled, kept and untranslated detected regions never paint a fallback", () => {
  assert.equal(detectedInkFill({ ...region, style: { ...region.style, keep: true } }, 100, 100, () => {
    throw Error("kept regions must not read pixels");
  }), null);
  assert.equal(detectedInkFill({ ...region, style: { ...region.style, fill: false } }, 100, 100, () => {
    throw Error("disabled fills must not read pixels");
  }), null);
  assert.equal(detectedInkFill({ ...region, text: " " }, 100, 100, () => {
    throw Error("untranslated regions must not read pixels");
  }), null);
});
