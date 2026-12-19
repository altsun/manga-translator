import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inkMaskRuns } from "../../src/ink-mask.js";

const key = (x, y) => `${x},${y}`;

function selected(runs) {
  const cells = new Set();
  for (const [x, y, length] of runs || []) {
    for (let offset = 0; offset < length; offset++) cells.add(key(x + offset, y));
  }
  return cells;
}

function outlinedFixture({
  width = 24,
  height = 16,
  background = 60,
  x = 8,
  y = 5,
  w = 3,
  h = 4,
  outline = 2,
} = {}) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const grain = ((col * 5 + row * 7) % 9) - 4;
      const tone = Math.max(0, Math.min(255, background + grain));
      rgba.set([tone, tone, tone, 255], (row * width + col) * 4);
    }
  }
  for (let yy = y - outline; yy < y + h + outline; yy++) {
    for (let xx = x - outline; xx < x + w + outline; xx++) {
      if (xx < 1 || yy < 1 || xx >= width - 1 || yy >= height - 1) continue;
      rgba.set([0, 0, 0, 255], (yy * width + xx) * 4);
    }
  }
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      rgba.set([255, 255, 255, 255], (yy * width + xx) * 4);
    }
  }
  return rgba;
}

function expectedDilation(width, height, x, y, w, h, reach) {
  const cells = new Set();
  for (let yy = 1; yy < height - 1; yy++) {
    for (let xx = 1; xx < width - 1; xx++) {
      const dx = xx < x ? x - xx : xx >= x + w ? xx - (x + w - 1) : 0;
      const dy = yy < y ? y - yy : yy >= y + h ? yy - (y + h - 1) : 0;
      if (Math.max(dx, dy) <= reach) cells.add(key(xx, yy));
    }
  }
  return cells;
}

