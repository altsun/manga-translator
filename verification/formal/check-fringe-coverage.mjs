import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inkMaskRuns } from "../../src/ink-mask.js";
import { flatPaperColor } from "../../src/flat-paper.js";
import { repairPaperGhostPixels } from "../../src/paper-ghost.js";

const key = (x, y) => `${x},${y}`;

function selected(runs) {
  const cells = new Set();
  for (const [x, y, length] of runs || []) {
    for (let offset = 0; offset < length; offset++) cells.add(key(x + offset, y));
  }
  return cells;
}

function fill(width, height, color) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(color, 4 * i);
  return data;
}

function write(data, width, x, y, color) {
  data.set(color, 4 * (y * width + x));
}

// Exhaust every RGB tone at the second cardinal step from admitted ink. The
// independent oracle partitions alpha=255 neutral pixels into ink (<=175),
// antialias fringe (176..244), and paper (>=245). Only the production
// inpaintFringe flag may extend past the ordinary one-pixel halo.
function verifyTonePartition() {
  const width = 20, height = 16;
  let states = 0;
  for (const variant of ["gray", "alpha", "chroma"]) for (let tone = 0; tone < 256; tone++) {
    const data = fill(width, height, [255, 255, 255, 255]);
    write(data, width, 6, 8, [30, 30, 30, 255]);
    write(data, width, 7, 8, [210, 210, 210, 255]);
    const color = variant === "alpha" ? [tone, tone, tone, 244]
      : variant === "chroma" ? [tone, tone, Math.max(0, tone - 24), 255]
        : [tone, tone, tone, 255];
    write(data, width, 8, 8, color);

    const expectedBase = variant !== "alpha" && tone <= 175;
    const expectedFull = expectedBase ||
      variant === "gray" && tone >= 176 && tone <= 244;
    const base = inkMaskRuns(data, width, height);
    const full = inkMaskRuns(data, width, height, { inpaintFringe: true });

    assert.equal(selected(base).has(key(8, 8)), expectedBase,
      `base mask tone partition failed for ${variant}/${tone}`);
    assert.equal(selected(full).has(key(8, 8)), expectedFull,
      `fringe mask tone partition failed for ${variant}/${tone}`);
    states++;
  }
  return states;
}

// Once every connected antialias pixel below 245 belongs to the sparse runs,
// a verified flat-paper crop must select its observed paper tone and never
// reach the neural reconstruction path.
function verifyFlatPaperContinuity() {
  const width = 24, height = 16;
  let states = 0;
  for (let tone = 226; tone <= 244; tone++) {
    const data = fill(width, height, [253, 253, 253, 255]);
    for (let x = 6; x < 18; x++) {
      write(data, width, x, 7, [30, 30, 30, 255]);
      write(data, width, x, 8, [210, 210, 210, 255]);
      write(data, width, x, 9, [tone, tone, tone, 255]);
    }
    const runs = inkMaskRuns(data, width, height, { inpaintFringe: true });
    const cells = selected(runs);
    for (let x = 6; x < 18; x++) {
      assert.equal(cells.has(key(x, 9)), true,
        `flat-paper antialias tone ${tone} must be painted, not left behind`);
    }
    assert.deepEqual(flatPaperColor(data, width, height, runs, { allowQuantized: true }),
      [253, 253, 253], `flat paper must remain available at antialias tone ${tone}`);
    states++;
  }
  return states;
}

// Saved clean rasters created before the fix can carry dark residue at the
// same outer fringe. Repair must cover it, while an unrelated mark stays put.
function verifySavedGhostCoverage() {
  const width = 24, height = 16;
  let states = 0;
  for (let tone = 226; tone <= 244; tone++) {
    const original = fill(width, height, [253, 253, 253, 255]);
    const clean = fill(width, height, [253, 253, 253, 255]);
    for (let x = 6; x < 18; x++) {
      write(original, width, x, 7, [30, 30, 30, 255]);
      write(original, width, x, 8, [210, 210, 210, 255]);
      write(original, width, x, 9, [tone, tone, tone, 255]);
      write(clean, width, x, 7, [138, 138, 138, 255]);
      write(clean, width, x, 8, [138, 138, 138, 255]);
      write(clean, width, x, 9, [138, 138, 138, 255]);
    }
    write(clean, width, 1, 1, [96, 96, 96, 255]);
    const repaired = repairPaperGhostPixels(original, clean, width, height);
    assert.ok(repaired, `ghost repair must cover antialias tone ${tone}`);
    for (let x = 6; x < 18; x++) for (const y of [7, 8, 9]) {
      assert.deepEqual([...repaired.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)],
        [253, 253, 253, 255], `saved residue remained at ${x},${y} for tone ${tone}`);
    }
    assert.deepEqual([...repaired.subarray((width + 1) * 4, (width + 1) * 4 + 4)],
      [96, 96, 96, 255], "unrelated clean-layer artwork must remain byte-identical");
    states++;
  }
  return states;
}

export function verifyFringeCoveragePolicy() {
  const toneStates = verifyTonePartition();
  const flatStates = verifyFlatPaperContinuity();
  const ghostStates = verifySavedGhostCoverage();

  const source = readFileSync(new URL("../../src/ink-mask.js", import.meta.url), "utf8")
    .replaceAll("export function", "function");
  const create = (before, after) => {
    assert.ok(source.includes(before), `missing mutant anchor: ${before}`);
    return new Function(source.replace(before, after) + "\nreturn inkMaskRuns;")();
  };
  const width = 20, height = 16;
  const boundary = (tone) => {
    const data = fill(width, height, [255, 255, 255, 255]);
    write(data, width, 6, 8, [30, 30, 30, 255]);
    write(data, width, 7, 8, [210, 210, 210, 255]);
    write(data, width, 8, 8, [tone, tone, tone, 255]);
    return data;
  };
  const oldCutoff = create("hi >= PAPER_MIN", "hi > 225");
  assert.throws(() => assert.equal(
    selected(oldCutoff(boundary(244), width, height, { inpaintFringe: true })).has(key(8, 8)),
    true,
  ), "the old 225 cutoff mutant must fail the 244 boundary");
  const unbounded = create("hi >= PAPER_MIN", "false");
  assert.throws(() => assert.equal(
    selected(unbounded(boundary(245), width, height, { inpaintFringe: true })).has(key(8, 8)),
    false,
  ), "an unbounded fringe mutant must fail the 245 paper boundary");

  return {
    states: toneStates + flatStates + ghostStates,
    toneStates,
    flatStates,
    ghostStates,
    negativeControls: 2,
  };
}
