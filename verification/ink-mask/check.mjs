globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import { withCanvasProbe } from "../canvas-probe-fixture.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inkMaskRuns, projectInkRuns } from "../../src/ink-mask.js";
import { pathShape } from "../../src/regions.js";
import { flatPaperColor } from "../../src/flat-paper.js";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

const w = 16, h = 12;
const possibilities = [5, 6, 7, 8, 9, 10].flatMap(x => [[x, 4], [x, 5]]);
const border = Array.from({ length: h }, (_, y) => [0, y]);
const key = (x, y) => `${x},${y}`;
function rgb(points, background = 255) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([background, background, background, 255], 4 * i);
  for (const [x, y] of points) data.set([0, 0, 0, 255], 4 * (w * y + x));
  return data;
}

function pixels(runs) {
  const coords = new Set();
  for (const [x, y, n] of runs || []) {
    assert.ok(Number.isInteger(n) && n > 0 && x > 0 && x + n < w && y > 0 && y < h - 1);
    for (let i = 0; i < n; i++) {
      assert.equal(coords.has(key(x + i, y)), false);
      coords.add(key(x + i, y));
    }
  }
  return coords;
}

let states = 0;
for (let state = 0; state < 2 ** possibilities.length; state++) {
  const ink = possibilities.filter((_, i) => state & (1 << i));
  const expected = new Set(ink.flatMap(([x, y]) =>
    [[x, y], [x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].map(([xx, yy]) => key(xx, yy))));
  const runs = inkMaskRuns(rgb([...border, ...ink]), w, h);
  assert.equal(runs === null, expected.size === 0);
  assert.deepEqual(pixels(runs), expected);
  states++;
}
const fullRectMutant = Array.from({ length: h - 2 }, (_, y) => [1, y + 1, w - 2]);
assert.notDeepEqual(pixels(fullRectMutant), pixels(inkMaskRuns(rgb([...border, [8, 4]]), w, h)));
assert.equal(inkMaskRuns(rgb([[8, 4]], 70), w, h), null);

const actual = [];
pathShape({ beginPath() {}, rect: (...bounds) => actual.push(bounds) },
  { kind: "runs", x: 30, y: 100, runs: [[3, 5, 2], [9, 5, 1]] });
assert.deepEqual(actual, [[33, 105, 2, 1], [39, 105, 1, 1]]);

const source = readFileSync(new URL("../../src/inpaint.js", import.meta.url), "utf8");
const routine = source.slice(source.indexOf("export async function inpaintImage("), source.indexOf("// Inpaint theo mask raster"));
assert.match(routine, /const choice = chooseCleanup\(runs, fallbackShape\);/);
assert.match(routine, /else if \(choice\.kind === "fallback"\)/);
assert.match(routine, /cleanupCrop\(r, W, H\)/);
assert.doesNotMatch(routine, /if \(!runs\) \{\s*skipped\+\+;\s*continue;\s*\}/);
assert.match(routine, /squareMask\(shape, win, S, ox, oy\)/);
assert.match(routine, /blendInpaintRegion\(octx, winRes, win, shape, preserveBorder\)/);
const assertSameClip = (text) =>
  assert.match(text, /blendInpaintRegion\(octx, winRes, win, shape, preserveBorder\)/);
assert.throws(() => assertSameClip(routine.replace("win, shape, preserveBorder", "win, rectangularShape, false")));
console.log(`${states} ink configurations, two rectangle-regression controls, and mask routing passed.`);

function orientedPixels(transpose, paint, longSide = 90) {
  const width = transpose ? longSide : 30;
  const height = transpose ? 30 : longSide;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  paint((x, y) => {
    const i = 4 * (transpose ? x * width + y : y * width + x);
    data.fill(0, i, i + 3);
  });
  return { data, width, height };
}
const oldFilter = (componentW, componentH, width, height) =>
  componentW * 4 >= 3 * width || componentH * 4 >= 3 * height;
let shortAxisCases = 0;
for (const transpose of [false, true]) for (const size of [23, 24, 25, 26]) {
  for (const offset of [2, 3, 4]) {
    const fixture = orientedPixels(transpose, put => {
      for (let i = 0; i < size; i++) {
        put(offset + i, 8); put(offset + i, 8 + size - 1);
        put(offset, 8 + i); put(offset + size - 1, 8 + i);
      }
    });
    const { data, width, height } = fixture;
    const touches = offset + size === 30;
    const runs = inkMaskRuns(data, width, height);
    assert.equal(runs === null, touches);
    if (!touches) assert.equal(oldFilter(size, size, width, height), true);
    shortAxisCases++;
  }
  const line = orientedPixels(transpose, put => {
    for (let i = 0; i < size; i++) put(2 + i, 35);
  });
  assert.equal(inkMaskRuns(line.data, line.width, line.height), null);
  shortAxisCases++;
}
console.log(`${shortAxisCases} short-axis glyph and rule cases; old single-axis filter rejected valid glyphs.`);

// Exact integer oracle: for each source pixel and model cell, compare
// rational interval endpoints by cross multiplication (no floor/ceil).
function overlap(pixel, cell, sourceSize, modelSize) {
  return pixel * modelSize < (cell + 1) * sourceSize &&
    cell * sourceSize < (pixel + 1) * modelSize;
}
function occupied(runs, s, m, dx, dy) {
  const expected = new Uint8Array(m * m);
  for (const [x, y, width] of runs) for (let p = x; p < x + width; p++) {
    for (let row = 0; row < m; row++) for (let col = 0; col < m; col++) {
      if (overlap(p + dx, col, s, m) && overlap(y + dy, row, s, m)) {
        expected[row * m + col] = 1;
      }
    }
  }
  return expected.includes(1) ? expected : null;
}
let projections = 0;
for (let s = 1; s <= 8; s++) for (let m = 1; m <= 8; m++) {
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      for (let width = 1; width <= s - x; width++) {
        const runs = [[x, y, width], [0, s - 1, 1]].slice(0, 1 + (x + y) % 2);
        assert.deepEqual(projectInkRuns(runs, s, dx, dy, m), occupied(runs, s, m, dx, dy));
        projections++;
      }
    }
  }
}

