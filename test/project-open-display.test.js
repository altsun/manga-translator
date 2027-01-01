import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { createSaveIndicator } from "../src/save-indicator.js";
import { createProjectOpenGate, prepareSavedProject } from "../src/project-open.js";
import { downsamplePreview, previewRasterSize } from "../src/preview-downsample.js";
import { keepOriginalEnabled, pageRenderPolicy } from "../src/page-policy.js";
import { uiText, uiTemplate, uiTextIn, uiTextCanonical, uiTemplateCanonical } from "../src/ui-locale.js";

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const extract = (start, end) => main.slice(main.indexOf(start), main.indexOf(end, main.indexOf(start)));
const openSource = extract("async function loadProjectFile(", "/* ---------------- UI wiring");
const displaySource = extract("function pageRasterError(", "async function encodePagePng(") +
  extract("let resultRaster = null;", "function scheduleResult(") +
  extract("async function renderActive(", "function fitScale(") +
  extract("async function renderResult(", "/* ---------------- Overlay");

export async function checkDisplay({ compare, failure, clean, separateBackground, alteredSource = displaySource, alteredOpen = openSource }) {
  const statuses = [], painted = [], saves = [];
  let rows = ["old"], regionRows = ["old"], inspector = ["old"], resultGuides = ["old"];
  const old = { id: "a" }, page = { id: "a", regions: [], imageBlob: {} };
  if (clean) page.cleanBlob = {};
  const candidate = { name: "new", pages: [page], settings: { style: {} } };
  let canvasStarted;
  const pending = new Promise((resolve) => { canvasStarted = resolve; });
  let continueCanvas;
  const release = new Promise((resolve) => { continueCanvas = resolve; });
  const noop = () => {};
  const classList = { add: noop, remove: noop };
  const gate = createProjectOpenGate();
  const img = { src: "fixture", naturalWidth: 2, naturalHeight: 3 };
  const outgoing = { name: "old", pages: [old], tm: [], display: { compare, scale: 1 } };
  const ctx = {
    uiText,
    uiTextIn,
    uiTemplate,

    uiTextCanonical,

    uiTemplateCanonical,
    state: outgoing, saveIndicator: createSaveIndicator(),
    projectOpen: gate, prepareSavedProject, bootReady: Promise.resolve(), busy: false, drag: null,
    currentStroke: null, drawStart: null, resultRaf: 19,
    cancelAnimationFrame: (id) => assert.equal(id, 19),
    document: { body: { inert: false } }, setBusy: noop, setStatus: (status) => statuses.push(status),
    enforceTranslationFontPolicy: noop,
    console: { error: noop }, importWorkspaceProject: async () => {
      if (failure === "prepare") throw Error("prepare");
      return candidate;
    },
    settlePendingTm(model) { assert.equal(model, outgoing); model.tm.push("settled"); },
    persistProject: async (model) => {
      if (model === outgoing) assert.deepEqual(model.tm, ["settled"]);
      if (failure === "save" && model === candidate) throw Error("save");
      saves.push(model.name);
    },
    selectedId: null, projectDirty: true, persistSoon: { cancel: noop }, persistOnly: { cancel: noop },
    resetHistory() { candidate.display = { compare, scale: 1 }; },
    dropPageImage: noop, dropCleanImage: noop, renderGlobalFields: noop, applyCompareUI: noop,
    applyToolsPos: noop, renderPages: async () => { if (failure === "pages") throw Error("pages"); rows = ["new"]; },
    activePage: () => ctx.state.pages[0], applyScale: noop, renderOverlay: noop, renderRegionsList: () => { regionRows = ["new"]; },
    renderFields: () => { inspector = ["new"]; }, makeThumb: noop, imageDisplay: { begin: noop, commit: () => true },
    syncPageKeepUI: noop, keepOriginalEnabled, pageRenderPolicy,
    getPageImage: async () => {
      if (failure === "original") throw Error("original");
      return { img };
    },
    workingImage: async () => { canvasStarted(); await release; if (failure === "working") throw Error("working"); return img; },
    renderResultRegions() { resultGuides = ["new"]; },
    pageCanvasContext(canvas, width, height) {
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw Error("context");
      return context;
    },
    previewRasterSize,
    downsamplePreview: async (...args) => {
      if (failure === "downsample") throw Error("downsample");
      return downsamplePreview(...args);
    },
    assertPageCanvasAlive: noop,
    updateResultEmpty: noop, globalTextStyle: () => ({ size: 24 }),
    renderPage: (_img, _regions, options) => {
      if (failure === "canvas") throw Error("canvas");
      assert.equal(options.skipErase, clean);
      return { width: 2, height: 3 };
    },
    els: { regionList: { replaceChildren: () => { regionRows = []; } },
      fields: { replaceChildren: () => { inspector = []; } }, pagesList: { replaceChildren: () => { rows = []; } }, projectName: {}, overlay: { replaceChildren: noop }, pageImg: { removeAttribute: noop },
      resultRegions: { replaceChildren: () => { resultGuides = []; } },
      panes: { classList }, emptyHint: { classList }, pageInfo: {}, resultStage: { style: {} },
      resultCanvas: { width: 9, style: {}, getContext: () => failure === "context" ? null :
        { clearRect: noop, drawImage: () => { if (failure === "draw") throw Error("draw"); painted.push("new"); } } } },
  };
  ctx.projectRealPages = (model) => model.chapters
    ? model.chapters.flatMap((chapter) => chapter.pages || []).filter((item) => !item.pending)
    : (model.pages || []);
  ctx.renderChaptersUI = noop;
  ctx.setLastProjectId = async () => {};
  runInNewContext(alteredOpen + alteredSource, ctx);
  const completion = ctx.loadProjectFile({});
  const expectsCompare = compare && !["prepare", "save", "original", "pages"].includes(failure);
  if (expectsCompare) {
    assert.equal(await Promise.race([pending.then(() => "compare"), completion.then(() => "finished")]),
      "compare", "project open finished without starting the expected comparison");
    try {
      // Let an open that forgot to await comparison reach its success status.
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(ctx.document.body.inert, true);
      assert.deepEqual(resultGuides, [], "no interactive guides before the new comparison paints");
      assert.ok(!statuses.some((s) => s.startsWith("Đã mở ")));
      if (separateBackground) await ctx.renderResult();
      if (failure === "stale") page.imageBlob = {};
    } finally { continueCanvas(); await completion; }
  } else {
    continueCanvas();
    await completion;
  }
  const committed = !["prepare", "save"].includes(failure);
  const success = failure === "none" ||
    (!compare && ["working", "canvas", "context", "draw", "downsample", "stale"].includes(failure));
  assert.equal(ctx.state.name, committed ? "new" : "old");
  assert.deepEqual(saves, failure === "prepare" ? [] : failure === "save" ? ["old"] : ["old", "new"]);
  assert.match(statuses.at(-1), success ? /^Đã mở / : committed ? /^Đã lưu project mới nhưng chưa hiển thị được:/ : /^Lỗi mở project:/);
  assert.equal(painted.length, expectsCompare && failure === "none" ? 1 : 0);
  assert.deepEqual(rows, !committed ? ["old"] : failure === "pages" ? [] : ["new"]);
  const expectedUI = !committed ? ["old"] : ["original", "pages"].includes(failure) ? [] : ["new"];
  assert.deepEqual(regionRows, expectedUI);
  assert.deepEqual(resultGuides, !committed ? ["old"] : expectsCompare && failure === "none" ? ["new"] : []);
  assert.deepEqual(inspector, expectedUI);
  assert.equal(ctx.document.body.inert, false);
  assert.equal(gate.active, false);
}

