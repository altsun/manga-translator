import assert from "node:assert/strict";
import test from "node:test";
import {
  downsamplePreview,
  previewRasterSize,
  progressivePreviewSizes,
} from "../src/preview-downsample.js";

function canvasDocument({ draws, contexts, throwOnDraw = null } = {}) {
  return {
    createElement(tag) {
      assert.equal(tag, "canvas");
      const canvas = { width: 0, height: 0, draws: [] };
      canvas.getContext = (kind) => {
        assert.equal(kind, "2d");
        const ctx = {
          canvas,
          imageSmoothingEnabled: false,
          imageSmoothingQuality: "low",
          drawImage(...args) {
            if (throwOnDraw) throw new Error(throwOnDraw);
            const { width, height } = this.canvas;
            const call = { args, width, height,
              smoothing: this.imageSmoothingEnabled, quality: this.imageSmoothingQuality };
            canvas.draws.push(call);
            draws?.push(call);
            if (args.length === 3 && args[0]?.pixels && args[1] === 0 && args[2] === 0) {
              canvas.pixels = new Uint8ClampedArray(args[0].pixels);
            }
          },
          getImageData(x, y, width, height) {
            assert.equal(x, 0);
            assert.equal(y, 0);
            const data = canvas.pixels ?? new Uint8ClampedArray(width * height * 4);
            return { width, height, data };
          },
          createImageData(width, height) {
            return { width, height, data: new Uint8ClampedArray(width * height * 4) };
          },
          putImageData(image) {
            canvas.pixels = new Uint8ClampedArray(image.data);
          },
        };
        contexts?.push(ctx);
        return ctx;
      };
      return canvas;
    },
  };
}

test("preview raster size follows CSS scale and DPR without upscaling", () => {
  assert.deepEqual(previewRasterSize(1000, 2000, 0.25, 1), { width: 250, height: 500 });
  assert.deepEqual(previewRasterSize(1000, 2000, 0.25, 2), { width: 500, height: 1000 });
  assert.deepEqual(previewRasterSize(1000, 2000, 0.8, 1.25), { width: 1000, height: 2000 });
  assert.deepEqual(previewRasterSize(1000, 2000, 1, 2), { width: 1000, height: 2000 });
  assert.deepEqual(previewRasterSize(1000, 2000, 4, 1), { width: 1000, height: 2000 });
  assert.deepEqual(previewRasterSize(3, 7, 0.01, 1), { width: 1, height: 1 });
  assert.deepEqual(previewRasterSize(100, 200, 0.5, Number.NaN), { width: 50, height: 100 });
  assert.deepEqual(previewRasterSize(100, 200, 0.5, 0), { width: 50, height: 100 });
  assert.throws(() => previewRasterSize(0, 10, 1), /positive safe integer/);
  assert.throws(() => previewRasterSize(10, 10, 0), /positive finite/);
});

test("progressive preview sizes are monotone, bounded by 2x per step, and end exactly at target", () => {
  assert.deepEqual(progressivePreviewSizes(10, 7, 10, 7), [[10, 7]]);
  assert.deepEqual(progressivePreviewSizes(10, 7, 2, 1), [[10, 7], [5, 4], [3, 2], [2, 1]]);
  assert.deepEqual(progressivePreviewSizes(4, 4, 1, 1), [[4, 4], [2, 2], [1, 1]]);
  assert.throws(() => progressivePreviewSizes(10, 7, 11, 7), /cannot exceed/);

  for (let width = 1; width <= 24; width++) {
    for (let height = 1; height <= 24; height++) {
      for (const targetWidth of [1, Math.max(1, Math.floor(width / 3)), width]) {
        for (const targetHeight of [1, Math.max(1, Math.floor(height / 3)), height]) {
          const sizes = progressivePreviewSizes(width, height, targetWidth, targetHeight);
          assert.deepEqual(sizes[0], [width, height]);
          assert.deepEqual(sizes.at(-1), [targetWidth, targetHeight]);
          for (let i = 1; i < sizes.length; i++) {
            const [pw, ph] = sizes[i - 1];
            const [nw, nh] = sizes[i];
            assert.ok(nw >= targetWidth && nw <= pw);
            assert.ok(nh >= targetHeight && nh <= ph);
            assert.ok(nw < pw || nh < ph, "every draw must make progress");
            assert.ok(pw / nw <= 2 && ph / nh <= 2, "each fallback step is at most 2x");
          }
        }
      }
    }
  }
});

