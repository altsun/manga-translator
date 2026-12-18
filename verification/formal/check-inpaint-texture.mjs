import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  compositeFeathered,
  featherAlpha,
  restoreInpaintGrain,
  runsWindowMask,
} from "../../src/inpaint-texture.js";

const key = (x, y) => `${x},${y}`;

function solid(width, height, color) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) rgba.set([...color, 255], p * 4);
  return rgba;
}

function centralMask(width, height, offsetX, offsetY, bits) {
  const mask = new Uint8Array(width * height);
  for (let bit = 0; bit < 9; bit++) {
    if (!(bits & (1 << bit))) continue;
    const x = offsetX + bit % 3;
    const y = offsetY + Math.floor(bit / 3);
    mask[y * width + x] = 1;
  }
  return mask;
}

function verifyProjection() {
  let states = 0;
  const win = { x: 2, y: 1, w: 6, h: 4 };
  for (const winX of [2, 3, 4]) for (const winY of [1, 2])
    for (let runX = -1; runX <= 8; runX++) for (let runY = -2; runY <= 5; runY++)
      for (let length = 1; length <= 4; length++) {
        const shape = { kind: "runs", x: 5, y: 4, runs: [[runX, runY, length]] };
        const expected = new Uint8Array(6 * 4);
        const globalY = shape.y + runY;
        for (let offset = 0; offset < length; offset++) {
          const globalX = shape.x + runX + offset;
          const localX = globalX - winX;
          const localY = globalY - winY;
          if (localX >= 0 && localX < win.w && localY >= 0 && localY < win.h) {
            expected[localY * win.w + localX] = 1;
          }
        }
        assert.deepEqual(runsWindowMask(shape, { ...win, x: winX, y: winY }), expected);
        states++;
      }
  assert.equal(runsWindowMask({ kind: "rect" }, win), null);
  return states;
}

function verifyFeather() {
  const width = 5;
  const height = 5;
  let states = 0;
  for (let bits = 0; bits < 512; bits++) {
    const mask = centralMask(width, height, 1, 1, bits);
    for (const radius of [0, 1, 2]) {
      const actual = featherAlpha(mask, width, height, { radius });
      const expected = new Uint8Array(width * height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const p = y * width + x;
        if (mask[p]) {
          expected[p] = 255;
          continue;
        }
        let best = radius + 1;
        for (let yy = 1; yy <= 3; yy++) for (let xx = 1; xx <= 3; xx++) {
          if (!mask[yy * width + xx]) continue;
          const distance = Math.max(Math.abs(x - xx), Math.abs(y - yy));
          best = Math.min(best, distance);
        }
        if (best <= radius) expected[p] = Math.round(255 * (radius + 1 - best) / (radius + 1));
      }
      assert.deepEqual(actual, expected, `feather mismatch bits=${bits} radius=${radius}`);
      states++;
    }
  }
  return states;
}

function verifyComposite() {
  const width = 5;
  const height = 5;
  const original = solid(width, height, [10, 80, 230]);
  const modeled = solid(width, height, [250, 40, 100]);
  let states = 0;
  let partialWitnesses = 0;
  for (let bits = 0; bits < 512; bits++) {
    const mask = centralMask(width, height, 1, 1, bits);
    for (const feather of [0, 1, 2]) {
      const output = compositeFeathered(original, modeled, mask, width, height, { feather });
      const alpha = featherAlpha(mask, width, height, { radius: feather });
      for (let p = 0; p < width * height; p++) {
        const i = p * 4;
        if (!alpha[p]) {
          assert.deepEqual(output.subarray(i, i + 4), original.subarray(i, i + 4));
        } else if (alpha[p] === 255) {
          assert.deepEqual(output.subarray(i, i + 4), modeled.subarray(i, i + 4));
        } else {
          const weight = alpha[p];
          const inverse = 255 - weight;
          for (let channel = 0; channel < 4; channel++) {
            const expected = Math.round(
              (modeled[i + channel] * weight + original[i + channel] * inverse) / 255,
            );
            assert.equal(output[i + channel], expected);
          }
          partialWitnesses++;
        }
      }
      states++;
    }
  }
  return { states, partialWitnesses };
}