export function verifyAdaptiveInkPolicy() {
  const width = 24;
  const height = 16;
  let states = 0;
  let transitions = 0;
  let outlineWitnesses = 0;
  for (const background of [40, 60, 80]) {
    for (const x of [5, 8, 11]) {
      for (const y of [4, 6, 8]) {
        for (const w of [1, 2, 3]) {
          for (const h of [3, 4, 5]) {
            for (const outline of [0, 1, 2, 3]) {
              const rgba = outlinedFixture({ width, height, background, x, y, w, h, outline });
              const focus = { x: 3, y: 2, w: 18, h: 12 };
              assert.equal(
                inkMaskRuns(rgba, width, height, { inpaintFringe: true, focus }),
                null,
                "the legacy dark-on-light mask must miss light outlined text",
              );
              for (const inpaintFringe of [false, true]) {
                const reach = inpaintFringe ? 4 : 2;
                const runs = inkMaskRuns(rgba, width, height, {
                  adaptivePolarity: true,
                  inpaintFringe,
                  focus,
                });
                assert.deepEqual(
                  selected(runs),
                  expectedDilation(width, height, x, y, w, h, reach),
                  `adaptive mask mismatch for x=${x} y=${y} w=${w} h=${h} outline=${outline} reach=${reach}`,
                );
                if (outline > 0) outlineWitnesses++;
                states++;
                transitions++;
              }
            }
          }
        }
      }
    }
  }

  // A one-pixel white i-dot is valid lettering when surrounded by a dark
  // outline; the full outline reach must be retained for it.
  const dot = outlinedFixture({ background: 60, x: 11, y: 7, w: 1, h: 1, outline: 3 });
  const dotRuns = selected(inkMaskRuns(dot, width, height, {
    adaptivePolarity: true,
    inpaintFringe: true,
    focus: { x: 3, y: 2, w: 18, h: 12 },
  }));
  assert.deepEqual(dotRuns, expectedDilation(width, height, 11, 7, 1, 1, 4));

  // Border-connected bright artwork is rejected; interior outlined glyphs
  // remain selectable in the same crop.
  const borderArt = outlinedFixture({ background: 60, x: 9, y: 5, w: 3, h: 4, outline: 2 });
  for (let y = 0; y < height; y++) borderArt.set([245, 245, 245, 255], (y * width + 1) * 4);
  const withArt = selected(inkMaskRuns(borderArt, width, height, {
    adaptivePolarity: true,
    inpaintFringe: true,
    focus: { x: 3, y: 2, w: 18, h: 12 },
  }));
  assert.ok(withArt.has(key(9, 5)));
  assert.equal(withArt.has(key(1, 10)), false, "border-connected bright artwork must stay untouched");
  const artOnly = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) artOnly.set([60, 60, 60, 255], i * 4);
  for (let yy = 0; yy < 4; yy++) artOnly.set([240, 240, 240, 255], yy * width * 4);
  assert.equal(inkMaskRuns(artOnly, width, height, {
    adaptivePolarity: true,
    inpaintFringe: true,
  }), null, "a crop with only border-connected bright artwork has no sparse light mask");

  // Large bright regions hit the bounded budget instead of becoming a full-box mask.
  const oversized = outlinedFixture({ x: 3, y: 3, w: 14, h: 10, outline: 0 });
  assert.equal(inkMaskRuns(oversized, width, height, {
    adaptivePolarity: true,
    inpaintFringe: true,
  }), null, "oversized bright cores must fail closed to the bounded cleanup fallback");

  // Dark-on-light input keeps its ordinary priority and exact byte-level layout.
  const darkOnLight = new Uint8ClampedArray(width * height * 4).fill(255);
  darkOnLight.fill(0, (5 * width + 9) * 4, (5 * width + 9) * 4 + 3);
  darkOnLight.fill(0, (5 * width + 10) * 4, (5 * width + 10) * 4 + 3);
  const ordinary = inkMaskRuns(darkOnLight, width, height, { inpaintFringe: true });
  assert.ok(ordinary);
  assert.deepEqual(
    inkMaskRuns(darkOnLight, width, height, { inpaintFringe: true, adaptivePolarity: true }),
    ordinary,
    "adaptive mode must preserve the ordinary dark-on-light result",
  );

  // Dark SFX lettering with a white halo over vertical screentone: the
  // paper-brightness gate rejects this crop, so adaptive mode retries the
  // bounded dark components and dilates over the white outline only.
  {
    const w = 72, h = 40;
    const screen = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const tone = x % 6 < 2 ? 250 : 25;
      screen.set([tone, tone, tone, 255], (y * w + x) * 4);
    }
    for (let y = 10; y < 30; y++) for (let x = 29; x < 43; x++) {
      screen.set([255, 255, 255, 255], (y * w + x) * 4);
    }
    for (let y = 14; y < 26; y++) for (let x = 33; x < 39; x++) {
      screen.set([0, 0, 0, 255], (y * w + x) * 4);
    }
    const focus = { x: 24, y: 6, w: 26, h: 28 };
    assert.equal(inkMaskRuns(screen, w, h, { inpaintFringe: true, focus }), null,
      "the paper-brightness gate must still reject the busy screentone crop");
    const cells = selected(inkMaskRuns(screen, w, h, {
      inpaintFringe: true, focus, adaptivePolarity: true,
    }));
    assert.ok(cells.has(key(35, 20)), "the dark glyph core must be admitted");
    for (let y = 10; y < 30; y++) for (let x = 29; x < 43; x++) {
      assert.ok(cells.has(key(x, y)), `white halo pixel ${x},${y} must be dilated over`);
    }
    assert.equal(cells.has(key(5, 20)), false, "distant screentone stays untouched");
    assert.equal(cells.has(key(35, 5)), false, "the crop border stays untouched");
    assert.ok(cells.size * 100 < w * h * 60, "the halo mask must stay bounded below the full box");
  }

  const inpaint = readFileSync(new URL("../../src/inpaint.js", import.meta.url), "utf8");
  const checkWiring = (source) => {
    assert.match(
      source,
      /inkMaskRuns\(pixels, cropBox\.w, cropBox\.h, \{\s*inpaintFringe: true,\s*focus: cropBox\.focus,\s*adaptivePolarity: true,/u,
      "AI cleanup must enable adaptive polarity for detected text",
    );
  };
  checkWiring(inpaint);
  assert.throws(
    () => checkWiring(inpaint.replace(/\s*adaptivePolarity: true,/u, "")),
    "removing adaptive polarity from the production inpaint call must be rejected",
  );

  return {
    states,
    transitions,
    outlineWitnesses,
    negativeControls: 4,
  };
}
