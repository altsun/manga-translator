import { withCanvasProbe } from "../canvas-probe-fixture.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderPage, exportPageBlob } from "../../src/render.js?render-space-verification";

// At the Canvas boundary, verify the observable extent and raster mapping
// without requiring a browser or duplicating the placement implementation.
const priorDocument = globalThis.document;
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, "canvas");
    const draws = [];
    return {
      draws,
      getContext() { return withCanvasProbe({
        canvas: this,
        drawImage: (...args) => draws.push(args),
        measureText: text => ({ width: text.length }),
        save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
      }); },
      toBlob(callback) { callback({ width: this.width, height: this.height, draws, size:1, type:"image/png" }); },
    };
  },
};

function verifyCanvas(out, page, raster, overlayOriginal) {
  const w = page.naturalWidth || page.width;
  const h = page.naturalHeight || page.height;
  assert.deepEqual([out.width, out.height], [w, h], "original page extent");
  assert.deepEqual(out.draws, [[raster, 0, 0, w, h],
    ...(overlayOriginal ? [[page, 1, 2, 5, 6, 1, 2, 5, 6]] : [])],
  "background and Keep share page coordinates");
}

const sizes = [[19, 11], [19, 17], [33, 11], [33, 17], [7, 43]];
const rasterAt = ([w,h], intrinsic) => intrinsic
  ? { naturalWidth: w, naturalHeight: h, width: 3, height: 4 }
  : { width: w, height: h };
const kept = { x:1, y:2, w:5, h:6, text:"", shape:"rect", style:{ keep:true } };
let states = 0;
try {
  for (const a of sizes) for (const b of sizes) {
    for (const hasIntrinsicPage of [true, false]) for (const hasIntrinsicClean of [true, false]) {
      const page = rasterAt(a, hasIntrinsicPage);
      const clean = rasterAt(b, hasIntrinsicClean);
      for (const cleaned of [false, true]) {
        const raster = cleaned ? clean : page;
        const options = { originalImage: cleaned ? page : null, skipErase: cleaned };
        const regions = cleaned ? [kept] : [];
        verifyCanvas(renderPage(raster, regions, options), page, raster, cleaned);
        verifyCanvas(await exportPageBlob(raster, regions, options), page, raster, cleaned);
        states++;
      }
    }
  }

  const renderURL = new URL("../../src/render.js", import.meta.url);
  const src = readFileSync(renderURL, "utf8").replace(/from "(\.\/[^"]+)"/g,
    (_, path) => 'from "' + new URL(path, renderURL).href + '"');
  const page = rasterAt(sizes[0], true), clean = rasterAt(sizes[3], false);
  for (const [target, replacement, expected] of [
    ["originalImage ?? image", "image", /original page extent/],
    ["ctx.drawImage(image, 0, 0, W, H);", "ctx.drawImage(image, 0, 0);", /background and Keep/],
  ]) {
    assert.ok(src.includes(target), "negative control edits a real renderer statement");
    const mutant = await import("data:text/javascript," + encodeURIComponent(src.replace(target, replacement)));
    assert.throws(() => verifyCanvas(mutant.renderPage(clean, [kept], {
      skipErase: true, originalImage: page,
    }), page, clean, true), expected);
  }
} finally {
  if (priorDocument === undefined) delete globalThis.document;
  else globalThis.document = priorDocument;
}
console.log(`Render space verified: ${states} states × preview/PNG boundary; 2 negative controls rejected.`);