const row = 48;
const centerSampler = (s, m, pixel) => Array.from({ length: m }, (_, dest) =>
  Math.floor((dest + 0.5) * s / m)).includes(pixel);
assert.throws(() => assert.equal(centerSampler(2096, 512, row), true));
assert.deepEqual(projectInkRuns([[0, 0, 1]], 2096, row, row, 512),
  occupied([[0, 0, 1]], 2096, 512, row, row));
assert.throws(() => assert.deepEqual(new Uint8Array(4).fill(1), occupied([[0, 0, 1]], 8, 2, 0, 0)));
const assertEmptyGuard = (code) => {
  assert.match(code, /if \(!mask\) \{\s*skipped\+\+;[\s\S]{0,160}?continue;\s*\}\s*sess \?\?=/);
  assert.match(code, /await sess\.run[\s\S]+blendInpaintRegion\(octx, winRes, win, shape, preserveBorder\);\s*processed\+\+/);
};
assertEmptyGuard(routine);
assert.throws(() => assertEmptyGuard(routine.replace("if (!mask)", "if (false)")));
assert.throws(() => assertEmptyGuard(routine.replace(
  /blendInpaintRegion\(octx, winRes, win, shape, preserveBorder\);\r?\n\s+processed\+\+;/,
  "blendInpaintRegion(octx, winRes, win, shape, preserveBorder);",
)));
console.log(`${projections} exact-overlap projections and four negative controls passed.`);

