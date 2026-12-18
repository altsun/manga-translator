#!/usr/bin/env node
/**
 * Finite model for drawing the eraser brush in either the original or the
 * translated pane. Exhaustive checks cover pane-to-page coordinate transfer,
 * preview visibility, and the bitmap layer that receives a committed stroke.
 * Static wiring checks bind those policies to the production handlers.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BRUSH_SURFACES,
  brushCommitSource,
  brushPointFromClient,
  brushPreviewVisible,
  isBrushSurface,
} from "../../src/brush-surface.js";

const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const css = readFileSync(new URL("../../src/style.css", import.meta.url), "utf8").replaceAll("\r\n", "\n");

function verifySurfaces(accepts) {
  const domain = ["original", "translation", "result", "ORIGINAL", "", null];
  let states = 0;
  for (const surface of domain) {
    assert.equal(accepts(surface), surface === "original" || surface === "translation",
      `brush surface admission for ${String(surface)}`);
    states++;
  }
  assert.deepEqual(BRUSH_SURFACES, ["original", "translation"]);
  return states;
}

// The forward embedding is authored independently from the production inverse:
// place a known page point inside the selected pane, then require exact recovery.
function verifyCoordinates(pointAt) {
  const paneOrigins = {
    original: { left: 18, top: 32 },
    translation: { left: 347, top: 11 },
  };
  const shifts = [0, 1, 2, 3];
  const scales = [0.5, 1, 2, 3];
  let states = 0;
  for (const surface of ["original", "translation"]) {
    for (const dx of shifts) for (const dy of shifts) {
      const rect = {
        left: paneOrigins[surface].left + dx,
        top: paneOrigins[surface].top + dy,
      };
      for (const scale of scales) {
        for (let x = 0; x <= 5; x++) for (let y = 0; y <= 4; y++) {
          const clientX = rect.left + x * scale;
          const clientY = rect.top + y * scale;
          const point = pointAt(clientX, clientY, rect, scale);
          assert.equal(point.x, x, `page x from ${surface} pane`);
          assert.equal(point.y, y, `page y from ${surface} pane`);
          states++;
        }
      }
    }
  }
  return states;
}

function verifyVisibility(visible) {
  const surfaces = ["original", "translation", "result"];
  let states = 0;
  for (const surface of surfaces)
  for (const active of [false, true])
  for (const compare of [false, true])
  for (const pageReady of [false, true]) {
    const expected = active && pageReady &&
      (surface === "original" || surface === "translation") &&
      (surface === "original" || compare);
    assert.equal(
      visible({ surface, active, compare, pageReady }),
      expected,
      `preview visibility surface=${surface} active=${active} compare=${compare} page=${pageReady}`,
    );
    states++;
  }
  return states;
}

function verifyCommitTarget(source) {
  let states = 0;
  for (const surface of ["original", "translation"])
  for (const hasClean of [false, true]) {
    const target = source(hasClean);
    assert.equal(target, hasClean ? "clean" : "original",
      `commit target for ${surface} strokes`);
    assert.notEqual(target, "translation", "translated preview is never the edit target");
    states++;
  }
  return states;
}

function sliceBetween(source, startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `missing production slice: ${label}`);
  return source.slice(start, end);
}

function verifyWiring({ mainSource = main, htmlSource = html, cssSource = css } = {}) {
  for (const symbol of ["brushCommitSource", "brushPointFromClient", "brushPreviewVisible", "isBrushSurface"]) {
    assert.ok(mainSource.includes(symbol), `main.js must import/use ${symbol}`);
  }

  const stageStart = htmlSource.indexOf('id="resultStage"');
  const stageEnd = htmlSource.indexOf('<span class="pane-label">Bản dịch</span>', stageStart);
  assert.ok(stageStart >= 0 && stageEnd > stageStart, "resultStage must exist in index.html");
  const resultStage = htmlSource.slice(stageStart, stageEnd);
  const canvasAt = resultStage.indexOf('id="resultCanvas"');
  const regionsAt = resultStage.indexOf('id="resultRegions"');
  const brushAt = resultStage.indexOf('id="resultBrushLayer"');
  assert.ok(canvasAt >= 0 && regionsAt > canvasAt && brushAt > regionsAt,
    "result pane must contain its canvas, guide overlay, then brush preview layer");

  const pointerRule = cssSource.match(/\.result-regions\.brushing\s*\{([^}]*)\}/)?.[1];
  assert.ok(pointerRule, "translated guide overlay needs a brushing pointer rule");
  assert.match(pointerRule, /pointer-events\s*:\s*auto/);
  assert.match(pointerRule, /cursor\s*:\s*crosshair/);
  assert.match(pointerRule, /touch-action\s*:\s*none/);

  const coords = mainSource.match(/function toImageCoords\([\s\S]*?^\}/m)?.[0];
  assert.ok(coords && coords.includes("brushPointFromClient("),
    "toImageCoords must use the verified page-coordinate conversion");

  const brushSection = sliceBetween(
    mainSource, "let brushMode = false;", "async function applyBrush()", "brush interaction section",
  );
  assert.ok(brushSection.includes('els.resultRegions.classList.toggle("brushing", on)'),
    "entering brush mode must give the translated pane pointer capture");
  assert.match(
    brushSection,
    /function startStroke\(e, surface\)[\s\S]*?surface === "translation" \? els\.resultStage : els\.stage[\s\S]*?brushStage = stage;[\s\S]*?toImageCoords\(e, stage\)/,
    "startStroke must select the pressed pane before converting the pointer",
  );
  assert.match(
    brushSection,
    /function extendStroke\(e\)[\s\S]*?toImageCoords\(e, brushStage \|\| els\.stage\)/,
    "pointer moves must stay in the pane where the stroke began",
  );
  assert.match(
    brushSection,
    /drawBrushLayer\(\s*els\.brushLayer,[\s\S]*?surface:\s*"original"/,
    "original brush preview layer must render the shared stroke list",
  );
  assert.match(
    brushSection,
    /drawBrushLayer\(\s*els\.resultBrushLayer,[\s\S]*?surface:\s*"translation"/,
    "translated brush preview layer must render the shared stroke list",
  );

  const originalPointer = sliceBetween(
    mainSource,
    'window.addEventListener("pointermove"',
    "function finishTranslationDrag",
    "window pointermove",
  );
  assert.match(originalPointer, /if \(currentStroke\) \{\s*extendStroke\(e\);/,
    "window pointer moves must extend the active brush stroke");

  const translatedPointer = sliceBetween(
    mainSource,
    'els.resultRegions.addEventListener("pointerdown"',
    "const RESULT_ARROWS",
    "translated pane pointerdown",
  );
  assert.match(
    translatedPointer,
    /if \(brushMode\) \{\s*startStroke\(e, "translation"\);/,
    "translated pane must start a brush stroke instead of moving translation guides",
  );

  const overlayPointer = sliceBetween(
    mainSource,
    'els.overlay.addEventListener("pointerdown"',
    "function syncQuadBbox",
    "original pane pointerdown",
  );
  assert.match(
    overlayPointer,
    /if \(brushMode\) \{\s*startStroke\(e, "original"\);/,
    "original pane must continue to start original-surface brush strokes",
  );

  const apply = mainSource.match(/^async function applyBrush\(\) \{[\s\S]*?^\}/m)?.[0];
  assert.ok(apply, "missing applyBrush handler");
  assert.ok(
    apply.includes('brushCommitSource(!!page.cleanBlob) === "clean"') &&
      apply.includes("getCleanImage(page)") && apply.includes("getPageImage(page)"),
    "brush commit must select only the clean or original page raster",
  );
  assert.ok(!apply.includes("resultCanvas") && !apply.includes("els.resultRegions"),
    "brush commit must never rasterize the translated preview");
  return 7;
}

const surfaceStates = verifySurfaces(isBrushSurface);
const coordinateStates = verifyCoordinates(brushPointFromClient);
const visibilityStates = verifyVisibility(brushPreviewVisible);
const commitStates = verifyCommitTarget(brushCommitSource);
verifyWiring();

const modelMutants = [
  ["coordinates must respect the selected pane origin",
    (x, y, rect, scale) => brushPointFromClient(x + 1, y, rect, scale)],
  ["translated preview must stay hidden outside compare mode",
    (opts) => brushPreviewVisible({
      ...opts,
      surface: opts.surface === "translation" ? "original" : opts.surface,
    })],
  ["commit target must be the working page raster",
    () => "translation"],
];
for (const [name, mutant] of modelMutants) {
  assert.throws(() => {
    if (name.startsWith("coordinates")) verifyCoordinates(mutant);
    else if (name.startsWith("translated")) verifyVisibility(mutant);
    else verifyCommitTarget(mutant);
  }, assert.AssertionError, name);
}

const altered = (source, from, to) => {
  assert.ok(source.includes(from), `mutant marker missing: ${from}`);
  return source.replace(from, to);
};
const wiringMutants = [
  ["translated pane pointer wiring",
    () => verifyWiring({
      mainSource: altered(main, 'startStroke(e, "translation");', 'startStroke(e, "original");'),
    })],
  ["translated preview layer wiring",
    () => verifyWiring({
      mainSource: altered(
        main,
        'surface: "translation", active, compare, pageReady',
        'surface: "original", active, compare, pageReady',
      ),
    })],
  ["stage-aware pointer conversion",
    () => verifyWiring({
      mainSource: altered(main, "const p = toImageCoords(e, stage);", "const p = toImageCoords(e);"),
    })],
  ["original-only commit target",
    () => verifyWiring({
      mainSource: altered(
        main,
        "? (await getCleanImage(page)).img",
        "? (await els.resultCanvas).img",
      ),
    })],
  ["translated pane pointer capture CSS",
    () => verifyWiring({
      cssSource: altered(css, "pointer-events: auto; cursor: crosshair; touch-action: none;", "pointer-events: none;"),
    })],
  ["translated brush layer DOM",
    () => verifyWiring({
      htmlSource: altered(html, '<canvas id="resultBrushLayer" class="brush-layer"></canvas>', ""),
    })],
];
for (const [name, mutate] of wiringMutants) {
  assert.throws(mutate, assert.AssertionError, name);
}

console.log(JSON.stringify({
  model: "brush-surface",
  results: {
    surfaceAdmission: surfaceStates,
    coordinateTransfer: coordinateStates,
    previewVisibility: visibilityStates,
    commitTarget: commitStates,
    wiringBindings: 7,
    rejectedMutants: modelMutants.length + wiringMutants.length,
  },
  verdict: "PASS",
}, null, 2));
