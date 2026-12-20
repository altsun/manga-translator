// Bounded exhaustive check of the measurement contract, not of LaMa quality.
import assert from "node:assert/strict";
import { measure, verdict } from "./score.mjs";

const colors = { source: [15, 0, 1, 255], clean: [180, 70, 71, 255], other: [180, 70, 72, 255] };
const labels = ["glyph", "protected", "other"];
const states = Object.keys(colors);
const vectors = (choices, n) => n ? choices.flatMap(x => vectors(choices, n - 1).map(xs => [x, ...xs])) : [[]];
const bytes = names => Uint8Array.from(names.flatMap(x => colors[x]));
let models = 0;
for (const order of vectors(labels, 3).filter(xs => xs.includes("glyph") && xs.includes("protected"))) {
  const f = {
    width: 3, height: 1, source: bytes(order.map(() => "source")),
    clean: bytes(order.map(l => l === "glyph" ? "clean" : "source")),
    glyphMask: order.map(l => Number(l === "glyph")), protectedMask: order.map(l => Number(l === "protected")),
  };
  for (const fwd of vectors(states, 3)) for (const rev of [null, ...vectors(states, 3)]) {
    // Reference oracle counts symbolic tags; it never indexes RGBA or calls the production code.
    const indices = state => order.flatMap((label, i) => label === state ? [i] : []);
    const glyphs = indices("glyph");
    const art = indices("protected");
    const count = (xs, pred) => xs.filter(pred).length;
    assert.deepEqual(measure(f, bytes(fwd), rev && bytes(rev)), {
      glyph: glyphs.length, residual: count(glyphs, i => fwd[i] === "source"),
      glyphNotClean: count(glyphs, i => fwd[i] !== "clean"),
      protected: art.length, damage: count(art, i => fwd[i] !== "source"),
      reverseResidual: rev && count(glyphs, i => rev[i] === "source"),
      reverseDamage: rev && count(art, i => rev[i] !== "source"),
      restoredOnReverse: rev && count(glyphs, i => fwd[i] !== "source" && rev[i] === "source"),
    });
    models++;
  }
}
for (const [glyph, residual, expect] of [[199, 1, "missed"], [200, 1, "accepted"], [201, 1, "accepted"], [200, 2, "missed"]]) {
  assert.equal(verdict({ processed: 1, skipped: 0 }, { glyph, residual, damage: 0 }), expect);
}
const witness = { width: 3, height: 1,
  source: bytes(["source", "source", "source"]), clean: bytes(["clean", "source", "source"]),
  glyphMask: [1, 0, 0], protectedMask: [0, 1, 0] };
const complete = { processed: 1, skipped: 0 };
assert.equal(verdict(complete, measure(witness, witness.clean)), "accepted", "known-good exact PNG oracle");
assert.equal(verdict(complete, measure(witness, witness.source)), "missed", "residual stroke control");
assert.equal(verdict(complete, measure(witness, bytes(["clean", "other", "source"]))), "missed", "damaged art control");
assert.equal(measure(witness, witness.clean, witness.source).restoredOnReverse, 1, "order restoration control");
assert.equal(verdict({ processed: 1, skipped: 1 }, measure(witness, witness.clean)), "flagged", "partial publication control");
assert.equal(verdict(null, null), "flagged", "model refusal control");
assert.throws(() => measure({ ...witness, glyphMask: [1, 1, 0] }, witness.clean), /inconsistent/);
assert.throws(() => measure(witness, new Uint8Array(4)), /dimensions/);
assert.throws(() => verdict({ processed: NaN, skipped: 0 }, null), /receipt/);
console.log(`PASS: ${models} independently labelled raster cases; threshold and negative controls`);
