import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import {
  brushCommitSource,
  brushPointFromClient,
  brushPreviewVisible,
  isBrushSurface,
} from "../src/brush-surface.js";
import { uiText, uiTemplate, uiTextIn, uiTextCanonical, uiTemplateCanonical } from "../src/ui-locale.js";

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const plain = value => JSON.parse(JSON.stringify(value));
const coordsSource = main.match(/^function toImageCoords\([\s\S]*?^\}/m)?.[0];
const brushStart = main.indexOf("let brushMode = false;");
const brushEnd = main.indexOf("async function applyBrush()", brushStart);
assert.ok(coordsSource && brushStart >= 0 && brushEnd > brushStart, "missing production brush source");
const brushSource = main.slice(brushStart, brushEnd);

function makeClassList() {
  const values = new Set();
  return {
    toggle(name, on) {
      if (on) values.add(name);
      else values.delete(name);
    },
    contains(name) { return values.has(name); },
  };
}

function makeCanvas() {
  const operations = [];
  const ctx = {
    uiText,
    uiTextIn,
    uiTemplate,

    uiTextCanonical,

    uiTemplateCanonical,
    operations,
    beginPath() { operations.push("begin"); },
    arc() { operations.push("arc"); },
    moveTo() { operations.push("move"); },
    lineTo() { operations.push("line"); },
    stroke() { operations.push("stroke"); },
    fill() { operations.push("fill"); },
    clearRect() { operations.push("clear"); },
  };
  return {
    width: 300,
    height: 150,
    style: {},
    ctx,
    getContext() { return ctx; },
  };
}

function makeHarness({ compare = true } = {}) {
  const page = {
    width: 320,
    height: 400,
    keepOriginal: false,
    regions: [],
    brushMask: null,
  };
  const calls = { persist: 0, sync: 0 };
  const originalRect = { left: 18, top: 32, width: 640, height: 800 };
  const resultRect = { left: 407, top: 11, width: 640, height: 800 };
  const canvases = { original: makeCanvas(), translation: makeCanvas() };
  const el = () => ({
    classList: makeClassList(),
    getBoundingClientRect() { return originalRect; },
  });
  const resultStage = el();
  resultStage.getBoundingClientRect = () => resultRect;
  const els = {
    stage: el(),
    resultStage,
    brushLayer: canvases.original,
    resultBrushLayer: canvases.translation,
    brushSize: { value: "24" },
    overlay: { classList: makeClassList() },
    resultRegions: { classList: makeClassList() },
    brushBar: { classList: makeClassList() },
  };
  const env = {
    uiText,
    uiTextIn,
    uiTemplate,

    uiTextCanonical,

    uiTemplateCanonical,
    els,
    state: { display: { scale: 2, compare, fit: false } },
    activePage: () => page,
    keepOriginalEnabled: p => !!p?.keepOriginal,
    syncPageKeepUI: () => { calls.sync++; },
    schedulePersist: () => { calls.persist++; },
    brushCommitSource,
    brushPointFromClient,
    brushPreviewVisible,
    isBrushSurface,
    applyScale() {},
    renderOverlay() {},
    $: () => ({ classList: makeClassList() }),
    document: { createElement: makeCanvas },
  };
  const api = runInNewContext(`
    "use strict";
    ${coordsSource}
    ${brushSource}
    ({
      setBrushMode,
      startStroke,
      extendStroke,
      endStroke,
      renderBrush,
      state: () => ({ brushMode, currentStroke, brushStage }),
    })
  `, env);
  return { api, page, els, canvases, calls, originalRect, resultRect };
}

test("brush surface: policy admits both panes but commits only original page rasters", () => {
  assert.equal(isBrushSurface("original"), true);
  assert.equal(isBrushSurface("translation"), true);
  assert.equal(isBrushSurface("result"), false);
  assert.deepEqual(
    brushPointFromClient(447, 271, { left: 407, top: 11 }, 2),
    { x: 20, y: 130 },
  );
  assert.equal(brushPreviewVisible({
    surface: "translation", active: true, compare: true, pageReady: true,
  }), true);
  assert.equal(brushPreviewVisible({
    surface: "translation", active: true, compare: false, pageReady: true,
  }), false);
  assert.equal(brushCommitSource(false), "original");
  assert.equal(brushCommitSource(true), "clean");
});

test("brush surface: drawing on the translated pane edits page strokes and previews both layers", () => {
  const h = makeHarness({ compare: true });
  h.api.setBrushMode(true);
  assert.equal(h.els.overlay.classList.contains("brushing"), true);
  assert.equal(h.els.resultRegions.classList.contains("brushing"), true);

  h.api.startStroke({
    clientX: h.resultRect.left + 42,
    clientY: h.resultRect.top + 34,
  }, "translation");
  assert.deepEqual(plain(h.page.brushMask.strokes), [
    { size: 24, pts: [[21, 17]] },
  ]);
  assert.equal(h.api.state().brushStage, h.els.resultStage);
  assert.equal(h.canvases.original.style.display, "");
  assert.equal(h.canvases.translation.style.display, "");
  assert.equal(h.canvases.original.width, 640);
  assert.equal(h.canvases.translation.width, 640);
  assert.ok(h.canvases.original.ctx.operations.length > 0);
  assert.ok(h.canvases.translation.ctx.operations.length > 0);

  h.api.extendStroke({
    clientX: h.resultRect.left + 120,
    clientY: h.resultRect.top + 90,
  });
  assert.deepEqual(plain(h.page.brushMask.strokes[0].pts), [[21, 17], [60, 45]]);
  h.api.endStroke();
  assert.equal(h.api.state().currentStroke, null);
  assert.equal(h.api.state().brushStage, null);
  assert.equal(h.calls.persist, 1);
  assert.equal(h.calls.sync, 1);
});

test("brush surface: original and translated strokes share one page list; hidden translation stays dark", () => {
  const h = makeHarness({ compare: false });
  h.api.setBrushMode(true);
  h.api.startStroke({
    clientX: h.originalRect.left + 20,
    clientY: h.originalRect.top + 30,
  }, "original");
  h.api.endStroke();
  h.api.startStroke({
    clientX: h.resultRect.left + 50,
    clientY: h.resultRect.top + 60,
  }, "translation");
  h.api.endStroke();

  assert.equal(h.page.brushMask.strokes.length, 2);
  assert.deepEqual(plain(h.page.brushMask.strokes[0].pts), [[10, 15]]);
  assert.deepEqual(plain(h.page.brushMask.strokes[1].pts), [[25, 30]]);
  assert.equal(h.canvases.original.style.display, "");
  assert.equal(h.canvases.translation.style.display, "none");
  assert.equal(h.canvases.translation.width, 1);
  assert.equal(h.canvases.translation.height, 1);
  assert.equal(h.api.state().currentStroke, null);
});
