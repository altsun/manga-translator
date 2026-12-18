import assert from "node:assert/strict";
import test from "node:test";
import {
  MATCH_ACCEPT_SCORE,
  applyFontMatchToRegion,
  autoFontEnabled,
  chooseBestFontMatch,
  compareMasks,
  normalizeAlphaMask,
  sourceMaskFromRgba,
} from "../src/font-match.js";
import { defaultStyle } from "../src/regions.js";

function rgbaMask(width, height, paint, { background = 255, foreground = 15 } = {}) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = background;
    data[i + 3] = 255;
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!paint(x, y)) continue;
      const i = (y * width + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = foreground;
    }
  }
  return data;
}

function alphaShape(width, height, paint) {
  const alpha = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (paint(x, y)) alpha[y * width + x] = 255;
  }
  return alpha;
}

const twoBars = (x, y) =>
  (x >= 8 && x <= 11 && y >= 8 && y <= 24) ||
  (x >= 20 && x <= 23 && y >= 8 && y <= 24) ||
  (x >= 8 && x <= 23 && y >= 15 && y <= 19);

test("source mask extraction normalizes dark-on-light and light-on-dark lettering", () => {
  const width = 40;
  const height = 36;
  const darkOnLight = sourceMaskFromRgba(
    rgbaMask(width, height, twoBars), width, height,
  );
  const lightOnDark = sourceMaskFromRgba(
    rgbaMask(width, height, twoBars, { background: 20, foreground: 235 }), width, height,
  );
  assert.equal(darkOnLight.ok, true);
  assert.equal(lightOnDark.ok, true);
  assert.ok(darkOnLight.aspect > 0.5 && darkOnLight.aspect < 2);
  assert.ok(compareMasks(darkOnLight, lightOnDark).score < 0.02);
});

test("source mask rejects blank, low-contrast and border-frame crops", () => {
  const width = 40;
  const height = 36;
  const blank = rgbaMask(width, height, () => false);
  assert.equal(sourceMaskFromRgba(blank, width, height).reason, "low-contrast");
  const low = rgbaMask(width, height, twoBars, { background: 150, foreground: 130 });
  assert.equal(sourceMaskFromRgba(low, width, height).reason, "low-contrast");
  const frame = rgbaMask(width, height, (x, y) =>
    x === 0 || y === 0 || x === width - 1 || y === height - 1);
  assert.equal(sourceMaskFromRgba(frame, width, height).reason, "no-isolated-glyphs");
  assert.equal(sourceMaskFromRgba(new Uint8ClampedArray(8), width, height).reason, "invalid-crop");
});

test("prototype alpha masks normalize and reject empty shapes", () => {
  const width = 40;
  const height = 36;
  const proto = normalizeAlphaMask(alphaShape(width, height, twoBars), width, height);
  const source = sourceMaskFromRgba(rgbaMask(width, height, twoBars), width, height);
  assert.equal(proto.ok, true);
  assert.ok(compareMasks(source, proto).score < 0.03);
  assert.equal(normalizeAlphaMask(new Uint8Array(width * height), width, height).reason, "empty-prototype");
});

test("comparison is symmetric, zero for an identical shape and higher for unrelated ink", () => {
  const width = 40;
  const height = 36;
  const a = normalizeAlphaMask(alphaShape(width, height, twoBars), width, height);
  const b = normalizeAlphaMask(alphaShape(width, height, (x, y) =>
    x >= 8 && x <= 24 && y >= 8 && y <= 24 &&
    (x <= 10 || x >= 22 || y <= 10 || y >= 22)), width, height);
  const aa = compareMasks(a, a);
  const ab = compareMasks(a, b);
  const ba = compareMasks(b, a);
  assert.equal(aa.score, 0);
  assert.ok(Math.abs(ab.score - ba.score) < 1e-12);
  assert.ok(ab.score > 0.25);
  assert.ok(ab.score <= 1);
});