const { detectedInkFill, usesDetectedInk } = await import("../../src/detected-fill.js");
const { cleanupCrop } = await import("../../src/cleanup-policy.js");
let fillStates = 0;
for (const cls of ["text_bubble", "text_free", "manual"]) {
  for (const eraseMode of ["text", "bubble", "none"]) {
    for (const text of ["", " \t", "translation"]) {
      for (const keep of [false, true]) for (const fill of [false, true]) {
        for (const rot of [0, 10]) for (const tone of [255, 50]) {
          const detected = cls !== "manual" && eraseMode === "text";
          const eligible = detected && text === "translation" && !keep && fill;
          const r = { cls, shape: "rect", x: 10, y: 12, w, h, text, rot, style: { eraseMode, keep, fill } };
          assert.equal(usesDetectedInk(r), detected);
          const crop = cleanupCrop(r, 100, 100);
          let calls = 0;
          const actual = detectedInkFill(r, 100, 100, (x, y, cw, ch) => {
            calls++;
            assert.deepEqual([x, y, cw, ch], [crop.x, crop.y, crop.w, crop.h]);
            const data = new Uint8ClampedArray(cw * ch * 4);
            for (let i = 0; i < data.length; i += 4) data.set([tone, tone, tone, 255], i);
            const at = (11 * cw + 6) * 4;
            data.fill(0, at, at + 3);
            return data;
          });
          if (!eligible) {
            assert.equal(actual, null);
            assert.equal(calls, 0);
          } else if (!rot && tone === 255) {
            assert.equal(calls, 1);
            assert.equal(actual.kind, "runs");
            assert.deepEqual([actual.x, actual.y], [crop.x, crop.y]);
            assert.deepEqual(actual.runs, [[6, 10, 1], [5, 11, 3], [6, 12, 1]]);
          } else {
            assert.equal(actual.kind, "rect");
            if (!rot) assert.deepEqual(actual, { kind: "rect", x: 7, y: 9, w: 22, h: 18, rot: 0 });
            else assert.equal(actual.rot, rot);
          }
          fillStates++;
        }
      }
    }
  }
}
const renderSource = readFileSync(new URL("../../src/render.js", import.meta.url), "utf8");
const mainSource = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
function checkFillWiring(render, main) {
  assert.match(render, /usesDetectedInk\(r\) \? detectedInkFill\([\s\S]+?: eraseShape\(r\)/);
  assert.match(render, /shape\.kind === "runs" \? 0 : r\.style\.feather/);
  assert.match(render, /export function paintOverlayFills[\s\S]+?regionFills\(regions,/);
  assert.match(render, /function drawMasks[\s\S]+?of regionFills\(/);
  assert.match(main, /if \(!imageDisplay\.commit\(ticket, activePage\(\), img\)\) \{[\s\S]*?return;\s*\}\s*els\.pageImg\.src = img\.src;/);
  assert.match(main, /const img = imageDisplay\.imageFor\(page, els\.pageImg\);\s*if \(img\) paintOverlayFills\(layer, img, page\.regions\)/);
}
checkFillWiring(renderSource, mainSource);
assert.throws(() => checkFillWiring(renderSource.replace("? detectedInkFill", "? eraseShape"), mainSource));
assert.throws(() => checkFillWiring(renderSource, mainSource.replace("imageDisplay.imageFor(page, els.pageImg)", "loadedImage")));
console.log(`${fillStates} fallback policy states and two wiring mutations passed.`);

const { paintOverlayFills, renderPage } = await import("../../src/render.js");
const { defaultStyle } = await import("../../src/regions.js");
const sourcePage = { width: w, height: h };
const sourceInk = rgb([[8, 4]]);
const style = { ...defaultStyle(), autoFit: false, outline: false, feather: 0 };
const layers = [
  { cls: "text_bubble", shape: "rect", x: 0, y: 0, w, h, text: "ink",
    style: { ...style, fillColor: "#fff" } },
  { cls: "manual", shape: "rect", x: 7, y: 3, w: 3, h: 3,
    style: { ...style, fillColor: "#f00" } },
  { cls: "manual", shape: "quad", x: 6, y: 3, w: 5, h: 4,
    quad: [[6, 3], [11, 3], [11, 7], [6, 7]], style: { ...style, fillColor: "#00f" } },
];
function permutations(xs) {
  return xs.length === 0 ? [[]] : xs.flatMap((x, i) =>
    permutations(xs.filter((_, j) => i !== j)).map(rest => [x, ...rest]));
}
function fakeCanvas() {
  const canvas = { width: w, height: h, colorAtOverlap: null };
  const ctx = {
    canvas,
    save() {}, restore() {}, drawImage() {}, translate() {}, rotate() {},
    fillText() {}, measureText(text) { return { width: text.length }; },
    getImageData() { return { data: sourceInk }; },
    clearRect() { canvas.colorAtOverlap = null; },
    beginPath() { this.covers = false; }, moveTo() {}, lineTo() {}, closePath() { this.covers = true; },
    rect(x, y, width, height) { this.covers ||= coversPoint(x, y, width, height); },
    fill() { if (this.covers) canvas.colorAtOverlap = this.fillStyle; },
    fillRect(x, y, width, height) {
      if (coversPoint(x, y, width, height)) canvas.colorAtOverlap = this.fillStyle;
    },
  };
  canvas.getContext = () => withCanvasProbe(ctx);
  return canvas;
}
function coversPoint(x, y, width, height) {
  return x <= 8 && y <= 4 && x + width > 8 && y + height > 4;
}
const originalDocument = globalThis.document;
const makePath = () => ({
  attributes: {}, style: {},
  setAttribute(name, value) { this.attributes[name] = value; },
});
const svgLayer = () => ({
  children: [], replaceChildren(...shapes) { this.children = shapes; },
});
globalThis.document = { createElement: fakeCanvas, createElementNS: makePath };
try {
  const orders = [0, 1, 2, 3, 4, 5, 6, 7].flatMap(mask =>
    permutations(layers.filter((_, i) => mask & (1 << i))));
  let detectedLastFailures = 0;
  for (const order of orders) {
    const overlay = svgLayer();
    paintOverlayFills(overlay, sourcePage, order);
    const compare = renderPage(sourcePage, order);
    const correct = order.at(-1)?.style.fillColor ?? null;
    assert.deepEqual(overlay.children.map(p => p.attributes.fill), order.map(r => r.style.fillColor));
    assert.equal(compare.colorAtOverlap, correct);
    const oldOrder = [...order.filter(r => !usesDetectedInk(r)), ...order.filter(usesDetectedInk)];
    if ((oldOrder.at(-1)?.style.fillColor ?? null) !== correct) detectedLastFailures++;
  }
  assert.equal(detectedLastFailures, 6);
  const overlay = svgLayer();
  globalThis.document.createElement = () => ({ getContext: () => null });
  paintOverlayFills(overlay, { width: 100000, height: 100000 }, layers);
  assert.deepEqual(overlay.children.map(p => p.attributes.fill), ["#fff", "#f00", "#00f"]);
  assert.ok(overlay.children.every(p => p.attributes.d));
  console.log("Failed crop allocation uses the detected fill fallback and preserves explicit fills in layer order.");
  console.log(`${orders.length} overlapping layer orders passed; the old detected-on-top ordering failed ${detectedLastFailures}.`);
} finally {
  globalThis.document = originalDocument;
}

const { createImageDisplayGate } = await import("../../src/image-display.js");
const pageA = { imageBlob: {} }, pageB = { imageBlob: {} };
const first = { src: "blob:a-old" }, second = { src: "blob:b" }, third = { src: "blob:a-new" };
const gateEvents = permutations(["selectA", "selectB", "reloadA", "finishA", "finishB", "finishReload"]);
let displayCases = 0;
for (const trace of gateEvents) {
  const gate = createImageDisplayGate();
  let active = null, mostRecent = null, expected = null;
  const pending = new Map();
  const starts = { selectA: [pageA, first], selectB: [pageB, second], reloadA: [pageA, third] };
  const finishes = { finishA: "selectA", finishB: "selectB", finishReload: "reloadA" };
  for (const event of trace) {
    if (starts[event]) {
      const [page, image] = starts[event];
      active = page;
      mostRecent = event;
      expected = null;
      pending.set(event, { ticket: gate.begin(page), image });
    } else {
      const start = finishes[event];
      const request = pending.get(start);
      if (request) {
        const mayCommit = start === mostRecent;
        assert.equal(gate.commit(request.ticket, active, request.image), mayCommit);
        if (mayCommit) expected = request.image;
      }
    }
    for (const complete of [true, false]) for (const image of [first, second, third]) {
      assert.equal(gate.imageFor(active, { complete, currentSrc: image.src }),
        complete && expected === image ? image : null);
      displayCases++;
    }
  }
}
const stale = createImageDisplayGate();
const ticket = stale.begin(pageA);
stale.begin(pageB);
assert.equal(stale.commit(ticket, pageB, first), false);
assert.throws(() => assert.equal(true, stale.commit(ticket, pageB, first)));
console.log(`${gateEvents.length} image-request schedules, ${displayCases} display observations, and stale-commit control passed.`);

// Preflight model: all four declared images must exist and decode before
// importProject returns a candidate to the editor, regardless of active page.
const { importProject } = await import("../../src/project.js");
const archivePaths = ["a.png", "a.clean.png", "b.png", "b.clean.png"];
const statuses = ["missing", "unreadable", "valid"];
const previousZip = globalThis.JSZip;
let archiveStates = 0;
try {
  globalThis.JSZip = {
    loadAsync: async ({ entries, activeId }) => ({
      file(name) {
        if (name === "project.json") return { async: async () => JSON.stringify({
          activeId,
          pages: ["a", "b"].map(id => ({ id, imageFile: id + ".png", cleanFile: id + ".clean.png" })),
        }) };
        return entries[name] === "missing" ? null : { async: async () => new Blob([entries[name]]) };
      },
    }),
  };
  for (let state = 0; state < 3 ** archivePaths.length; state++) {
    const entries = Object.fromEntries(archivePaths.map((p, i) =>
      [p, statuses[Math.floor(state / 3 ** i) % 3]]));
    for (const activeId of ["a", "b"]) {
      const accepted = archivePaths.every(p => entries[p] === "valid");
      const prior = { saved: "old project", history: ["old project"] };
      const candidate = importProject({ entries, activeId }, async (image) => {
        if (await image.text() !== "valid") throw new Error("invalid pixels");
        return { width: 11, height: 17 };
      }).then((model) => {
        prior.saved = model;
        prior.history = [model];
        return model;
      });
      if (accepted) {
        const model = await candidate;
        assert.equal(model.pages.length, 2);
        assert.equal(model.activeId, activeId);
        assert.equal(prior.saved, model);
        assert.deepEqual(prior.history, [model]);
      } else {
        await assert.rejects(candidate);
        assert.deepEqual(prior, { saved: "old project", history: ["old project"] });
        // Without preflight, a declared but undecodable image could be accepted.
        if (!Object.values(entries).includes("missing")) {
          assert.equal((await importProject({ entries, activeId }, async () => ({ width: 11, height: 17 }))).pages.length, 2);
        }
      }
      archiveStates++;
    }
  }
} finally { globalThis.JSZip = previousZip; }
const archiveOpen = mainSource.slice(mainSource.indexOf("async function loadProjectFile("),
  mainSource.indexOf("/* ---------------- UI wiring")).replace(/\r\n/g, "\n");
function checkImportOrder(source, helper) {
  assert.match(source, /const next = await prepareSavedProject\(file, async \(archive\) => \{[\s\S]*?await importWorkspaceProject\(archive, undefined, \{[\s\S]*?\}, persistProject, async \(\) => \{\s*projectOpen\.seal\(\);[\s\S]*?await persistProject\(state\);[\s\S]*?throw err;\s*\}\s*\}\);\s*committed = true;[\s\S]*?state = next;\s*saveIndicator\.activate\(state\);\s*(?:enforceTranslationFontPolicy\(\);\s*)?els\.pagesList\.replaceChildren\(\);[\s\S]*?resetHistory\(\);[\s\S]*?await renderPages\(\);\s*await renderActive\(\{ throwOnError: true \}\);[\s\S]*?setStatus\(/);
  assert.match(source, /document\.body\.inert = true;[\s\S]*?await prepareSavedProject/);
  assert.match(helper, /const candidate = await prepare\(file\);\s*await checkpoint\(\);\s*await save\(candidate\);\s*return candidate;/);
}
const openSource = readFileSync(new URL("../../src/project-open.js", import.meta.url), "utf8");
checkImportOrder(archiveOpen, openSource);
assert.throws(() => checkImportOrder(archiveOpen, openSource.replace("await save(candidate);", "save(candidate);")));
assert.throws(() => checkImportOrder(archiveOpen.replace("document.body.inert = true;", ""), openSource));
assert.throws(() => checkImportOrder(archiveOpen.replace("await renderPages();", "renderPages();"), openSource));
// A committed import must bind the *new* editor generation before any UI
// publication; replacing state without resetting save receipts is not valid.
const publishAndActivate = "state = next;\n    saveIndicator.activate(state);";
assert.ok(archiveOpen.includes(publishAndActivate), "import activation mutation anchor");
for (const mutation of [
  "state = next;",
  "saveIndicator.activate(state);\n    state = next;",
  "state = next;\n    saveIndicator.activate(previous);",
  "state = next;\n    els.pagesList.replaceChildren();\n    saveIndicator.activate(state);",
]) {
  const mutated = archiveOpen.replace(publishAndActivate, mutation);
  assert.notEqual(mutated, archiveOpen);
  assert.throws(() => checkImportOrder(mutated, openSource));
}

console.log("Four import receipt-publication order mutants rejected.");
const snap = mainSource.slice(mainSource.indexOf("function applySnapshot("), mainSource.indexOf("function undo("));
assert.match(snap, /state\.pages = snap\.pages[\s\S]*?imageDisplay\.rebind\(previousActive, activePage\(\), els\.pageImg\)[\s\S]*?void renderActive\(\);[\s\S]*?renderAll\(\)/);
console.log(`${archiveStates} archive admission states; decode bypass and premature publication controls rejected.`);

const { createProjectOpenGate } = await import("../../src/project-open.js");
let openSchedules = 0;
for (const trace of permutations(["start", "seal", "finish", "click", "save", "history", "postSave"])) {
  for (const succeeds of [false, true]) {
    const gate = createProjectOpenGate();
    let saved = "old", editor = "old", undoRoot = "old", phase = "idle";
    const deferred = new Set();
    for (const event of trace) {
      if (event === "start") {
        assert.equal(gate.begin(), true);
        phase = "preparing";
      } else if (event === "seal" && phase === "preparing") {
        gate.seal();
        phase = "saving";
      } else if (event === "finish" && phase === "saving") {
        if (succeeds) {
          saved = editor = undoRoot = "new";
          gate.publish();
          deferred.clear();
          phase = "published";
        } else {
          assert.deepEqual(gate.finish().sort(), [...deferred].sort());
          deferred.clear();
          phase = "finished";
        }
      } else if (event === "click") {
        assert.equal(gate.active, ["preparing", "saving", "published"].includes(phase));
      } else if (["save", "history", "postSave"].includes(event)) {
        const paused = phase === "saving" || phase === "published";
        if (paused) deferred.add(event);
        assert.equal(gate.defer(event), paused);
      }
      assert.equal(editor, saved);
      assert.equal(undoRoot, editor);
    }
    assert.deepEqual(gate.finish().sort(), [...deferred].sort());
    openSchedules++;
  }
}
const phaseControl = createProjectOpenGate();
phaseControl.begin();
assert.equal(phaseControl.defer("old-before-checkpoint"), false);
phaseControl.seal();
assert.equal(phaseControl.defer("old-after-checkpoint"), true);
phaseControl.publish();
assert.equal(phaseControl.defer("new"), true);
assert.deepEqual(phaseControl.finish(), ["new"]);
assert.throws(() => assert.deepEqual([], ["new"])); // old finish(true) would discard it.
console.log(`${openSchedules} editor handoff schedules passed; both save generations checked.`);

let metadataStates = 0;
const savedZip = globalThis.JSZip;
try {
  globalThis.JSZip = { loadAsync: async (region) => ({
    file: (name) => name === "project.json" ? { async: async () => JSON.stringify({
      pages: [{ id: "p", imageFile: "page.png", regions: [region] }],
    }) } : { async: async () => new Blob(["valid"]) },
  }) };
  for (const shape of ["rect", "quad", "bad"])
    for (const style of [undefined, {}, [], { size: "bad" }])
      for (const points of [undefined, [[0, 0], [1, 0], [0, 1]], [[0, 0]]])
        for (const text of ["line", 42]) {
          const region = { id: "r", x: 0, y: 0, w: 10, h: 10, text, style, shape, quad: points };
          const valid = text === "line" && (style == null || (!Array.isArray(style) && !style.size)) &&
            (shape === "rect" || (shape === "quad" && points?.length === 3));
          const result = importProject(region, async () => ({ width: 11, height: 17 }));
          if (valid) {
            const admitted = (await result).pages[0].regions[0];
            assert.equal(typeof admitted.style.size, "number");
            assert.equal(admitted.text, text);
          } else await assert.rejects(result);
          metadataStates++;
        }
} finally { globalThis.JSZip = savedZip; }
console.log(`${metadataStates} render metadata admission states passed.`);

let degenerateStates = 0;
const previousArchive = globalThis.JSZip;
try {
  globalThis.JSZip = { loadAsync: async (region) => ({
    file: (name) => name === "project.json" ? { async: async () => JSON.stringify({
      pages: [{ id: "p", imageFile: "page.png", regions: [region] }],
    }) } : { async: async () => new Blob(["valid"]) },
  }) };
  for (const shape of ["rect", "quad"]) for (const width of [-1, 0, 8])
    for (const height of [-1, 0, 12]) for (const validVertices of [true, false]) {
      const vertices = [[0, 0], [width, 0], [width, height], [0, height]];
      const quad = validVertices ? vertices : [[0, 0], [width, 0]];
      const candidate = { id: "r", x: 0, y: 0, w: width, h: height, shape, quad, text: "caption" };
      const shouldImport = shape === "rect" ? width >= 0 && height >= 0 :
        width >= 0 && height >= 0 && validVertices;
      const attempt = importProject(candidate, async () => ({ width: 11, height: 17 }));
      if (shouldImport) {
        const [actual] = (await attempt).pages[0].regions;
        const dimensions = shape === "rect" ? [width || 1, height || 1] : [width, height];
        assert.deepEqual([actual.w, actual.h, actual.quad, actual.text],
          [...dimensions, quad, "caption"]);
      } else await assert.rejects(attempt);
      degenerateStates++;
    }
} finally { globalThis.JSZip = previousArchive; }
console.log(`${degenerateStates} zero-size geometry admission states passed.`);

const { normalizeToolsPosition } = await import("../../src/util.js");
const { rectangleDimensions } = await import("../../src/regions.js");
const supportedPositions = ["center", "top", "bottom", "left", "right"];
const values = [...supportedPositions, "", "top bottom", " left", "right\n", "unknown",
  null, undefined, 0, true, ["top"], { position: "left" }];
const controlsMarkup = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const select = controlsMarkup.match(/<select id="toolsPos">([\s\S]+?)<\/select>/)[1];
assert.deepEqual([...select.matchAll(/<option value="([^"]+)"/g)].map(m => m[1]), supportedPositions);
for (const position of values) {
  const normalized = normalizeToolsPosition(position);
  assert.equal(normalized, supportedPositions.includes(position) ? position : "center");
  assert.doesNotMatch("pos-" + normalized, /\s/);
}
assert.throws(() => assert.doesNotMatch("pos-" + ("top bottom" || "center"), /\s/));
assert.match(mainSource, /const pos = normalizeToolsPosition\(state\.settings\.toolsPos\);/);
const projectSource = readFileSync(new URL("../../src/project.js", import.meta.url), "utf8");
assert.match(projectSource, /state\.settings\.toolsPos = normalizeToolsPosition\(state\.settings\.toolsPos\)/);
assert.match(mainSource, /r\.shape = "rect";\s*r\.quad = null;\s*Object\.assign\(r, rectangleDimensions\(r\.w, r\.h\)\)/);
assert.deepEqual(rectangleDimensions(0, 0), { w: 1, h: 1 });
console.log(`${values.length} toolbar positions passed, including the invalid DOM token negative control.`);

let dimensionsCases = 0;
const oldZip = globalThis.JSZip;
try {
  globalThis.JSZip = { loadAsync: async (page) => ({
    file: (name) => name === "project.json" ? { async: async () => JSON.stringify({ pages: [page] }) } :
      { async: async () => new Blob(["valid"]) },
  }) };
  for (const supplied of [undefined, 0, -99, "1000", { toString: 5 }]) {
    for (const decoded of [undefined, 0, -1, "10", 1, 100]) {
      for (const decodedHeight of [0, 3]) {
        const page = { id: "p", imageFile: "page.png", width: supplied, height: supplied };
        const positive = typeof decoded === "number" && decoded > 0 && decodedHeight > 0;
        const candidate = importProject(page, async () => ({ width: decoded, height: decodedHeight }));
        if (positive) {
          const [actual] = (await candidate).pages;
          assert.deepEqual([actual.width, actual.height], [decoded, decodedHeight]);
        } else await assert.rejects(candidate);
        dimensionsCases++;
      }
    }
  }
} finally { globalThis.JSZip = oldZip; }
console.log(`${dimensionsCases} decoded-dimension states passed; success requires the awaited page list.`);

const { archiveDecodeBudget } = await import("../../src/project.js");
let budgetCases = 0;
for (const first of [0, 1, 2, 3, 4, 5]) for (const second of [0, 1, 2, 3, 4, 5]) {
  for (const third of [0, 1, 2, 3, 4, 5]) {
    let time = 0;
    let counts = 0;
    let consumed = 0;
    const decode = archiveDecodeBudget(async (duration, allowance) => {
      counts++;
      assert.equal(allowance, Math.min(4, 7 - consumed));
      time += duration;
    }, { total: 7, perImage: 4, now: () => time });
    for (const cost of [first, second, third]) {
      if (consumed >= 7) {
        const prior = counts;
        await assert.rejects(decode(cost), { name: "TimeoutError" });
        assert.equal(counts, prior);
        break;
      } else if (cost > Math.min(4, 7 - consumed)) {
        await assert.rejects(decode(cost), { name: "TimeoutError" });
        break;
      } else await decode(cost);
      consumed += cost;
    }
    budgetCases++;
  }
}
const selectPage = mainSource.slice(mainSource.indexOf("async function setActivePage("),
  mainSource.indexOf("const imageDisplay ="));
function checkPageCompletion(source) {
  assert.match(source, /await renderActive\(\);\s*if \(state !== model \|\| state.activeId !== id\) return;\s*renderPages\(\);\s*persistSoon\(\);/);
}
checkPageCompletion(selectPage);
assert.throws(() => checkPageCompletion(selectPage.replace(
  "if (state !== model", "if (projectOpen.active || state !== model")));
assert.match(projectSource, /requestError \?\?= event.target\?\.error \?\? t.error;/);
assert.match(projectSource, /t.onabort = \(\) => reject\(requestError \?\? t.error \?\? new Error/);
console.log(`${budgetCases} decode-budget sequences and a lost-selection control passed.`);

const { normalizeHexColor } = await import("../../src/util.js");
const acceptedHex = new Map([
  ["#0aF", "#00aaff"], ["#Ff0011", "#ff0011"], [" #abc ", "#aabbcc"],
  ["#000", "#000000"], ["#123456", "#123456"],
]);
const colorInputs = [...acceptedHex.keys(), "red", "#1234", "#12345678", "#12", "not a color",
  'a "quoted" label', "\n", "", null, undefined, 5, ["#abc"], { color: "#abc" }];
let colorStates = 0;
for (const value of colorInputs) for (const fallback of ["#111111", "#ffffff", null]) {
  const expected = acceptedHex.get(value) ?? fallback;
  assert.equal(normalizeHexColor(value, fallback), expected);
  if (expected !== null) assert.match(expected, /^#[0-9a-f]{6}$/);
  colorStates++;
}
function checkColorWiring(source) {
  for (const id of ["gColor", "fldColor", "fldOutlineColor", "fldFillColor"]) {
    assert.match(source, new RegExp('querySelector\\("#' + id + '"\\)\\.value = normalizeHexColor'));
    const markup = source.match(new RegExp('<input type="color" id="' + id + '"[^>]*>'))?.[0];
    assert.ok(markup);
    assert.doesNotMatch(markup, /value="\$\{/);
  }
  assert.match(source, /swatch\.dataset\.color = color;/);
  assert.match(source, /swatch\.style\.setProperty\("--sw", color\)/);
}
checkColorWiring(mainSource);
assert.throws(() => checkColorWiring(mainSource.replace('<input type="color" id="gColor"/>',
  '<input type="color" id="gColor" value="${g.color}"/>')));
assert.throws(() => checkColorWiring(mainSource.replace("swatch.dataset.color = color", "swatch.dataset.color = rawColor")));
console.log(`${colorStates} color admission states and two unsafe-wiring controls passed.`);

// Independent, finite neighborhood oracle. Added pixels need an eligible
// path of at most two edges, starting from admitted ink, not from the halo.
const fringeCore = [8, 6];
const fringePoints = [[9, 6], [10, 6], [11, 6], [8, 5], [9, 5], [7, 6]];
const shades = [
  [255, 255, 255, 255], [245, 245, 245, 255], [244, 244, 244, 255],
  [226, 226, 226, 255], [210, 210, 210, 255], [184, 209, 223, 255],
  [210, 210, 210, 224],
];
const shadePowers = shades.map((_, i) => shades.length ** i);
const cardinal = ([x, y], [u, v]) => Math.abs(x - u) + Math.abs(y - v) === 1;
let fringeStates = 0;
for (const withOutline of [false, true]) {
  const outline = withOutline ? Array.from({ length: 5 }, (_, y) => [10, y]) : [];
  for (let mask = 0; mask < shades.length ** fringePoints.length; mask++) {
    const data = rgb([fringeCore, ...outline]);
    const safeGray = fringePoints.filter(([x, y], i) => {
      const category = Math.floor(mask / shadePowers[i]) % shades.length;
      data.set(shades[category], 4 * (w * y + x));
      const [r, g, b, alpha] = shades[category];
      const lo = Math.min(r, g, b), hi = Math.max(r, g, b);
      const eligible = alpha === 255 && lo >= 176 && hi <= 244 && hi - lo <= 20;
      return eligible && !outline.some(([u, v]) => Math.max(Math.abs(x - u), Math.abs(y - v)) <= 1);
    });
    const baseline = pixels(inkMaskRuns(data, w, h));
    const expected = new Set(baseline);
    for (const p of safeGray) {
      if (cardinal(p, fringeCore) || safeGray.some(q => cardinal(q, fringeCore) && cardinal(p, q))) {
        expected.add(key(...p));
      }
    }
    assert.deepEqual(pixels(inkMaskRuns(data, w, h, { inpaintFringe: true })), expected);
    fringeStates++;
  }
}
const fringeWitness = rgb([fringeCore]);
for (const p of [[9, 6], [10, 6], [11, 6]]) fringeWitness.set(shades[4], 4 * (w * p[1] + p[0]));
const fringeActual = pixels(inkMaskRuns(fringeWitness, w, h, { inpaintFringe: true }));
assert.throws(() => assert.deepEqual(pixels(inkMaskRuns(fringeWitness, w, h)), fringeActual));
const unboundedFringe = new Set(fringeActual).add(key(11, 6));
assert.throws(() => assert.deepEqual(unboundedFringe, fringeActual));
const paperBoundaryWitness = rgb([fringeCore]);
paperBoundaryWitness.set(shades[4], 4 * (w * 6 + 9));
paperBoundaryWitness.set(shades[2], 4 * (w * 6 + 10));
paperBoundaryWitness.set(shades[1], 4 * (w * 6 + 11));
const paperBoundary = pixels(inkMaskRuns(paperBoundaryWitness, w, h, { inpaintFringe: true }));
assert.equal(paperBoundary.has(key(10, 6)), true, "connected antialias at 244 reaches the mask");
assert.equal(paperBoundary.has(key(11, 6)), false, "paper at 245 never enters the mask");
assert.match(routine, /inkMaskRuns\(pixels, cropBox\.w, cropBox\.h, \{\s*inpaintFringe: true,\s*focus: cropBox\.focus,/);
assert.match(routine, /projectInkRuns\(shape\.runs,/);
console.log(`${fringeStates} fringe cases plus old-halo, 225-cutoff and unbounded-growth negative controls passed.`);

// Finite count oracle: thresholds around the interior background, rim, and
// dominant tone; dark pixels already in the sparse glyph mask do not vote.
let paperCases = 0;
for (const width of [12, 16, 20]) for (const height of [12, 16]) for (const tone of [249, 252, 255]) {
  const gx = Math.floor(width / 2), gy = Math.floor(height / 2);
  const maskIndex = gy * width + gx;
  const inside = [], outside = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x;
    if (p !== maskIndex) (x < 2 || x >= width - 2 || y < 2 || y >= height - 2 ? outside : inside).push(p);
  }
  const n = inside.length, m = outside.length;
  for (const badInner of [0, Math.floor(n * .02), Math.floor(n * .02) + 1])
    for (const badRim of [0, Math.floor(m * .1), Math.floor(m * .1) + 1])
      for (const alt of [0, Math.floor(n * .2) - badInner, Math.floor(n * .2) + 1 - badInner])
        for (const reverse of [false, true]) {
          const data = new Uint8ClampedArray(width * height * 4);
          const write = (p, v) => data.set([v, v, v, 255], p * 4);
          for (let p = 0; p < width * height; p++) write(p, tone);
          write(maskIndex, 15);
          const ink = reverse ? [...inside].reverse() : inside;
          for (const p of ink.slice(0, badInner)) write(p, 130);
          for (const p of ink.slice(badInner, badInner + alt)) write(p, tone - 1);
          for (const p of outside.slice(0, badRim)) write(p, 130);
          const nearGlyph = (p) => Math.max(Math.abs(p % width - gx), Math.abs(Math.floor(p / width) - gy)) <= 3;
          const darkSamples = ink.slice(0, badInner).concat(outside.slice(0, badRim));
          const intactNeighborhood = !darkSamples.some(nearGlyph);
          const admitted = badInner <= Math.floor(n * .02) && badInner + alt <= Math.floor(n * .2) &&
            (badRim <= Math.floor(m * .1) || intactNeighborhood);
          assert.deepEqual(flatPaperColor(data, width, height, [[gx, gy, 1]]), admitted ? [tone, tone, tone] : null);
          paperCases++;
        }
}
const checkPaperRouting = (code) => {
  assert.match(code, /paper = flatPaperColor\(pixels, cropBox\.w, cropBox\.h, runs, \{ allowQuantized: true \}\)/);
  assert.match(code, /if \(paper\) \{[\s\S]*?pathShape\(octx, shape\);\s*octx\.fill\(\);[\s\S]*?continue;/);
};
checkPaperRouting(routine);
assert.throws(() => checkPaperRouting(routine.replace("pathShape(octx, shape);", "octx.fillRect(bb.x, bb.y, bb.w, bb.h);")));
console.log(`${paperCases} flat-paper admission cases and a broad-paint wiring negative control passed.`);

// Force a failing rim with a black frame; the exact-distance oracle moves
// the unchanged glyph mask toward and away from that frame.
let nearPaperCases = 0;
for (const width of [18, 24, 30]) for (const height of [16, 22, 28])
  for (const side of ["left", "right", "top", "bottom"]) for (const gap of [1, 2, 3, 4, 5, 6]) {
    const frame = (x, y) => side === "left" ? x < 2 : side === "right" ? x >= width - 2 :
      side === "top" ? y < 2 : y >= height - 2;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (frame(x, y)) {
      const p = (y * width + x) * 4;
      data.fill(0, p, p + 3);
    }
    const x = side === "left" ? 1 + gap : side === "right" ? width - 2 - gap : Math.floor(width / 2);
    const y = side === "top" ? 1 + gap : side === "bottom" ? height - 2 - gap : Math.floor(height / 2);
    const runs = [[x, y, 1]];
    assert.deepEqual(flatPaperColor(data, width, height, runs), gap > 3 ? [255, 255, 255] : null);
    nearPaperCases++;
  }
const neighborhoodCode = readFileSync(new URL("../../src/flat-paper.js", import.meta.url), "utf8");
const blockedHalo = new Function(neighborhoodCode.replaceAll("export function", "function")
  .replace("&& !hasMatchingNeighborhood(rgba, width, height, runs, masked, color)", "") + "; return flatPaperColor;")();
const framed = new Uint8ClampedArray(24 * 20 * 4).fill(255);
for (let y = 0; y < 20; y++) for (const x of [0, 1]) {
  const p = (y * 24 + x) * 4;
  framed.fill(0, p, p + 3);
}
assert.throws(() => assert.deepEqual(blockedHalo(framed, 24, 20, [[8, 8, 2]]), [255, 255, 255]));
console.log(nearPaperCases + " panel-border distance cases and old rim-only negative control passed.");

await import("./cleanup-check.mjs");
