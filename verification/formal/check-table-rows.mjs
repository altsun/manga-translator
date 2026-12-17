// Bounded exhaustive ownership check over the production detector preparation,
// region builder (including padding/NMS), and Gemini target selection.
// See SPEC.md for the finite alphabet and the independent geometric oracle.
import assert from "node:assert/strict";
import { splitTextDetectionRows } from "../../src/detection-rows.js";
import { buildRegions } from "../../src/regions.js";
import { geminiTargets } from "../../src/gemini-batch.js";

const width = 140, height = 96;
const ys = [12, 42, 72];
const columns = [[8, 24], [48, 48], [120, 8]];
// Ground truth is specified BEFORE producing alternative detection hypotheses.
// These are inclusive pixel centers of opaque synthetic text rectangles.
const truth = ys.flatMap((y, row) => columns.map(([x, w], column) =>
  ({ row, column, x, y, w, h: 8 })));
function page(inverted) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const background = inverted ? 0 : 255;
  for (let k = 0; k < pixels.length; k += 4) pixels.set([background, background, background, 255], k);
  const fg = 255 - background;
  for (const { x, y, w, h } of truth) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      pixels.set([fg, fg, fg, 255], (j * width + i) * 4);
    }
  }
  return (x, y, w, h) => {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let j = 0; j < h; j++) {
      const start = ((y + j) * width + x) * 4;
      out.set(pixels.subarray(start, start + w * 4), j * w * 4);
    }
    return out;
  };
}

function verify(regions, labels) {
  const owners = new Map();
  for (const cell of truth) {
    const touching = regions.filter(r => r.x < cell.x + cell.w && r.x + r.w > cell.x &&
      r.y < cell.y + cell.h && r.y + r.h > cell.y);
    assert.equal(touching.length, 1, "exactly one owner");
    const r = touching[0];
    assert.ok(r.x <= cell.x && r.x + r.w >= cell.x + cell.w &&
      r.y <= cell.y && r.y + r.h >= cell.y + cell.h, "complete ink coverage");
    assert.ok(r.y >= cell.y - 3 && r.y + r.h <= cell.y + cell.h + 3, "single baseline");
    owners.set(cell, r);
  }
  assert.equal(new Set(owners.values()).size, regions.length, "no empty targets");
  for (const label of labels) {
    const title = truth[label.row * 3 + 1];
    assert.notEqual(owners.get(label), owners.get(title), "separate detected column");
  }
  for (const a of regions) for (const b of regions) {
    if (a === b) continue;
    assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
      "disjoint padded regions");
  }
}

const box = (x, y, w, h, score) => ({ cls: "text_free", x, y, w, h, score });
let states = 0, separated = 0, grouped = 0;
for (const inverted of [false, true]) {
  const read = page(inverted);
  for (const edge of [0, 2]) for (const block of [false, true]) {
    for (const score of [0.6, 0.95]) for (const reverse of [false, true]) {
      // One recurring edge label. Each row independently may also have
      // an explicit title, opposite edge, both, or neither.
      for (let mask = 0; mask < 64; mask++) {
        const dets = block ? [box(4, 4, 128, 86, score)] : ys.map(y => box(8, y, 120, 8, score));
        const labels = [];
        for (const cell of truth) {
          const { row, column, x, y, w, h } = cell;
          if (column !== edge && !(mask & ((column === 1 ? 1 : 2) << (2 * row)))) continue;
          dets.push(box(x - 1, y - 2, w + 2, h + 4, 0.8));
          if (column !== 1) labels.push(cell);
        }
        if (reverse) dets.reverse();
        const before = structuredClone(dets);
        const split = splitTextDetectionRows(dets, width, height, read);
        const targets = geminiTargets(buildRegions(split));
        verify(targets, labels);
        assert.deepEqual(dets, before, "no detection mutations");
        if (targets.length === 9) separated++;
        if (targets.length === 6) grouped++;
        states++;
      }
    }
  }
}
assert.deepEqual([states, separated, grouped], [2048, 256, 256], "witnesses of both branches");

// Known-good reference layout and deliberate one-fault controls. Reject only
// an assertion for that property, never an unrelated error or skipped run.
const reference = truth.map(({ x, y, w, h }) => ({ x, y, w, h }));
verify(reference, truth.filter(c => c.column !== 1));
const mutants = [
  [[...reference, reference[0]], "exactly one owner"],
  [reference.slice(1), "exactly one owner"],
  [[{ ...reference[0], w: 4 }, ...reference.slice(1)], "complete ink coverage"],
  [[{ ...reference[0], h: 20 }, ...reference.slice(1)], "single baseline"],
  [[{ ...reference[0], w: 88 }, ...reference.slice(2)], "separate detected column"],
];
for (const [mutant, reason] of mutants) {
  assert.throws(() => verify(mutant, [truth[0]]),
    e => e instanceof assert.AssertionError && e.message.startsWith(reason), reason);
}
console.log({ model: "table-rows", states, separated, grouped, rejectedMutants: mutants.length, verdict: "PASS" });