test("downsamplePreview halves through successive high-quality bitmaps and closes each one", async () => {
  const events = [];
  const bitmaps = [];
  const source = { width: 1000, height: 2000 };
  const draws = [];
  const contexts = [];
  const result = await downsamplePreview(source, 250, 500, {
    createImageBitmapImpl: async (input, options) => {
      const label = bitmaps.length;
      events.push(`bitmap-${label}`);
      const bitmap = { width: options.resizeWidth, height: options.resizeHeight,
        close: () => events.push(`close-${label}`) };
      bitmaps.push({ input, options, bitmap });
      return bitmap;
    },
    documentImpl: canvasDocument({ draws, contexts }),
  });
  assert.equal(bitmaps.length, 2);
  assert.equal(bitmaps[0].input, source);
  assert.deepEqual(bitmaps[0].options, { resizeWidth: 500, resizeHeight: 1000, resizeQuality: "high" });
  assert.equal(bitmaps[1].input, bitmaps[0].bitmap);
  assert.deepEqual(bitmaps[1].options, { resizeWidth: 250, resizeHeight: 500, resizeQuality: "high" });
  assert.deepEqual([result.width, result.height], [250, 500]);
  assert.equal(draws.length, 1);
  assert.deepEqual(draws[0].args, [bitmaps[1].bitmap, 0, 0, 250, 500]);
  assert.equal(draws[0].smoothing, true);
  assert.equal(draws[0].quality, "high");
  assert.equal(contexts.length, 1);
  assert.equal(events.filter((event) => event.startsWith("close-")).length, 2);
});

test("downsamplePreview returns the native source untouched when no minification is needed", async () => {
  const source = { width: 1000, height: 2000 };
  let calls = 0;
  const result = await downsamplePreview(source, 1000, 2000, {
    createImageBitmapImpl: () => { calls++; throw new Error("must not run"); },
    documentImpl: { createElement: () => { calls++; throw new Error("must not run"); } },
  });
  assert.equal(result, source);
  assert.equal(calls, 0);
});

test("bitmap rejection and missing bitmap support both fall back to an exact alpha-weighted box filter", async () => {
  const source = {
    width: 4,
    height: 4,
    pixels: new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 0, 255, 255, 255, 255, 255,
      0, 255, 0, 0, 0, 255, 0, 0, 128, 64, 32, 255, 40, 80, 120, 255,
      0, 0, 0, 0, 0, 0, 0, 0, 10, 20, 30, 255, 30, 40, 50, 255,
      0, 0, 0, 0, 0, 0, 0, 0,
      100, 100, 100, 128, 100, 100, 100, 128,
    ]),
  };
  const expected = new Uint8ClampedArray([
    255, 0, 0, 64,
    106, 100, 102, 255,
    0, 0, 0, 0,
    47, 53, 60, 192,
  ]);
  for (const createImageBitmapImpl of [
    async () => { throw new Error("resize options unsupported"); },
    undefined,
  ]) {
    const draws = [];
    const contexts = [];
    const result = await downsamplePreview(source, 2, 2, {
      createImageBitmapImpl,
      documentImpl: canvasDocument({ draws, contexts }),
    });
    assert.deepEqual([result.width, result.height], [2, 2]);
    assert.deepEqual([...result.pixels], [...expected]);
    assert.equal(draws.length, 1);
    assert.deepEqual(draws[0].args, [source, 0, 0]);
    assert.equal(contexts.length, 2);
  }
});

test("downsamplePreview closes the bitmap when the target canvas draw fails", async () => {
  let closed = 0;
  const createImageBitmapImpl = async (_source, options) => ({
    width: options.resizeWidth,
    height: options.resizeHeight,
    close: () => { closed++; },
  });
  await assert.rejects(downsamplePreview({ width: 10, height: 7 }, 5, 4, {
    createImageBitmapImpl,
    documentImpl: canvasDocument({ throwOnDraw: "synthetic draw failure" }),
  }), /synthetic draw failure/);
  assert.equal(closed, progressivePreviewSizes(10, 7, 5, 4).length - 1);
});

test("a later bitmap rejection closes earlier owned bitmaps before using the area fallback", async () => {
  const pixels = new Uint8ClampedArray(4 * 4 * 4);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    pixels.set([100, 150, 200, 255], offset);
  }
  let calls = 0, closed = 0;
  const result = await downsamplePreview({ width: 4, height: 4, pixels }, 1, 1, {
    createImageBitmapImpl: async () => {
      calls++;
      if (calls === 1) return { width: 2, height: 2, close: () => { closed++; } };
      throw new Error("second resize rejected");
    },
    documentImpl: canvasDocument(),
  });
  assert.equal(calls, 2);
  assert.equal(closed, 1);
  assert.deepEqual([...result.pixels], [100, 150, 200, 255]);
});

test("downsamplePreview rejects an attempted upscale before allocating anything", async () => {
  let calls = 0;
  await assert.rejects(downsamplePreview({ width: 10, height: 7 }, 11, 7, {
    createImageBitmapImpl: () => { calls++; },
    documentImpl: { createElement: () => { calls++; } },
  }), /cannot exceed/);
  assert.equal(calls, 0);
});
