import assert from "node:assert/strict";
import test from "node:test";
import { detectedInkFill, detectedInkSvgPath, usesDetectedInk } from "../src/detected-fill.js";

const region = { cls: "text_bubble", shape: "rect", x: 10, y: 12, w: 16, h: 12,
  text: "Translated", style: { eraseMode: "text", fill: true } };
function page() {
  const rgba = new Uint8ClampedArray(16 * 12 * 4).fill(255);
  for (const [x, y] of [[8, 5], [0, 4], [1, 4], [2, 4]]) {
    const at = (y * 16 + x) * 4;
    rgba.fill(0, at, at + 3);
  }
  return rgba;
}

test("detection alone does not touch the preview or read any pixels", () => {
  for (const text of ["", " \t\n"]) {
    let calls = 0;
    assert.equal(detectedInkFill({ ...region, text }, 100, 100, () => { calls++; }), null);
    assert.equal(calls, 0);
  }
});

test("translated letter has a one-pixel halo, not an erased frame", () => {
  const result = detectedInkFill(region, 100, 100, (...crop) => {
    assert.deepEqual(crop, [10, 12, 16, 12]);
    return page();
  });
  assert.deepEqual(result.runs, [[8, 4, 1], [7, 5, 3], [8, 6, 1]]);
  assert.equal(detectedInkSvgPath(result), "M18 16h1v1h-1zM17 17h3v1h-3zM18 18h1v1h-1z");
});

test("ambiguous or unreadable pixels never fall back to a broad shape", () => {
  assert.equal(detectedInkFill(region, 100, 100, () => new Uint8Array(16 * 12 * 4)), null);
  assert.equal(detectedInkFill(region, 100, 100, () => { throw Error("unreadable"); }), null);
  assert.equal(detectedInkFill({ ...region, rot: 5 }, 100, 100, () => page()), null);
  assert.equal(usesDetectedInk({ ...region, cls: "manual" }), false);
  assert.equal(usesDetectedInk({ ...region, style: { eraseMode: "bubble" } }), false);
});
