import test from "node:test";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from "../src/ui-locale.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canResetPage, keepOriginalEnabled, originalPage } from "../src/page-policy.js";
import { makeChapter, makeProject, projectMetadata, projectAssets, hydrateProject } from "../src/workspace-model.js";
import { normalizeTranslationProfile } from "../src/translation-profile.js";

// Exercise the actual click, selection and history handlers without an AI model.
// Storage, DOM, timers and confirm are controllable boundary ports.
const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
function section(from, to) {
  const i = main.indexOf(from), j = main.indexOf(to, i);
  assert.ok(i >= 0 && j > i);
  return main.slice(i, j);
}
const code = section("const activePage =", "// Các thuộc tính") +
  section("let history = []", "function reportAutosaveError(") +
  section("function pageActionsBlocked(", "function togglePageKeep(");
const noop = () => {};
function editor(options = {}) {
  const reader = makeChapter({ kind: "reader", id: "reader", readerPages: ["peer", "p", "gap"] });
  const manual = makeChapter({ id: "manual" });
  const page = (id, readerIndex) => ({
    id, readerPageId: id, readerIndex, pending: false, name: id + ".png", sourceUrl: "fixture:" + id,
    width: 20, height: 20, mime: "image/png", thumb: "thumb:" + id,
    imageBlob: new Blob(["original", id]), cleanBlob: new Blob(["clean", id]),
    brushMask: { strokes: [{ size: 5, pts: [[1, 3]] }] }, keepOriginal: true,
    regions: [{ id: "r", text: id + " translated", source: "OCR", translationPosition: { x: 8, y: 4 } }],
  });
  reader.pages = [page("peer", 0), page("p", 1), { ...page("gap", 2), pending: true,
    regions: [], brushMask: null, imageBlob: null, cleanBlob: null, thumb: null, keepOriginal: false }];
  manual.pages = [page("other", 0)];
  reader.activePageId = "p";
  const state = makeProject({ chapters: [reader, manual] });
  state.tm = [{ src: "old", dst: "memory" }];
  state.glossary = [{ src: "old", dst: "glossary" }];
  const statuses = [], saves = [], requests = [], dropped = [], cancelled = [];
  const timer = name => ({ cancel: () => cancelled.push(name) });
  const els = { pageImg: {}, projectName: {}, pagesList: { querySelector: noop }, btnResetPage: {}, btnUndo: {}, btnRedo: {} };
  const env = {
    uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical,
    state, canResetPage, keepOriginalEnabled, originalPage, normalizeTranslationProfile, els,
    selectedId: "r", drag: null, drawStart: null, currentStroke: null, brushMode: false, drawMode: false,
    projectDirty: false, projectOpen: { active: false }, queueRunning: false, autoRunning: false, busy: false,
    debounce: () => timer("history"), refresh: timer("refresh"), persistSoon: timer("persist"),
    imageDisplay: { rebind: () => true }, clearResultRaster: noop, settlePendingTm: noop,
    dropCleanImage: id => dropped.push(id), renderGlobalFields: noop, renderOverlay: noop,
    renderRegionsList: noop, renderFields: noop, renderPages: noop, updatePageInfo: noop,
    renderBrush: noop, renderResult: noop, initTransUI: noop, initGeminiLimitsUI: noop,
    $: id => els[id], queueThumb: noop, CSS: { escape: id => id },
    setStatus: msg => statuses.push(msg),
    confirm: msg => { requests.push(msg); return true; },
    enforceTranslationFontPolicy: noop,
    persistProject: async project => saves.push(hydrateProject(projectMetadata(project), projectAssets(project))),
    reportAutosaveError: err => assert.fail(err), ...options,
  };
  const api = new Function(...Object.keys(env), code + `
    resetHistory();
    return { resetActivePage, undo, redo, syncPageKeepUI, selection: () => selectedId,
      historyState: () => [hIndex, history.length], switchTo: p => { state = p; } };`)(...Object.values(env));
  cancelled.length = 0; // Disregard initial resetHistory().
  return { ...api, state, els, statuses, saves, requests, dropped, cancelled };
}

