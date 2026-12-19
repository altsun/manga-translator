import assert from "node:assert/strict";
import test from "node:test";
import { sourceMaskFromRgba } from "../src/font-match.js";
import { defaultStyle } from "../src/regions.js";
import {
  applySourceStyleToRegion,
  clearManualStyleLocks,
  inferSourceStyle,
  markManualStyleKey,
  normalizeManualStyleKeys,
} from "../src/source-style.js";

function styledFixture({
  width = 90,
  height = 40,
  background = [60, 60, 60],
  fill = [255, 255, 255],
  outline = [0, 0, 0],
  outlineWidth = 2,
  lean = 0,
  grain = true,
} = {}) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const foreground = new Uint8Array(width * height);
  const fillMask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const delta = grain ? ((x * 7 + y * 11) % 13) - 6 : 0;
      const color = background.map((channel) => Math.max(0, Math.min(255, channel + delta)));
      rgba.set([...color, 255], (y * width + x) * 4);
    }
  }
  const centerY = height / 2;
  for (const left of [20, 40, 60]) {
    for (let y = 10; y < 30; y++) {
      for (let x = left; x < left + 5; x++) {
        const xx = x + Math.round(lean * (centerY - y));
        if (xx >= 0 && xx < width) fillMask[y * width + xx] = 1;
      }
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!fillMask[y * width + x]) continue;
      foreground[y * width + x] = 1;
      rgba.set([...fill, 255], (y * width + x) * 4);
      for (let dy = -outlineWidth; dy <= outlineWidth; dy++) {
        for (let dx = -outlineWidth; dx <= outlineWidth; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || xx >= width || yy < 0 || yy >= height ||
              fillMask[yy * width + xx]) continue;
          rgba.set([...outline, 255], (yy * width + xx) * 4);
        }
      }
    }
  }
  return { rgba, foreground, width, height };
}

test("source style infers white fill, black outline and italic from the screenshot-like crop", () => {
  const { rgba, foreground, width, height } = styledFixture({ lean: 0.22 });
  assert.deepEqual(inferSourceStyle(rgba, width, height, foreground), {
    color: "#ffffff",
    outline: true,
    outlineColor: "#000000",
    outlineWidth: 4,
    italic: true,
  });
  const mask = sourceMaskFromRgba(rgba, width, height);
  assert.equal(mask.ok, true);
  assert.deepEqual(mask.style, {
    color: "#ffffff",
    outline: true,
    outlineColor: "#000000",
    outlineWidth: 4,
    italic: true,
  });
});

test("plain dark lettering on light paper keeps its fill without inventing an outline", () => {
  const { rgba, foreground, width, height } = styledFixture({
    background: [250, 250, 250],
    fill: [32, 32, 32],
    outlineWidth: 0,
    grain: false,
  });
  const style = inferSourceStyle(rgba, width, height, foreground);
  assert.equal(style.color, "#202020");
  assert.equal(style.outline, false);
  assert.equal(style.outlineWidth, 0);
  assert.equal(style.italic, false);
});

test("manual color, outline and italic fields survive automatic matching until a forced re-match", () => {
  const region = {
    custom: false,
    style: { ...defaultStyle(32), color: "#222222", italic: false },
  };
  markManualStyleKey(region.style, "color");
  markManualStyleKey(region.style, "italic");
  markManualStyleKey(region.style, "ignored");
  assert.deepEqual(region.style.manualStyleKeys, ["color", "italic"]);
  const inferred = {
    color: "#ffffff",
    outline: true,
    outlineColor: "#000000",
    outlineWidth: 6,
    italic: true,
  };
  assert.equal(applySourceStyleToRegion(region, inferred, { preferredSize: 32 }), 3);
  assert.equal(region.style.color, "#222222");
  assert.equal(region.style.italic, false);
  assert.equal(region.style.outline, true);
  assert.equal(region.style.outlineColor, "#000000");
  assert.equal(region.style.outlineWidth, 6);
  assert.equal(region.custom, true);
  assert.deepEqual(region.style.manualStyleKeys, ["color", "italic"]);

  assert.equal(applySourceStyleToRegion(region, inferred, { force: true, preferredSize: 32 }), 2);
  assert.equal(region.style.color, "#ffffff");
  assert.equal(region.style.italic, true);
  assert.deepEqual(region.style.manualStyleKeys, ["color", "italic"]);

  clearManualStyleLocks(region.style);
  assert.equal(region.style.manualStyleKeys, undefined);
});

test("manual style-key normalization ignores unknown or malformed values", () => {
  assert.deepEqual(normalizeManualStyleKeys(["italic", "bogus", "color", "italic"]), ["color", "italic"]);
  assert.deepEqual(normalizeManualStyleKeys(null), []);
  assert.deepEqual(normalizeManualStyleKeys("color"), []);
});

function screentoneHaloFixture() {
  const width = 90;
  const height = 40;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const tone = x % 8 < 3 ? 25 : 250;
    rgba.set([tone, tone, tone, 255], (y * width + x) * 4);
  }
  for (const left of [20, 40, 60]) {
    for (let y = 7; y < 33; y++) for (let x = left - 3; x < left + 8; x++) {
      rgba.set([255, 255, 255, 255], (y * width + x) * 4);
    }
    for (let y = 10; y < 30; y++) for (let x = left; x < left + 5; x++) {
      rgba.set([0, 0, 0, 255], (y * width + x) * 4);
    }
  }
  return { rgba, width, height };
}

test("halo style inference finds the white outline over screentone", () => {
  const { rgba, width, height } = screentoneHaloFixture();
  const mask = sourceMaskFromRgba(rgba, width, height);
  assert.equal(mask.ok, true, mask.reason);
  assert.equal(mask.style.color, "#000000");
  assert.equal(mask.style.outline, true);
  assert.equal(mask.style.outlineColor, "#ffffff");
  assert.equal(mask.style.outlineWidth, 4);
});

test("a white outline is not inferred when white paper continues past the glyph ring", () => {
  const { rgba, foreground, width, height } = styledFixture({
    background: [250, 250, 250],
    fill: [24, 24, 24],
    outlineWidth: 0,
    grain: false,
  });
  const style = inferSourceStyle(rgba, width, height, foreground);
  assert.equal(style.outline, false);
  assert.equal(style.outlineWidth, 0);
});
