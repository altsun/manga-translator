import assert from "node:assert/strict";
import test from "node:test";
import { flatBackgroundColor, flatPaperColor } from "../src/flat-paper.js";
import { inkMaskRuns } from "../src/ink-mask.js";
import { inpaintImage } from "../src/inpaint.js";

test("flat paper uses the majority observed shade, not a fixed white", () => {
  const data = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([252, 250, 249, 255], i);
  data.set([0, 0, 0, 255], (8 * 16 + 8) * 4);
  assert.deepEqual(flatPaperColor(data, 16, 16, [[8, 8, 1]]), [252, 250, 249]);
});

test("an eligible detected region uses the sparse runs without loading the LaMa model", async () => {
  const data = new Uint8ClampedArray(16 * 16 * 4).fill(255);
  for (let x = 6; x < 10; x++) data.fill(0, (8 * 16 + x) * 4, (8 * 16 + x) * 4 + 3);
  const draws = [];
  const rects = [];
  const ctx = {
    drawImage: (...args) => draws.push(args),
    getImageData: () => ({ data }),
    save() {}, beginPath() {}, restore() {}, fill() {},
    rect: (...args) => rects.push(args),
  };
  const prior = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  try {
    const image = { width: 16, height: 16 };
    const result = await inpaintImage(image, [{
      x: 0, y: 0, w: 16, h: 16, cls: "text_bubble", shape: "rect", style: { eraseMode: "text" },
    }]);
    assert.equal(result.flat, 1);
    assert.equal(result.processed, 1);
    assert.equal(result.skipped, 0);
    assert.deepEqual(draws, [[image, 0, 0]]);
    assert.equal(ctx.fillStyle, "rgb(255, 255, 255)");
    assert.deepEqual(rects, inkMaskRuns(data, 16, 16, { inpaintFringe: true }).map(([x, y, n]) => [x, y, n, 1]));
  } finally {
    globalThis.document = prior;
  }
});

test("paper scoring rejects texture and does not infer a color from the masked pixels", () => {
  const data = new Uint8ClampedArray(16 * 16 * 4).fill(255);
  const runs = [[8, 8, 1]];
  for (let x = 4; x <= 10; x++) data.fill(150, (7 * 16 + x) * 4, (7 * 16 + x) * 4 + 3);
  assert.equal(flatPaperColor(data, 16, 16, runs), null);
  assert.equal(flatPaperColor(data, 16, 16, []), null);
});

test("a panel line at the crop edge does not block solid white far from it", () => {
  const w = 24, h = 20;
  const image = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (const x of [0, 1]) image.fill(15, (y * w + x) * 4, (y * w + x) * 4 + 3);
  assert.deepEqual(flatPaperColor(image, w, h, [[8, 8, 2]]), [255, 255, 255]);
  assert.equal(flatPaperColor(image, w, h, [[4, 8, 2]]), null);
});

test("fallback background sampling tolerates lettering but rejects dark or busy boxes", () => {
  const w = 20, h = 20;
  const white = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 6; y < 14; y++) for (let x = 6; x < 14; x++) {
    white.fill(y % 2 ? 20 : 80, (y * w + x) * 4, (y * w + x) * 4 + 3);
  }
  assert.deepEqual(flatBackgroundColor(white, w, h), [255, 255, 255]);
  const dark = new Uint8ClampedArray(w * h * 4).fill(50);
  assert.equal(flatBackgroundColor(dark, w, h), null);
  const busy = new Uint8ClampedArray(white);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if ((x + y) % 3 === 0) busy.fill(150, (y * w + x) * 4, (y * w + x) * 4 + 3);
  }
  assert.equal(flatBackgroundColor(busy, w, h), null);
});