// Matrix normalization: three complete rows infer two column gutters. One
// remaining row may have a detector box spanning either adjacent pair or all
// three columns; production must recover the same three non-overlapping cells.
const matrixWidth = 180, matrixHeight = 140;
const matrixYs = [12, 42, 72, 102];
const layouts = [
  [[8, 24], [45, 45], [144, 20]],
  [[8, 24], [45, 63], [144, 20]],
];
const patterns = ["separate", "merge01", "merge12", "merge012"];
function matrixCase(inverted, columns, mergedRow, pattern, pad) {
  const pixels = new Uint8ClampedArray(matrixWidth * matrixHeight * 4);
  const background = inverted ? 0 : 255;
  for (let k = 0; k < pixels.length; k += 4) pixels.set([background, background, background, 255], k);
  const fg = 255 - background;
  const truth = matrixYs.flatMap((y, row) => columns.map(([x, w], column) =>
    ({ row, column, x, y, w, h: 8 })));
  for (const { x, y, w, h } of truth) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      pixels.set([fg, fg, fg, 255], (j * matrixWidth + i) * 4);
    }
  }
  const read = (x, y, w, h) => {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let j = 0; j < h; j++) {
      const start = ((y + j) * matrixWidth + x) * 4;
      out.set(pixels.subarray(start, start + w * 4), j * w * 4);
    }
    return out;
  };
  const det = (left, right, y, h = 8) =>
    box(left - pad, y - pad, right - left + 2 * pad, h + 2 * pad, 0.9);
  const dets = [];
  for (const [row, y] of matrixYs.entries()) {
    const active = row === mergedRow ? pattern : "separate";
    const chapter = det(columns[0][0], columns[0][0] + columns[0][1], y);
    const title = det(columns[1][0], columns[1][0] + columns[1][1], y);
    const label = det(columns[2][0], columns[2][0] + columns[2][1], y);
    if (active === "separate") dets.push(chapter, title, label);
    else if (active === "merge01") {
      dets.push(det(columns[0][0], columns[1][0] + columns[1][1], y), label);
    } else if (active === "merge12") {
      dets.push(chapter, det(columns[1][0], columns[2][0] + columns[2][1], y));
    } else {
      dets.push(det(columns[0][0], columns[2][0] + columns[2][1], y));
    }
  }
  return { dets, read, truth, mergedRow, pattern };
}
function verifyMatrix(regions, truth, padding = 0) {
  const allowance = padding + 3;
  const owners = new Map();
  for (const cell of truth) {
    const touching = regions.filter(r => r.x < cell.x + cell.w && r.x + r.w > cell.x &&
      r.y < cell.y + cell.h && r.y + r.h > cell.y);
    assert.equal(touching.length, 1, "matrix cell has exactly one owner");
    const r = touching[0];
    assert.ok(r.x <= cell.x && r.x + r.w >= cell.x + cell.w &&
      r.y <= cell.y && r.y + r.h >= cell.y + cell.h, "matrix cell retains complete ink coverage");
    assert.ok(r.y >= cell.y - allowance && r.y + r.h <= cell.y + cell.h + allowance,
      "matrix split stays on one baseline");
    owners.set(cell, r);
  }
  assert.equal(new Set(owners.values()).size, regions.length, "no empty matrix target");
  assert.equal(regions.length, truth.length, "every matrix row owns all three columns");
  for (const cell of truth) {
    if (cell.column !== 1) assert.notEqual(owners.get(cell), owners.get(truth[cell.row * 3 + 1]),
      "matrix title and edge columns remain separate");
  }
  for (const a of regions) for (const b of regions) if (a !== b) {
    assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
      "padded matrix regions remain disjoint");
  }
}
let matrixStates = 0, matrixRows = 0;
for (const inverted of [false, true]) for (const columns of layouts)
  for (const mergedRow of [-1, 0, 1, 2, 3]) for (const pattern of patterns)
    for (const pad of [0, 1, 2]) for (const reverse of [false, true]) {
      if (mergedRow < 0 && pattern !== "separate") continue;
      const input = matrixCase(inverted, columns, mergedRow, pattern, pad);
      const before = structuredClone(input.dets);
      const dets = reverse ? [...input.dets].reverse() : input.dets;
      const split = splitTextDetectionRows(dets, matrixWidth, matrixHeight, input.read);
      try { verifyMatrix(buildRegions(split), input.truth, pad); }
      catch (cause) {
        throw new Error(JSON.stringify({ inverted, columns, mergedRow, pattern, pad, reverse }), { cause });
      }
      assert.deepEqual(input.dets, before, "matrix normalization mutates no detections");
      if (pattern !== "separate") matrixRows++;
      matrixStates++;
    }
const matrixReference = matrixCase(false, layouts[0], -1, "separate", 0);
const matrixMerged = matrixCase(false, layouts[0], 2, "merge12", 0);
verifyMatrix(buildRegions(splitTextDetectionRows(matrixMerged.dets, matrixWidth, matrixHeight, matrixMerged.read)),
  matrixMerged.truth);
const matrixMutants = [
  [[...matrixReference.dets.slice(0, 6), ...matrixMerged.dets.slice(6)], "every matrix row owns all three columns"],
  [matrixReference.dets.map((d, i) => i === 4 ? { ...d, w: d.w - 5 } : d), "matrix cell retains complete ink coverage"],
  [matrixReference.dets.map((d, i) => i === 4 ? { ...d, h: 20 } : d), "matrix split stays on one baseline"],
];
for (const [mutant, reason] of matrixMutants) {
  assert.throws(() => verifyMatrix(buildRegions(mutant), matrixReference.truth),
    e => e instanceof assert.AssertionError && e.message.startsWith(reason), reason);
}
console.log({
  model: "matrix-table-rows", states: matrixStates, splitRows: matrixRows,
  rejectedMutants: matrixMutants.length, verdict: "PASS",
});
