import assert from "node:assert/strict";
import test from "node:test";
import {
  compositeFeathered,
  featherAlpha,
  restoreInpaintGrain,
  runsWindowMask,
} from "../src/inpaint-texture.js";

function solidSurface(width, height, color) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([...color, 255], i * 4);
  return rgba;
}

test("runsWindowMask projects crop-relative runs into a clamped native window", () => {
  const mask = runsWindowMask({
    kind: "runs", x: 100, y: 50,
    runs: [[2, 3, 4], [8, 4, 5], [0, 20, 8]],
  }, { x: 101, y: 51, w: 10, h: 6 });
  assert.deepEqual([...mask], [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 1, 1, 1, 1, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 1, 1, 1,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ]);
  assert.equal(runsWindowMask({ kind: "rect" }, { x: 0, y: 0, w: 2, h: 2 }), null);
});

test("featherAlpha keeps the mask opaque and fades only a bounded outer ring", () => {
  const width = 7;
  const height = 7;
  const mask = new Uint8Array(width * height);
  mask[3 * width + 3] = 1;
  const one = featherAlpha(mask, width, height, { radius: 1 });
  assert.equal(one[3 * width + 3], 255);
  for (const [x, y] of [[2, 2], [3, 2], [4, 2], [2, 3], [4, 3], [2, 4], [3, 4], [4, 4]]) {
    assert.equal(one[y * width + x], 128);
  }
  assert.equal(one[0], 0);
  const two = featherAlpha(mask, width, height, { radius: 2 });
  assert.equal(two[3 * width + 3], 255);
  assert.equal(two[2 * width + 3], 170);
  assert.equal(two[1 * width + 3], 85);
  assert.equal(two[0], 0);
});

test("restoreInpaintGrain samples clean surrounding grain and leaves unrelated pixels byte-identical", () => {
  const width = 17;
  const height = 13;
  const mask = new Uint8Array(width * height);
  for (let y = 5; y <= 7; y++) for (let x = 7; x <= 9; x++) mask[y * width + x] = 1;
  const original = new Uint8ClampedArray(width * height * 4);
  const altered = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const tone = 80 + (((x * 5 + y * 7) % 9) - 4) * 3;
      original.set([tone, tone + 2, tone - 3, 255], p * 4);
      altered.set([tone, tone + 2, tone - 3, 255], p * 4);
    }
  }
  for (let y = 2; y <= 10; y++) {
    for (let x = 4; x <= 12; x++) altered.set([x % 2 ? 0 : 255, 20, 240, 255], (y * width + x) * 4);
  }
  const modeled = solidSurface(width, height, [128, 128, 128]);
  const a = restoreInpaintGrain(modeled, original, mask, width, height);
  const b = restoreInpaintGrain(modeled, altered, mask, width, height);
  assert.deepEqual(a, b, "masked pixels and their guard ring must never become grain samples");
  for (let p = 0; p < width * height; p++) {
    if (!mask[p]) {
      assert.deepEqual(a.subarray(p * 4, p * 4 + 4), modeled.subarray(p * 4, p * 4 + 4));
      continue;
    }
    const delta = Math.abs(a[p * 4] - modeled[p * 4]);
    assert.ok(delta <= 16, `grain delta ${delta} must stay bounded`);
    assert.equal(a[p * 4 + 3], 255);
  }
  assert.notDeepEqual([...a], [...modeled], "textured background must add real grain inside the mask");
});

test("uniform background adds no synthetic grain", () => {
  const width = 13;
  const height = 11;
  const original = solidSurface(width, height, [90, 90, 90]);
  const modeled = solidSurface(width, height, [120, 120, 120]);
  const mask = new Uint8Array(width * height);
  for (let y = 4; y <= 6; y++) for (let x = 5; x <= 7; x++) mask[y * width + x] = 1;
  assert.deepEqual(restoreInpaintGrain(modeled, original, mask, width, height), modeled);
});

test("compositeFeathered restores modeled pixels exactly and original pixels outside the feather", () => {
  const width = 7;
  const height = 5;
  const original = solidSurface(width, height, [20, 40, 60]);
  const modeled = solidSurface(width, height, [220, 180, 140]);
  const mask = new Uint8Array(width * height);
  mask[2 * width + 3] = 1;
  const output = compositeFeathered(original, modeled, mask, width, height, { feather: 1 });
  assert.deepEqual(output.subarray((2 * width + 3) * 4, (2 * width + 3) * 4 + 4),
    new Uint8ClampedArray([220, 180, 140, 255]));
  assert.deepEqual(output.subarray(0, 4), original.subarray(0, 4));
  assert.deepEqual(output.subarray((2 * width + 4) * 4, (2 * width + 4) * 4 + 4),
    new Uint8ClampedArray([120, 110, 100, 255]));
  assert.deepEqual(output.subarray((2 * width + 1) * 4, (2 * width + 1) * 4 + 4),
    original.subarray((2 * width + 1) * 4, (2 * width + 1) * 4 + 4));
  const crisp = compositeFeathered(original, modeled, mask, width, height, { feather: 0 });
  assert.deepEqual(crisp.subarray((2 * width + 4) * 4, (2 * width + 4) * 4 + 4),
    original.subarray((2 * width + 4) * 4, (2 * width + 4) * 4 + 4));
});
