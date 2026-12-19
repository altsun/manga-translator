import assert from "node:assert/strict";
import { nestedLabelDuplicates } from "../../src/nested-labels.js";

const sign = { cls: "text_free", shape: "rect", x: 100, y: 100, w: 140, h: 480,
  source: "Special Interlude", text: "Một cảnh ngắn", style: {} };
const nested = { ...sign, x: 113, y: 104, w: 112, h: 41 };
const layouts = [
  [nested, true],
  [{ ...nested, x: 100, y: 148, w: 84, h: 42 }, true], // included boundary
  [{ ...nested, x: 99 }, false],
  [{ ...nested, x: 129 }, false],
  [{ ...nested, y: 99 }, false],
  [{ ...nested, y: 149 }, false],
  [{ ...nested, w: 83, h: 40 }, false],
  [{ ...nested, w: 86, h: 44 }, false],
  [{ ...nested, w: 140, h: 96 }, false],
  [{ ...nested, rot: 1 }, false],
  [{ ...nested, shape: "quad" }, false],
  [{ ...nested, w: Infinity }, false],
  [{ ...nested, w: 0 }, false],
];
const edits = [
  [r => r, true],
  [r => ({ ...r, text: r.text.normalize("NFD") }), true],
  [r => ({ ...r, source: "  Special\tInterlude " }), true],
  [r => ({ ...r, text: "Một cảnh dài" }), false],
  [r => ({ ...r, text: "" }), false],
  [r => ({ ...r, source: "Different interlude" }), false],
  [r => ({ ...r, cls: "text_bubble" }), false],
  [r => ({ ...r, cls: "manual" }), false],
  [r => ({ ...r, style: { keep: true } }), false],
  [r => ({ ...r, style: { suffix: "!" } }), false],
  [r => ({ ...r, style: { manualStyleKeys: ["size"] } }), false],
  [r => ({ ...r, translationPosition: { x: 160, y: 130 } }), false],
];
let states = 0;
for (const [child, geometricallySame] of layouts) for (const [edit, sameContent] of edits) {
  for (const reverse of [false, true]) for (const third of [false, true]) {
    const r = Object.freeze(edit(child));
    const s = Object.freeze({ ...sign });
    const pair = reverse ? [r, s] : [s, r];
    if (third) pair.push(Object.freeze({ ...sign, x: 500 }));
    const expected = geometricallySame && sameContent && !third ? [r] : [];
    assert.deepEqual([...nestedLabelDuplicates(Object.freeze(pair))], expected);
    states++;
  }
}
assert.deepEqual([...nestedLabelDuplicates([nested, { ...sign, h: 279 }])], []);
assert.deepEqual([...nestedLabelDuplicates([nested, { ...sign, translationPosition: { x: 170, y: 340 } }])], []);
console.log(`nested label presentation: ${states} bounded states and 2 parent counterexamples`);
