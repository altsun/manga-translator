import assert from "node:assert/strict";
import { inkMaskRuns } from "../../src/ink-mask.js";
import { flatPaperColor } from "../../src/flat-paper.js";
import {
  balloonFringePaperColor, balloonMaskPlan, balloonPaperColor,
} from "../../src/reconstruct-cleanup.js";
import { denseBalloon } from "./fixture.mjs";

const plan = (f) => {
  const legacy = inkMaskRuns(f.original, f.w, f.h, { inpaintFringe: true, focus: f.focus, adaptivePolarity: true });
  return { legacy, selection: balloonMaskPlan(f.original, f.w, f.h, f.focus, legacy) };
};
let states = 0, witnesses = 0;
for (const mirror of [false, true]) {
  for (const paper of [247, 250, 255]) {
    for (const donor of ["scanner", "colored", "dark", "transparent"]) {
      for (let seed = 0; seed < 64; seed++) {
        const f = denseBalloon({ paper, donor, mirror, seed });
        const { legacy, selection } = plan(f);
        const runs = selection?.runs;
        const swatch = balloonFringePaperColor(f.original, f.w, f.h, runs);
        const expectedClass = paper === 255 && donor === "scanner";
        assert.ok(!swatch || expectedClass, "mixed, off-white or translucent local donors must not get white paint");
        if (swatch) {
          assert.deepEqual(swatch, [255,255,255]);
          assert.equal(selection.legacyConflict, false);
          const picked = new Uint8Array(f.w * f.h);
          for (const [x,y,n] of runs) picked.fill(1, y*f.w+x, y*f.w+x+n);
          assert.deepEqual(picked, f.expected, "every and only glyph pixel may change");
          if (!flatPaperColor(f.original, f.w, f.h, legacy, { allowQuantized: true }) &&
              !balloonPaperColor(f.original, f.w, f.h, runs)) witnesses++;
        }
        states++;
      }
    }
  }
}
const witness = denseBalloon();
const { legacy, selection: { runs, legacyConflict } } = plan(witness);
assert.equal(legacyConflict, false);
assert.equal(flatPaperColor(witness.original, witness.w, witness.h, legacy, { allowQuantized: true }), null);
assert.equal(balloonPaperColor(witness.original, witness.w, witness.h, runs), null);
assert.deepEqual(balloonFringePaperColor(witness.original, witness.w, witness.h, runs), [255,255,255]);
assert.equal(balloonFringePaperColor(witness.original, witness.w, witness.h, [[witness.w - 1,12,2]]), null);
for (const donor of ["colored", "dark", "transparent"]) {
  const f = denseBalloon({ donor });
  assert.equal(balloonFringePaperColor(f.original, f.w, f.h, runs), null,
    "a fixed valid mask may not disguise an unsafe donor");
}

// Independently author a coherent 7×7 inner field and a 3×3 glyph.
// Extending the donor radius must not trade that real paper tone for white.
let coherentStates = 0;
for (const cx of [21, 38, 63]) for (const cy of [21, 32, 43]) {
  const w = 96, h = 64, expectedRuns = Array.from({ length: 3 }, (_, dy) => [cx - 1, cy - 1 + dy, 3]);
  const tones = [247, 248, 249, 250, 251, 252, 253, 254, 255];
  const fields = [...tones.map(tone => [tone, tone]), ...tones.slice(0, 7).map(tone => [tone, tone + 1])];
  for (const [paper, alternate] of fields) {
    const image = new Uint8ClampedArray(4 * w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const radius = Math.max(Math.abs(x - cx), Math.abs(y - cy));
      const value = x < 4 ? 30 : radius <= 1 ? 20 :
        x === cx - 2 && y === cy ? 246 : radius <= 3 ? ((x + y) % 2 ? alternate : paper) : 255;
      image.set([value, value, value, 255], 4 * (y * w + x));
    }
    const color = balloonFringePaperColor(image, w, h, expectedRuns);
    assert.deepEqual(color, paper === 255 ? [255,255,255] : null,
      "distant white must not erase coherent off-white paper");
    coherentStates++;
  }
}
assert.ok(witnesses >= 2);
console.log(`Balloon fringe paper: ${states} bounded states, ${witnesses} new-route witnesses, 4 direct negative controls, and ${coherentStates} inner-field states.`);
