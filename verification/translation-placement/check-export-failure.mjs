import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { exportPageBlob, pageCanvasContext, assertPageCanvasAlive } from "../../src/render.js";

const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
const handlers = main.slice(main.indexOf("function pageRasterError("), main.indexOf("function maybeNameProject("));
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
  const statuses = [], exports = [], added = [];
  let generated = 0;
  const globals = {
    state: { pages, name:"fixture" }, activePage: () => pages[selected], busy:false,
    setBusy: v => { globals.busy = v; }, setStatus: (...s) => statuses.push(s),
    workingImage: async p => ({ mode:p.mode }), getPageImage: async () => ({img:{}}),
    globalTextStyle: () => ({size:24}), nextFrame: async () => {}, console: {error(){}},
    download: (blob, name) => exports.push({blob,name}),
    exportPageBlob: async image => {
      if (image.mode !== "ok") throw new Error("failed raster");
      return {};
    },
    JSZip: class {
      file(name) { added.push(name); }
      async generateAsync() { generated++; return {}; }
    },
  };
  const before = JSON.stringify(pages);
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
await assert.rejects(observe(handlers.replace("setStatus(`Lỗi xuất PNG: ${err.message}`);",
  'setStatus("Đã xuất PNG.", false, true);'), ["silent","ok","ok"], "exportPng"), /only on success/);
console.log(`Raster failure: ${outcomes.length} renderer outcomes, ${cases} handler traces, two broken handlers rejected.`);
