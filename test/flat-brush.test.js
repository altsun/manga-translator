import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { flatBrushBounds, flatBrushPixels } from "../src/flat-brush.js";
import { uiText, uiTemplate, uiTextIn, uiTextCanonical, uiTemplateCanonical } from "../src/ui-locale.js";

// Geometric oracle: hand-authored residue, a remote protected ink pixel,
// and the Chebyshev-distance-one ring of the labelled brush selection.
const W = 7, H = 7, paper = [253, 253, 253, 255], ink = [155, 155, 155, 255];
const cells = Array.from({ length: W * H }, (_, i) => i);
const candidates = cells.filter(i => i % W >= 2 && i % W <= 4 && Math.floor(i / W) >= 2 && Math.floor(i / W) <= 4);
const distance = (a, b) => Math.max(Math.abs(a % W - b % W), Math.abs(Math.floor(a / W) - Math.floor(b / W)));
function verifyMask(implementation, selected, variant) {
  const ring = cells.filter(i => !selected.includes(i) && selected.some(j => distance(i, j) === 1));
  const b = ring.at(-1), s = selected[0];
  const mask = Uint8ClampedArray.from(cells.flatMap(i => selected.includes(i) ? [128, 128, 128, 255] : [127, 127, 127, 255]));
  const rejected = ["colored", "transparent", "texture", "dark-neighbor", "transparent-neighbor"].includes(variant);
  const rgba = Uint8ClampedArray.from(cells.flatMap(i => {
    if (i === 0) return [10, 20, 30, 255]; // unrelated colored art
    if (i === b && variant === "texture") return [247, 247, 247, 255]; // variation 6
    if (i === b && variant === "dark-neighbor") return ink;
    if (i === b && variant === "transparent-neighbor") return [253, 253, 253, 128];
    if (i === s && variant === "chroma") return [151, 157, 153, 255];
    if (i === s && variant === "colored") return [33, 99, 33, 255];
    if (i === s && variant === "transparent") return [155, 155, 155, 127];
    return selected.includes(i) && variant !== "already-white" ? ink : paper;
  }));
  const before = rgba.slice();
  const result = implementation(rgba, mask, W, H);
  const expected = rejected || variant === "already-white" ? null
    : Uint8ClampedArray.from(cells.flatMap(i => selected.includes(i) ? paper : Array.from(before.subarray(i * 4, i * 4 + 4))));
  assert.deepEqual(result, expected, "exact brush pixels or fail closed");
  assert.deepEqual(rgba, before, "immutable input");
}

test("flat brush: exhaust 3×3 selections and independently authored pixel classes", () => {
  for (let bits = 1; bits < 1 << candidates.length; bits++) {
    const selected = candidates.filter((_, i) => bits & (1 << i));
    for (const variant of ["ghost", "chroma", "colored", "transparent", "texture", "dark-neighbor", "transparent-neighbor", "already-white"])
      verifyMask(flatBrushPixels, selected, variant);
  }
  const allMask = new Uint8ClampedArray(4 * W * H).fill(255);
  assert.equal(flatBrushPixels(allMask, allMask, W, H), null, "selection touching image edge");
  assert.equal(flatBrushPixels(allMask, new Uint8ClampedArray(4 * W * H), W, H), null, "empty selection");
});

test("flat brush: model crop uses stroke extents, padding and a bounded ROI", () => {
  assert.deepEqual(flatBrushBounds([{ size: 6, pts: [[6, 9], [10, 12]] }], 40, 30),
    { x: 1, y: 4, w: 14, h: 13 });
  assert.deepEqual(flatBrushBounds([{ size: 6, pts: [[0, 0]] }], 40, 30),
    { x: 0, y: 0, w: 5, h: 5 });
  assert.equal(flatBrushBounds([{ size: 6, pts: [[-20, -20]] }], 40, 30), null);
  assert.equal(flatBrushBounds([{ size: Infinity, pts: [[20, 20]] }], 40, 30), null);
  assert.equal(flatBrushBounds([{ size: 6, pts: [[20, 20], [800, 800]] }], 1000, 1000), null);
});

const pureSource = readFileSync(new URL("../src/flat-brush-policy.js", import.meta.url), "utf8");
test("flat brush: negative controls detect unmasked writes and unvalidated ring", () => {
  const code = pureSource.replace(/^import[^\n]+\n/gm, "").replaceAll("export function", "function");
  const wide = runInNewContext(code.replace("!selected(i) || Math.max", "Math.max") + "\nflatBrushPixels");
  assert.throws(() => verifyMask(wide, [24], "ghost"), /exact brush pixels/);
  const unchecked = runInNewContext(code.replace("high[c] - low[c] > PAPER_VARIATION", "false") + "\nflatBrushPixels");
  assert.throws(() => verifyMask(unchecked, [24], "texture"), /exact brush pixels/);
});

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const handler = main.match(/^async function applyFlatBrush\(\) \{[\s\S]*?^\}/m)?.[0];
assert.ok(handler);