test("font choice selects the closest accepted candidate and fails closed above the cap", () => {
  const width = 40;
  const height = 36;
  const source = sourceMaskFromRgba(rgbaMask(width, height, twoBars), width, height);
  const close = normalizeAlphaMask(alphaShape(width, height, twoBars), width, height);
  const far = normalizeAlphaMask(alphaShape(width, height, (x, y) =>
    x >= 8 && x <= 24 && y >= 8 && y <= 24 &&
    (x <= 10 || x >= 22 || y <= 10 || y >= 22)), width, height);
  const best = chooseBestFontMatch(source, [
    { family: "far", label: "Far", weight: "400", mask: far },
    { family: "close", label: "Close", weight: "700", mask: close },
  ]);
  assert.equal(best.family, "close");
  assert.equal(best.weight, "700");
  assert.equal(best.accepted, true);
  assert.ok(best.score <= MATCH_ACCEPT_SCORE);
  assert.equal(best.ranked.length, 2);
  assert.equal(chooseBestFontMatch(source, [], {}), null);
  assert.equal(
    chooseBestFontMatch(source, [
      { family: "far", weight: "400", mask: far },
    ], { maxScore: 0 }).accepted,
    false,
  );
});

test("accepted matches alter only font style; rejected matches leave the region intact", () => {
  const region = {
    custom: false,
    source: "Seal",
    text: "Hải cẩu",
    style: { ...defaultStyle(40), color: "#224466", family: "'Be Vietnam Pro', sans-serif" },
  };
  const before = structuredClone(region);
  const rejected = {
    region,
    text: "Seal",
    pick: { accepted: false, family: "'Pangolin', sans-serif", weight: "400" },
  };
  assert.equal(applyFontMatchToRegion(region, rejected, 24), 0);
  assert.deepEqual(region, before);
  const accepted = {
    region,
    text: "Seal",
    pick: { accepted: true, family: "'Pangolin', sans-serif", weight: "400" },
  };
  assert.equal(applyFontMatchToRegion(region, accepted, 24), 1);
  assert.equal(region.style.family, "'Pangolin', sans-serif");
  assert.equal(region.style.weight, "400");
  assert.equal(region.style.size, 24);
  assert.equal(region.style.color, "#224466");
  assert.equal(region.style.fontMatchSource, "Seal");
  assert.equal(region.source, "Seal");
  assert.equal(region.text, "Hải cẩu");
  assert.equal(region.custom, true);
});

test("automatic font preference defaults on for new and legacy settings", () => {
  assert.equal(autoFontEnabled({}), true);
  assert.equal(autoFontEnabled({ autoFont: true }), true);
  assert.equal(autoFontEnabled({ autoFont: false }), false);
});

test("accepted font matches also apply unlocked source color, outline and italic", () => {
  const region = {
    custom: false,
    source: "Chapter 1",
    text: "Chương 1",
    style: {
      ...defaultStyle(36),
      color: "#224466",
      italic: false,
      manualStyleKeys: ["color"],
    },
  };
  const match = {
    region,
    text: "Chapter 1",
    pick: { accepted: true, family: "'Pangolin', sans-serif", weight: "400" },
    style: {
      color: "#ffffff",
      outline: true,
      outlineColor: "#000000",
      outlineWidth: 6,
      italic: true,
    },
  };
  assert.equal(applyFontMatchToRegion(region, match, 36), 1);
  assert.equal(region.style.family, "'Pangolin', sans-serif");
  assert.equal(region.style.weight, "400");
  assert.equal(region.style.color, "#224466");
  assert.equal(region.style.italic, true);
  assert.equal(region.style.outline, true);
  assert.equal(region.style.outlineColor, "#000000");
  assert.equal(region.style.outlineWidth, 6);
  assert.equal(region.style.fontMatchSource, "Chapter 1");
  assert.equal(region.style.styleMatchSource, "Chapter 1");

  assert.equal(applyFontMatchToRegion(region, match, 36, { forceStyle: true }), 1);
  assert.equal(region.style.color, "#ffffff");
  assert.deepEqual(region.style.manualStyleKeys, ["color"]);
});

test("a readable crop can match its style even when no built-in font is accepted", () => {
  const region = {
    custom: false,
    source: "Chapter 1",
    text: "Chương 1",
    style: defaultStyle(36),
  };
  const before = structuredClone(region);
  const match = {
    region,
    text: "Chapter 1",
    pick: { accepted: false, family: "'Pangolin', sans-serif", weight: "700" },
    style: {
      color: "#ffffff",
      outline: true,
      outlineColor: "#000000",
      outlineWidth: 6,
      italic: true,
    },
  };
  assert.equal(applyFontMatchToRegion(region, match, 36), 1);
  assert.equal(region.style.color, "#ffffff");
  assert.equal(region.style.outline, true);
  assert.equal(region.style.italic, true);
  assert.equal(region.style.family, before.style.family);
  assert.equal(region.style.weight, before.style.weight);
  assert.equal(region.style.fontMatchSource, undefined);
  assert.equal(region.style.styleMatchSource, "Chapter 1");
});
