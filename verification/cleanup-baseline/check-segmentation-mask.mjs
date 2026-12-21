import assert from "node:assert/strict";
import { createCorpus } from "./corpus.mjs";
import { segmentationMask } from "./segmentation-mask.mjs";

const w = 40, h = 32;
const page = { x: 0, y: 0, width: w, height: h };
const glyphAt = (x, y) => y * w + x;

function scene({ paper = 249, ink = 12, extras = [] } = {}) {
  const glyphs = new Uint8Array(w * h);
  for (const left of [12, 18, 24]) {
    for (let y = 12; y < 19; y++) {
      for (let x = left; x < left + 4; x++) {
        if (x === left || y === 18) {
          glyphs[glyphAt(x, y)] = 1;
        }
      }
    }
  }
  const source = new Uint8Array(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    const dark = glyphs[p] || extras.includes(p);
    source.set([dark ? ink : paper, dark ? ink : paper, dark ? ink : paper, 255], p * 4);
  }
  return { source, glyphs };
}

const box = { x: 8, y: 8, width: 30, height: 20 };
const select = (source, keep = []) =>
  segmentationMask({ source, width: w, height: h, box, keep });

let states = 0, allowed = 0, denied = 0;
for (const [paper, ink] of [[249, 12], [255, 0], [246, 32], [248, 60]]) {
  const { source, glyphs } = scene({ paper, ink });
  const original = source.slice();
  for (let p = 0; p < glyphs.length; p++) {
    const result = select(source, [{ ...page, x: p % w, y: Math.floor(p / w), width: 1, height: 1 }]);
    if (glyphs[p]) {
      assert.equal(result.reason, "manual-keep-conflict");
      assert.equal(result.mask, null, "a keep conflict must not emit a partial mask");
      denied++;
    } else {
      assert.equal(result.reason, null);
      assert.deepEqual(result.mask, glyphs, "plain page must select exactly its source glyphs");
      allowed++;
    }
    assert.deepEqual(original, source, "source is read-only");
    states++;
  }
}

const clear = scene();
assert.deepEqual(select(clear.source).mask, clear.glyphs);
assert.deepEqual(select(clear.source, [page]).reason, "manual-keep-conflict");
const bordered = clear.source.slice();
for (let y = 0; y < h; y++) bordered.set([0, 0, 0, 255], glyphAt(2, y) * 4);
const borderedMask = select(bordered);
assert.equal(borderedMask.reason, null);
assert.deepEqual(borderedMask.mask, clear.glyphs, "boundary-connected artwork stays out of the mask");
assert.equal(select(scene({ paper: 140, ink: 0 }).source).reason, "non-flat-paper");
assert.deepEqual(select(scene({ paper: 0, ink: 255 }).source).mask, clear.glyphs,
  "white lettering on a dark page uses the same contrast threshold");
assert.equal(select(scene({ paper: 249, ink: 150 }).source).reason, "no-supported-line");
const twoLines = clear.source.slice();
for (let p = 0; p < clear.glyphs.length; p++) {
  if (clear.glyphs[p]) twoLines.set([12, 12, 12, 255], (p + 8 * w) * 4);
}
assert.equal(select(twoLines).reason, "competing-lines");
const transparent = clear.source.slice();
transparent[4 * glyphAt(5, 5) + 3] = 0;
assert.equal(select(transparent).reason, "non-opaque-or-colored");
const colored = clear.source.slice();
colored.set([249, 220, 220, 255], 4 * glyphAt(5, 5));
assert.equal(select(colored).reason, "non-opaque-or-colored");
assert.throws(() => select(clear.source, [{ ...page, width: 1, height: 1, x: w }]), /invalid segmentation-mask input/);
assert.throws(() => segmentationMask({
  source: clear.source, width: w, height: h, box: { ...box, x: -1 },
}), /invalid segmentation-mask input/);
assert.throws(() => segmentationMask({
  source: new Uint8Array(4), width: w, height: h, box,
}), /invalid segmentation-mask input/);
assert.throws(() => segmentationMask({
  source: clear.source, width: w, height: h, box, keep: "not-a-list",
}), /invalid segmentation-mask input/);

const expected = {
  plain: { crops: 16, masks: 16, selected: 3180, selectedProtected: 0, missedGlyph: 0,
    reasons: {} },
  reversed: { crops: 16, masks: 16, selected: 3180, selectedProtected: 0, missedGlyph: 0,
    reasons: {} },
  screentone: { crops: 16, masks: 16, selected: 3180, selectedProtected: 0, missedGlyph: 0,
    reasons: {} },
  "adjacent-art": { crops: 16, masks: 16, selected: 1272, selectedProtected: 0, missedGlyph: 0,
    reasons: {} },
  overlap: { crops: 16, masks: 0, selected: 0, selectedProtected: 0, missedGlyph: 0,
    reasons: { "multi-region-not-supported": 16 } },
};
const actual = {};
for (const fixture of createCorpus({ split: "dev" })) {
  const category = actual[fixture.category] ??= {
    crops: 0, masks: 0, selected: 0, selectedProtected: 0, missedGlyph: 0, reasons: {},
  };
  category.crops++;
  const original = fixture.source.slice();
  if (fixture.regions.length !== 1) {
    category.reasons["multi-region-not-supported"] =
      (category.reasons["multi-region-not-supported"] ?? 0) + 1;
    continue;
  }
  const region = fixture.regions[0];
  const result = segmentationMask({
    source: fixture.source,
    width: fixture.width,
    height: fixture.height,
    box: { x: region.x, y: region.y, width: region.width, height: region.height },
  });
  assert.deepEqual(fixture.source, original, "fixture source is read-only");
  if (!result.mask) {
    category.reasons[result.reason] = (category.reasons[result.reason] ?? 0) + 1;
    continue;
  }
  category.masks++;
  for (let p = 0; p < result.mask.length; p++) {
    category.selected += result.mask[p];
    category.selectedProtected += Number(result.mask[p] && fixture.protectedMask[p]);
    category.missedGlyph += Number(!result.mask[p] && fixture.glyphMask[p]);
  }
}
assert.deepEqual(actual, expected);
console.log({
  states, allowed, denied, categoryMasks: Object.fromEntries(
    Object.entries(actual).map(([key, value]) => [key, value.masks]),
  ),
});
