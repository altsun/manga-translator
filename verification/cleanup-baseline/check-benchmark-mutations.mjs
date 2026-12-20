import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("./score.mjs", import.meta.url), "utf8");
const bytes = (...firstChannels) => new Uint8Array(firstChannels.flatMap(v => [v, v, v, 255]));
const f = {
  width: 2, height: 1, source: bytes(2, 3), clean: bytes(7, 3),
  glyphMask: [1, 0], protectedMask: [0, 1],
};
const mutants = [
  ["residual", "counts.residual += Number(present);", "counts.residual += 0;",
    m => m.measure(f, f.source).residual, 1],
  ["art", "counts.damage += Number(!sameRGBA(output, source, p));", "counts.damage += 0;",
    m => m.measure(f, bytes(7, 5)).damage, 1],
  ["reverse", "if (!present) counts.restoredOnReverse++;", "if (present) counts.restoredOnReverse++;",
    m => m.measure(f, f.clean, f.source).restoredOnReverse, 1],
  ["threshold", "counts.residual * 200 <= counts.glyph", "counts.residual * 200 < counts.glyph",
    m => m.verdict({ processed: 1, skipped: 0 }, { residual: 1, glyph: 200, damage: 0 }), "accepted"],
  ["partial", "receipt.processed > 0 && receipt.skipped === 0", "receipt.processed > 0",
    m => m.verdict({ processed: 2, skipped: 1 }, { residual: 0, glyph: 200, damage: 0 }), "flagged"],
];
const original = await import("./score.mjs");
for (const [name, from, to, observe, expected] of mutants) {
  assert.equal(source.split(from).length, 2, `mutation site must match once: ${name}`);
  assert.equal(observe(original), expected, `valid witness: ${name}`);
  const encoded = Buffer.from(source.replace(from, to)).toString("base64");
  const mutated = await import(`data:text/javascript;base64,${encoded}`);
  assert.notEqual(observe(mutated), expected, `mutation survived: ${name}`);
}
console.log(`PASS: ${mutants.length}/${mutants.length} targeted scoring and publication mutants rejected`);
