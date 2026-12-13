import assert from "node:assert/strict";
import test from "node:test";
import { flatPaperColor } from "../src/flat-paper.js";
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