test("an archive waits for the initial compare canvas, or reports a committed display failure", async () => {
  for (const failure of ["none", "prepare", "save", "original", "working", "canvas", "context", "draw", "downsample", "pages", "stale"]) {
    for (const compare of [false, true]) for (const clean of [false, true]) {
      for (const separateBackground of [false, true]) {
        await checkDisplay({ compare, clean, failure, separateBackground });
      }
    }
  }
});

test("negative control detects archive success before comparison paints", async () => {
  const mutated = displaySource.replace("await renderResult({ throwOnError: true })", "renderResult({ throwOnError: true })");
  await assert.rejects(checkDisplay({ compare: true, clean: false, failure: "none",
    separateBackground: false, alteredSource: mutated }), { name: "AssertionError" });
});

test("negative controls detect missing inspector invalidation and a TM checkpoint without settlement", async () => {
  await assert.rejects(checkDisplay({
    compare: false, failure: "original", clean: false, separateBackground: false,
    alteredOpen: openSource.replace("els.fields.replaceChildren();", ""),
  }));
  await assert.rejects(checkDisplay({
    compare: true, failure: "pages", clean: false, separateBackground: false,
    alteredOpen: openSource.replace("els.resultRegions.replaceChildren();", "").replace("clearResultRaster();", ""),
  }), { name: "AssertionError" });
  await assert.rejects(checkDisplay({
    compare: false, failure: "none", clean: false, separateBackground: false,
    alteredOpen: openSource.replace("settlePendingTm(state);", ""),
  }));
});
