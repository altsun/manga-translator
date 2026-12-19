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
assert.ok(witnesses >= 2);
console.log(`Balloon fringe paper: ${states} bounded states, ${witnesses} new-route witnesses, and 4 direct negative controls.`);