function texturedOriginal(width, height) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const wave = ((x * 5 + y * 7) % 9) - 4;
    const p = y * width + x;
    rgba.set([96 + wave * 4, 104 + wave * 3, 112 - wave * 3, 255], p * 4);
  }
  return rgba;
}

function verifyGrain() {
  const width = 17;
  const height = 13;
  const modeled = solid(width, height, [128, 130, 126]);
  const original = texturedOriginal(width, height);
  let states = 0;
  let boundedWitnesses = 0;
  for (let bits = 1; bits < 512; bits++) {
    const mask = centralMask(width, height, 7, 5, bits);
    const actual = restoreInpaintGrain(modeled, original, mask, width, height);
    assert.ok(actual);
    for (let p = 0; p < width * height; p++) {
      const i = p * 4;
      if (!mask[p]) {
        assert.deepEqual(actual.subarray(i, i + 4), modeled.subarray(i, i + 4));
        continue;
      }
      assert.equal(actual[i + 3], modeled[i + 3]);
      for (let channel = 0; channel < 3; channel++) {
        const delta = Math.abs(actual[i + channel] - modeled[i + channel]);
        assert.ok(delta <= 16, `grain delta ${delta} exceeded maxResidual`);
        if (delta > 0) boundedWitnesses++;
      }
    }
    states++;

    // Mutating every masked pixel and the three-pixel sample guard must not
    // change any grain value: those pixels are excluded before sampling.
    const contaminated = new Uint8ClampedArray(original);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let inGuard = false;
      for (let yy = 5; yy <= 7 && !inGuard; yy++) for (let xx = 7; xx <= 9; xx++) {
        if (mask[yy * width + xx] && Math.max(Math.abs(x - xx), Math.abs(y - yy)) <= 3) {
          inGuard = true;
          break;
        }
      }
      if (inGuard) contaminated.set([x % 2 ? 0 : 255, 255 - y * 9, 20, 255], (y * width + x) * 4);
    }
    assert.deepEqual(
      restoreInpaintGrain(modeled, contaminated, mask, width, height),
      actual,
      `masked/guard pixels influenced grain for bits=${bits}`,
    );
    states++;
  }
  const uniform = solid(width, height, [90, 90, 90]);
  const mask = centralMask(width, height, 7, 5, 0b000010000);
  assert.deepEqual(restoreInpaintGrain(modeled, uniform, mask, width, height), modeled);
  states++;
  return { states, boundedWitnesses };
}

// Independent per-page coordinate oracle: a later tile has no effect unless
// its core or one-pixel feather reaches that page coordinate inside its tile.
function verifySequentialTiles() {
  const original = solid(8, 1, [30, 45, 60]);
  const modeled = solid(4, 1, [249, 210, 170]);
  function run(tiles, resetToSource = false) {
    const output = original.slice();
    for (const { start, bits } of tiles) {
      const mask = Uint8Array.from({ length: 4 }, (_, i) => (bits >> i) & 1);
      const background = (resetToSource ? original : output).slice(start * 4, (start + 4) * 4);
      output.set(compositeFeathered(background, modeled, mask, 4, 1), start * 4);
    }
    return output;
  }
  function expect(tiles) {
    return Uint8ClampedArray.from(original, (initial, byte) => {
      const x = Math.floor(byte / 4);
      const target = modeled[byte % 4];
      let value = initial;
      for (const { start, bits } of tiles) {
        const i = x - start;
        if (i < 0 || i > 3) continue;
        if (bits & (1 << i)) value = target;
        else if ((i > 0 && (bits & (1 << (i - 1)))) || (i < 3 && (bits & (1 << (i + 1))))) {
          value = Math.round((128 * target + 127 * value) / 255);
        }
      }
      return value;
    });
  }
  let states = 0;
  let resetWitnesses = 0;
  for (let a = 0; a < 3; a++) for (let b = 2; b < 5; b++) {
    for (let m = 1; m < 16; m++) for (let n = 1; n < 16; n++) {
      const first = { start: a, bits: m }, second = { start: b, bits: n };
      for (const order of [[first, second], [second, first]]) {
        const target = expect(order);
        assert.deepEqual(run(order), target);
        if (!run(order, true).every((v, i) => v === target[i])) resetWitnesses++;
        states++;
      }
    }
  }
  assert.ok(resetWitnesses > 0, "the stale-original mutation must restore erased pixels");
  return { states, resetWitnesses };
}