async function verifyCommit(mode, code = handler, prior = true) {
  const png = data => new Blob([data], { type: "image/png" });
  const old = prior ? png("previous") : null, original = png("original");
  const next = png("repaired");
  const brushMask = { strokes: [{ size: 6, pts: [[11, 11]] }] };
  const page = { id: "page", width: 22, height: 22, imageBlob: original, cleanBlob: old,
    brushMask, regions: [{ source: "101", text: "101", translationPosition: { x: 1, y: 3 },
      x: 10, y: 10, w: 3, h: 3, style: { keep: mode === "initial-kept" } }] };
  const chapterOther = { id: "other", cleanBlob: png("other") };
  const snapshots = [], saves = [], baseInputs = [];
  const token = { cancel() {} };
  const originalRegions = JSON.stringify(page.regions);
  const env = {
    uiText,
    uiTextIn,
    uiTemplate,

    uiTextCanonical,

    uiTemplateCanonical,
    state: { pages: [page, chapterOther], activeId: page.id },
    projectDirty: false, projectOpen: { active: false }, activePage: () => env.state.pages.find(p => p.id === env.state.activeId),
    pageActionsBlocked: () => mode === "blocked", keepOriginalEnabled: p => !!p.keepOriginal,
    currentStroke: null, drag: null, drawStart: null,
    flatBrushBounds, regionBounds: region => region, strokesToCanvas: () => ({}), setBusy: value => { env.busy = value; }, setStatus() {},
    async getCleanImage() {
      if (mode === "decode") throw Error("decode");
      return { img: old };
    },
    async getPageImage() {
      if (mode === "decode") throw Error("decode");
      return { img: original };
    },
    repairFlatBrush(base) { baseInputs.push(base); return mode === "not-flat" ? null : {}; },
    async canvasToBlob() {
      if (mode === "page") env.state.activeId = "other";
      if (mode === "clean") page.cleanBlob = new Blob(["hand brush"]);
      if (mode === "original") page.imageBlob = new Blob(["new original"]);
      if (mode === "stroke") page.brushMask.strokes[0].pts[0][0] = 9;
      if (mode === "handoff") env.projectOpen.active = true;
      if (mode === "keep") page.keepOriginal = true;
      if (mode === "late-kept") page.regions[0].style.keep = true;
      if (mode === "pending") page.pending = true;
      if (mode === "null") return null;
      if (mode === "throws") throw Error("encoder");
      if (mode === "empty") return new Blob([], { type: "image/png" });
      if (mode === "wrong") return new Blob(["jpeg"], { type: "image/jpeg" });
      return next;
    },
    settlePendingTm() {}, cloneModel: structuredClone, commitSoon: token, persistSoon: token,
    recordSnapshot: snap => snapshots.push(snap), dropCleanImage() {}, renderBrush() {}, renderResult() {}, renderPages() {},
    persistProject: async project => { saves.push(project); }, reportAutosaveError() {},
    console: { error() {} },
  };
  await runInNewContext(code + "\napplyFlatBrush()", env);
  const commit = mode === "success" && prior;
  if (mode === "clean" && prior) assert.equal(await page.cleanBlob.text(), "hand brush", "raster identity");
  else assert.equal(page.cleanBlob, commit ? next : old, "raster identity");
  assert.equal(page.brushMask, commit ? null : brushMask);
  const expectedRegions = JSON.parse(originalRegions);
  if (mode === "late-kept" && prior) expectedRegions[0].style.keep = true;
  assert.deepEqual(page.regions, expectedRegions);
  if (!prior || mode === "initial-kept") assert.equal(baseInputs.length, 0);
  if (baseInputs.length) assert.equal(baseInputs[0], old, "preserve any retained edits");
  assert.equal(snapshots.length, commit ? 2 : 0);
  assert.equal(saves.length, Number(commit));
  if (commit) {
    assert.equal(await snapshots[0].pages[0].cleanBlob?.text(), prior ? "previous" : undefined);
    assert.deepEqual(snapshots[0].pages[0].brushMask, brushMask);
    assert.equal(snapshots[1].pages[0].cleanBlob, next);
    assert.equal(snapshots[1].pages[0].brushMask, null);
  }
  assert.notEqual(env.busy, true);
}

test("flat brush: commit only valid native PNG on the same page and preserve undo state", async () => {
  for (const prior of [false, true]) for (const mode of ["success", "decode", "not-flat", "page", "clean", "original", "stroke",
    "handoff", "keep", "initial-kept", "late-kept", "pending", "null", "throws", "empty", "wrong", "blocked"])
    await verifyCommit(mode, handler, prior);
  const stale = handler.replace("activePage() === page && state.activeId === page.id &&", "");
  assert.notEqual(stale, handler);
  await assert.rejects(verifyCommit("page", stale), /raster identity/);
  const kept = handler.replace("&& !touchesKept()", "");
  assert.notEqual(kept, handler);
  await assert.rejects(verifyCommit("late-kept", kept), /raster identity/);
});