test("reset only the confirmed page, including unsaved edits; Undo/Redo preserve pending slots and source blobs", () => {
  const a = editor();
  const [peer, target, gap] = a.state.pages;
  target.regions[0].text = "last keystroke";
  const before = projectMetadata(a.state);
  const other = a.state.chapters[1].pages[0];
  a.syncPageKeepUI();
  assert.equal(a.els.btnResetPage.disabled, false);
  a.resetActivePage();
  assert.match(a.requests[0], /trang 2 .*p\.png/);
  assert.deepEqual(a.cancelled, ["refresh", "persist", "history"]);
  assert.equal(a.selection(), null);
  assert.deepEqual(a.dropped, ["p"]);
  assert.equal(a.state.pages[0], peer);
  assert.equal(a.state.pages[2], gap);
  assert.equal(a.state.chapters[1].pages[0], other);
  assert.equal(a.state.pages[1].imageBlob, target.imageBlob);
  assert.deepEqual(a.state.pages[1], { ...target, regions: [], cleanBlob: null, brushMask: null, keepOriginal: false });
  const after = projectMetadata(a.state);
  assert.deepEqual(projectMetadata(a.saves[0]), after);
  assert.equal(a.saves[0].pages[1].cleanBlob, null);
  assert.equal(a.saves[0].pages[1].imageBlob, target.imageBlob);
  a.syncPageKeepUI();
  assert.equal(a.els.btnResetPage.disabled, true);
  a.resetActivePage();
  assert.equal(a.requests.length, 1);
  assert.equal(a.saves.length, 1);
  a.undo();
  assert.deepEqual(projectMetadata(a.state), before);
  assert.equal(a.els.btnRedo.disabled, false, "Undo must make Redo clickable");
  assert.equal(a.state.pages[1].cleanBlob, target.cleanBlob);
  assert.equal(a.state.pages[0].imageBlob, peer.imageBlob);
  assert.equal(a.state.pages[2].pending, true);
  assert.equal(a.state.chapters[1].pages[0], other);
  // Simulate a not-yet-committed brush edit. History must not share stroke objects.
  a.state.pages[0].brushMask.strokes.pop();
  a.redo();
  assert.deepEqual(projectMetadata(a.state), after);
  assert.equal(a.els.btnRedo.disabled, true);
  a.undo();
  assert.deepEqual(projectMetadata(a.state), before);
  assert.equal(a.els.btnRedo.disabled, false, "Undo must make Redo clickable");
});

test("cancel, stale selection, busy gates, gestures and missing pages cannot reset or save", () => {
  let a;
  for (const options of [{ busy: true }, { autoRunning: true }, { queueRunning: true },
    { projectOpen: { active: true } }, { drag: {} }, { currentStroke: {} }, { drawStart: {} },
    { confirm: () => false }, { confirm: () => { a.state.activeId = "peer"; return true; } },
    { confirm: () => { a.switchTo(makeProject()); return true; } }]) {
    a = editor(options);
    const pages = [...a.state.pages];
    a.resetActivePage();
    assert.deepEqual(a.state.pages, pages);
    assert.deepEqual(a.historyState(), [0, 1]);
    assert.equal(a.saves.length + a.dropped.length + a.cancelled.length, 0);
  }
  const missing = editor();
  missing.state.activeId = "gap";
  missing.resetActivePage();
  assert.equal(missing.requests.length, 0);
});

test("storage fault is visible, Undo retains the original edit and retry saves cleanly", async () => {
  for (const name of ["QuotaExceededError", "ProjectRevisionConflict"]) {
    const attempts = [];
    const a = editor({ persistProject: async model => {
      attempts.push(model.pages[1].regions.length);
      if (attempts.length === 1) throw new DOMException("conflict", name);
    } });
    a.resetActivePage();
    await Promise.resolve();
    assert.match(a.statuses.at(-1), name === "QuotaExceededError" ? /Chưa lưu/ : /conflict/);
    a.undo();
    assert.equal(a.state.pages[1].regions[0].text, "p translated");
    a.resetActivePage();
    assert.deepEqual(attempts, [0, 1, 0]);
  }
});

test("repeated reset/undo/re-edit keeps bounded history and invalidates a stale redo branch", () => {
  const a = editor();
  for (let i = 0; i < 200; i++) {
    a.state.pages[1].regions[0].text = String(i);
    a.resetActivePage();
    a.undo();
    assert.equal(a.state.pages[1].regions[0].text, String(i));
    assert.ok(a.historyState()[1] <= 60);
  }
  a.resetActivePage();
  a.redo();
  assert.equal(a.state.pages[1].regions.length, 0);
  assert.equal(a.state.pages[0].regions[0].text, "peer translated");
});