function auditWiring(source) {
  const failures = [];
  if (!/import \{ compositeFeathered, restoreInpaintGrain, runsWindowMask \} from "\.\/inpaint-texture\.js"/u.test(source)) {
    failures.push("inpaint.js must import the native texture compositor");
  }
  if (!/if \(!preserveBorder \|\| shape\.kind === "runs"\)/u.test(source)) {
    failures.push("sparse-run tiles must blend through their native alpha instead of an exact rectangle clip");
  }
  if (!/const nativeMask = runsWindowMask\(shape, win\);/u.test(source)) {
    failures.push("runs must be projected into native window coordinates");
  }
  if (!/restoreInpaintGrain\(modeled\.data, original, nativeMask, win\.w, win\.h\)/u.test(source)) {
    failures.push("native grain restoration must run before compositing");
  }
  if (!/const current = octx\.getImageData\(win\.x, win\.y, win\.w, win\.h\)\.data;/u.test(source)) {
    failures.push("sparse-run compositing must read the accumulated page");
  }
  if (!/compositeFeathered\(\s*current, grained, nativeMask, win\.w, win\.h, \{ feather: 1 \},?\s*\);/u.test(source)) {
    failures.push("native tiles must be composited with a one-pixel feather");
  }
  if (!/modeled\.data\.set\(composite\);\s*tileCtx\.putImageData\(modeled, 0, 0\);/u.test(source)) {
    failures.push("restored native pixels must be written back into the model tile");
  }
  return failures;
}

function verifyWiring() {
  const source = readFileSync(new URL("../../src/inpaint.js", import.meta.url), "utf8");
  const failures = auditWiring(source);
  assert.deepEqual(failures, [], failures.join("\n"));
  assert.ok(auditWiring(source.replace(/const grained = nativeMask && restoreInpaintGrain\([^;]+;/u, "const grained = modeled.data;")).length > 0);
  assert.ok(auditWiring(source.replace("{ feather: 1 }", "{ feather: 0 }")).length > 0);
  assert.ok(auditWiring(source.replace('if (!preserveBorder || shape.kind === "runs")', "if (!preserveBorder)")).length > 0);
  assert.ok(auditWiring(source.replace("current, grained, nativeMask", "original, grained, nativeMask")).length > 0);
  return { bindings: 7, negativeControls: 4 };
}

export function verifyInpaintTexturePolicy() {
  const projectionStates = verifyProjection();
  const featherStates = verifyFeather();
  const composite = verifyComposite();
  const grain = verifyGrain();
  const sequential = verifySequentialTiles();
  const wiring = verifyWiring();
  return {
    states: projectionStates + featherStates + composite.states + grain.states + sequential.states,
    projectionStates,
    featherStates,
    compositeStates: composite.states,
    partialBlendWitnesses: composite.partialWitnesses,
    grainStates: grain.states,
    grainBoundedWitnesses: grain.boundedWitnesses,
    wiringBindings: wiring.bindings,
    sequentialTileStates: sequential.states,
    resetToSourceWitnesses: sequential.resetWitnesses,
    negativeControls: wiring.negativeControls + 3,
  };
}
