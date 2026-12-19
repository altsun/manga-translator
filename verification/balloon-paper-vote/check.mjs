import assert from "node:assert/strict";
import { balloonInk, balloonPaperColor } from "../../src/reconstruct-cleanup.js";
import { onPaper } from "./fixture.mjs";

// Independent scene oracle: the generator supplies a clean layer and a
// separately defined glyph silhouette, never derived from production masks.
const palette = [245,246,247,248,249,250,251,252,253,254,255];
const rings = ["good","weak","one-sided","gray","rgba","colored"];
let accepted = 0, deferred = 0;
const args = f => [f.original, f.w, f.h, f.runs];
function expectAt(f, observed, expected) {
  if (!expected) return assert.equal(observed, null, "ambiguous paper must defer");
  assert.deepEqual(observed, expected, "corroborated singleton must bypass generative erasure");
  const out = f.original.slice();
  for (const [x,y,n] of f.runs) for (let dx=0;dx<n;dx++) out.set(observed,4*(y*f.w+x+dx));
  assert.deepEqual(out, f.truth, "every source glyph is erased; every other pixel is unchanged");
}

for (const paper of palette) for (const ring of rings) for (const offset of [-3,-2,-1])
  for (const second of [false,true]) for (const flip of [false,true]) {
    const f = onPaper({paper,ring,offset,second,flip});
    const corroborated = paper >= 253 && ring === "good" && offset === -1 && !second;
    expectAt(f, balloonPaperColor(...args(f)), corroborated ? [paper,paper,paper] : null);
    if (corroborated) {
      accepted++;
      const detected = balloonInk(f.original, f.w, f.h, f.focus);
      assert.ok(detected?.length);
      assert.deepEqual(balloonPaperColor(f.original,f.w,f.h,detected), [paper,paper,paper]);
      const got = f.original.slice();
      for (const [x,y,n] of detected) for (let dx=0;dx<n;dx++) got.set([paper,paper,paper],4*(y*f.w+x+dx));
      assert.deepEqual(got,f.truth,"real contour mask also preserves unselected art");
    } else deferred++;
  }
for (const inner of ["inconsistent","nonpaper"]) {
  const f=onPaper({inner}); expectAt(f,balloonPaperColor(...args(f)),null);
}
const ordinary = onPaper({offset:0}), good = onPaper(), bad = onPaper({ring:"gray"});
expectAt(ordinary,balloonPaperColor(...args(ordinary)),[255,255,255]);
// Sensitivity controls: dropping the new branch loses the witness; accepting
// every near tie admits protected artwork; broad painting alters known paper.
assert.throws(()=>expectAt(good,null,[255,255,255]));
assert.throws(()=>expectAt(bad,[255,255,255],null));
const broad = good.original.slice();
for(let y=good.focus.y;y<good.focus.y+good.focus.h;y++) for(let x=good.focus.x;x<good.focus.x+good.focus.w;x++)
  broad.set([255,255,255],4*(y*good.w+x));
assert.notDeepEqual(broad,good.truth);
assert.ok(accepted && deferred);
console.log({states:accepted+deferred,accepted,deferred,controls:3});
