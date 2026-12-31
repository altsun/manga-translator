import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext as vmRunWithLocale } from "node:vm";
import { exportPageBlob, pageCanvasContext, assertPageCanvasAlive } from "../../src/render.js";
import { keepOriginalEnabled, pageRenderPolicy } from "../../src/page-policy.js";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

// Source slices executed here call the UI locale helpers; expose them on the sandbox.
function runInNewContext(code, sandbox) {
  sandbox.uiTextIn = uiTextIn;
  sandbox.uiTextCanonical = uiTextCanonical;
  sandbox.uiTemplate = uiTemplate;
  sandbox.uiTemplateCanonical = uiTemplateCanonical;
  return vmRunWithLocale(code, sandbox);
}


const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
const handlers = main.slice(main.indexOf("function pageRasterError("), main.indexOf("function maybeNameProject("))
  .replaceAll("\r\n", "\n");
const modes = ["ok", "null-context", "silent", "lost", "null-blob", "empty-blob", "wrong-type", "throws"];
const oldDocument = globalThis.document;
const outcomes = [];

function canvasFor(mode) {
  let probe;
  let lost = false;
  const ctx = {
    isContextLost: () => lost,
    createImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData: (pixel) => { if (mode !== "silent") probe = pixel; },
    getImageData: () => probe ?? { data: [0,0,0,0] },
    clearRect: () => { probe = undefined; },
    drawImage: () => { lost = mode === "lost"; },
  };
  return {
    getContext: () => mode === "null-context" ? null : ctx,
    toBlob: (receive) => {
      if (mode === "throws") throw new Error("encoder threw");
      receive(mode === "null-blob" ? null :
        new Blob(mode === "empty-blob" ? [] : ["fixture"], {
          type: mode === "wrong-type" ? "image/jpeg" : "image/png",
        }));
    },
  };
}
try {
  for (const mode of modes) {
    globalThis.document = { createElement: () => canvasFor(mode) };
    const image = { width: 32, height: 20 };
    const call = () => exportPageBlob(image, [], { skipErase: true });
    if (mode === "ok") assert.equal((await call()).type, "image/png");
    else await assert.rejects(call, /32×20px/);
    if (["null-context", "silent"].includes(mode)) assert.throws(() => pageCanvasContext(canvasFor(mode), 32, 20), /32×20px/);
    outcomes.push(mode);
  }
  const lost = pageCanvasContext(canvasFor("lost"), 32, 20);
  lost.drawImage();
  assert.throws(() => assertPageCanvasAlive(lost, 32, 20), /32×20px/);
} finally {
  if (oldDocument === undefined) delete globalThis.document;
  else globalThis.document = oldDocument;
}

async function observe(source, input, action, selected = 0) {
  const pages = input.map((mode, i) => ({ name: `p${i+1}.png`, mode, cleanBlob: {}, regions: [] }));
  const chapter = {};
  const statuses = [], exports = [], added = [];
  let generated = 0;
  let globals;
  globals = {
    state: { pages, chapters: [chapter], name:"fixture" }, activePage: () => pages[selected], busy:false,
    activeChapter: project => project.chapters[0], chapterLabel: () => "chapter",
    setBusy: v => { globals.busy = v; }, setStatus: (...s) => statuses.push(s),
    workingImage: async p => ({ mode:p.mode }), getPageImage: async () => ({img:{}}),
    globalTextStyle: () => ({size:24}), nextFrame: async () => {}, console: {error(){}},
    pageRenderPolicy, keepOriginalEnabled, confirm: () => true, schedulePersist: () => {},
    download: (blob, name) => exports.push({blob,name}),
    exportPageBlob: async image => {
      if (image.mode !== "ok") throw new Error("failed raster");
      return {};
    },
    loadJSZip: async () => globals.JSZip,
    JSZip: class {
      file(name) { added.push(name); }
      async generateAsync() { generated++; return {}; }
    },
  };
  Object.defineProperty(chapter, "pages", { get: () => globals.state.pages });
  const before = JSON.stringify(pages);
  Object.assign(globals, { uiTextIn, uiTemplate });
  await runInNewContext(source + "\n" + action + "()", globals);
  const firstBad = action === "exportPng" ? (input[selected] === "ok" ? -1 : selected) : input.findIndex(x => x !== "ok");
  assert.equal(exports.length, firstBad < 0 ? 1 : 0, "never download on failure");
  assert.equal(generated, action === "exportZip" && firstBad < 0 ? 1 : 0, "ZIP is constructed only after all pages succeed");
  assert.equal(added.length, action === "exportZip" ? firstBad < 0 ? pages.length : firstBad : 0);
  assert.equal(Boolean(statuses.at(-1)[2]), firstBad < 0, "status may report success only on success");
  assert.equal(Boolean(statuses.at(-1)[1]), false, "failure clears spinner");
  if (firstBad >= 0) assert.ok(statuses.at(-1)[0].includes(pages[firstBad].name), "name the failing page");
  assert.equal(globals.busy, false, "reset busy");
  assert.equal(JSON.stringify(pages), before, "unchanged page state");
}

let cases = 0;
for (const a of outcomes) for (const b of outcomes) for (const c of outcomes) {
  const input = [a,b,c];
  await observe(handlers, input, "exportZip");
  for (const selected of [0,1,2]) await observe(handlers, input, "exportPng", selected);
  cases += 4;
}
await assert.rejects(observe(handlers.replace("throw new Error(pageRasterError(page, err), { cause: err });",
  "return null;"), ["ok","null-blob","ok"], "exportZip"), /never download/);
await assert.rejects(observe(handlers.replace("setStatus(uiTemplate(\"loi-xuat-png-0\", undefined, err.message));",
  'setStatus("Đã xuất PNG.", false, true);'), ["silent","ok","ok"], "exportPng"), /only on success/);
console.log(`Raster failure: ${outcomes.length} renderer outcomes, ${cases} handler traces, two broken handlers rejected.`);

let keptWorkingCalls = 0;
let keptExport = null;
await runInNewContext(handlers + "\nencodePagePng(page, 24)", {
  pageRenderPolicy,
  page: {
    name: "cover.png", keepOriginal: true, cleanBlob: {}, imageBlob: {},
    regions: [{ id: "r", text: "Translated", style: {} }],
  },
  workingImage: async () => {
    keptWorkingCalls++;
    return { tag: "clean" };
  },
  getPageImage: async () => ({ img: { tag: "original" } }),
  exportPageBlob: async (image, regions, options) => {
    keptExport = { image, regions, options };
    return { type: "image/png" };
  },
});
assert.equal(keptWorkingCalls, 0, "kept export never decodes or uses the clean layer");
assert.equal(keptExport.image.tag, "original");
assert.deepEqual(keptExport.regions, [], "kept export ignores translated regions");
assert.equal(keptExport.options.skipErase, false);
assert.equal(keptExport.options.originalImage, null);
assert.equal(keptExport.options.preferredSize, 24);

// Independently schedule one project change at a controlled await. Neither
// cancelled work nor error handling may publish into the replacement project.
async function observeReplacement(source, { kind, at, error, rename = false, change, atLoad = false }) {
  const pages = ["first", "second", "third"].map(name => ({ name: name+".png", regions: [] }));
  const original = { pages, chapters: [], name: "old-project" };
  const chapter = {};
  Object.defineProperty(chapter, "pages", { get: () => original.pages });
  original.chapters.push(chapter);
  const replacement = { pages: [], name: "new-project" };
  const marker = "replacement status";
  const events = [], downloads = [];
  let step = 0;
  let touched = false;
  const hit = phase => {
    step++;
    events.push(phase);
    if (step !== at) return;
    touched = true;
    if (rename) original.name = replacement.name;
    else if (change) {
      change(original);
      events.push(marker);
    } else {
      ctx.state = replacement;
      events.push(marker);
    }
    if (error) throw Error("delayed failure");
  };
  const ctx = {
    state: original, busy: false,
    activePage: () => ctx.state.pages[0],
    activeChapter: project => project.chapters[0], chapterLabel: () => "chapter",
    setBusy: value => { ctx.busy = value; },
    setStatus: message => events.push("status:"+message),
    globalTextStyle: () => ({ size:24 }),
    pageRenderPolicy, keepOriginalEnabled, confirm: () => true, schedulePersist: () => {},
    workingImage: async () => ({}),
    nextFrame: async () => hit("yield"),
    exportPageBlob: async () => { hit("encode"); return {}; },
    download: (_blob, name) => downloads.push(name),
    console: { error() {} },
    loadJSZip: async () => {
      if (atLoad) hit("loadZip");
      return ctx.JSZip;
    },
    JSZip: class {
      constructor() { events.push("ctor"); }
      file() { events.push("add"); }
      async generateAsync() { hit("compress"); return {}; }
    },
  };
  await runInNewContext(source + "\n" + kind + "()", ctx);
  assert.ok(touched, "scheduled boundary reached");
  assert.equal(ctx.busy, false, "export releases busy");
  if (rename) {
    assert.deepEqual(downloads, [kind === "exportZip" ? "old-project_chapter.zip" : "old-project_first.translated.png"],
      "filename belongs to initiating workspace");
  } else if (change) {
    assert.equal(ctx.state, original);
    const aborted = pages.some(page => !original.pages.includes(page));
    if (aborted) {
      assert.equal(downloads.length, 0, "no obsolete page download");
      const later = events.slice(events.indexOf(marker) + 1);
      const expected = kind === "exportZip" ? 1 : 0;
      assert.equal(later.length, expected, "no more pages, progress or export errors after a list change");
      if (expected) assert.match(later[0], /^status:Đã hủy xuất ZIP vì danh sách trang thay đổi/);
    } else {
      assert.equal(downloads.length, error ? 0 : 1,
        "exports remain valid when added/reordered pages leave every job intact unless that boundary itself failed");
    }
  } else {
    assert.equal(ctx.state, replacement);
    assert.equal(downloads.length, 0, "no stale download");
    const later = events.slice(events.indexOf(marker) + 1);
    assert.ok(later.every(message =>
      message === "status:Đã hủy xuất ZIP vì danh sách trang thay đổi. Bấm Xuất ZIP để thử lại."),
    "only a cancellation notice may follow replacement, never progress, error or another page");
    assert.ok(later.length <= 1);
  }
}

let switched = 0;
for (const kind of ["exportZip","exportPng"]) {
  for (let at=1; at<=(kind==="exportZip" ? 7 : 1); at++) {
    for (const error of [false,true]) {
      await observeReplacement(handlers, { kind, at, error });
      switched++;
    }
    await observeReplacement(handlers, { kind, at, rename:true });
    switched++;
  }
}

for (const [mutant, at, error, pattern] of [
  [handlers.replace("if (state !== project) return false;", "if (state !== project) return true;"),
    1, false, /no stale download/],
  [handlers.replace("if (!cancelCheck()) return;\n    download(out, filename);", "download(out, filename);"),
    7, false, /no stale download/],
  [handlers.replace("if (cancelCheck()) {\n      console.error", "{\n      console.error"),
    7, true, /only a cancellation notice/],
]) {
  assert.notEqual(mutant, handlers);
  await assert.rejects(observeReplacement(mutant, {kind:"exportZip", at, error}), pattern);
}
console.log(`Project replacement: ${switched} schedules and three stale-export controls rejected.`);

const mutations = [
  state => { state.pages = state.pages.slice(0,-1); }, // actual page-delete path
  state => { state.pages.push({ name:"new.png" }); }, // actual page-add path
  state => { state.pages.reverse(); }, // guard also rejects reordering
  state => { state.pages = state.pages.map(page => ({ ...page })); }, // undo replaces entries
];
let changed = 0;
for (const change of mutations) for (let at=1; at<=7; at++) for (const error of [false,true]) {
  await observeReplacement(handlers, { kind:"exportZip", at, error, change });
  changed++;
}
const deleteTarget = state => { state.pages = state.pages.slice(1); };
for (const error of [false, true]) for (const change of [undefined, deleteTarget]) {
  await observeReplacement(handlers, { kind:"exportZip", at:1, error, change, atLoad:true });
}
const missesLoaderBoundary = handlers.replace(
  "await loadJSZip();\n    if (!cancelCheck()) return;\n    const zip",
  "await loadJSZip();\n    const zip",
);
assert.notEqual(missesLoaderBoundary, handlers);
await assert.rejects(observeReplacement(missesLoaderBoundary, {
  kind:"exportZip", at:1, error:false, atLoad:true,
}), /only a cancellation notice/);
console.log("ZIP preload: four failure/replacement schedules and one stale-constructor mutant.");
for (const error of [false,true]) {
  await observeReplacement(handlers, { kind:"exportPng", at:1, error, change:deleteTarget });
  changed++;
}

const ignoresList = handlers.replace(
  "if (state !== project) return false;\n    return jobs.every(({ page, chapter, imageBlob, cleanBlob, reviewKey: startReviewKey }) =>\n      project.chapters.includes(chapter) && chapter.pages.includes(page) &&\n      page.imageBlob === imageBlob && page.cleanBlob === cleanBlob && reviewKey(page) === startReviewKey);",
  "return state === project;",
);
const lateListCheck = handlers.replace(
  "if (!cancelCheck()) return;\n    download(out, filename);", "download(out, filename);",
);
for (const [mutant, at] of [[ignoresList,1], [lateListCheck,7]]) {
  assert.notEqual(mutant, handlers);
  await assert.rejects(observeReplacement(mutant, {
    kind:"exportZip", at, error:false, change:mutations[0],
  }), /no obsolete page download/);
}
const ignoresDeletedPng = handlers.replace("state === project && project.pages.includes(page)", "state === project");
assert.notEqual(ignoresDeletedPng, handlers);
await assert.rejects(observeReplacement(ignoresDeletedPng, {
  kind:"exportPng", at:1, error:false, change:deleteTarget,
}), /no obsolete page download/);
console.log(`Page-list changes: ${changed} schedules and three obsolete-page controls rejected.`);
