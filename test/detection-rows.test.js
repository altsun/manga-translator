import assert from "node:assert/strict";
import test from "node:test";
import {
  inkRowBands,
  splitImageTextDetectionRows,
  splitTextDetectionRows,
} from "../src/detection-rows.js";
import { buildRegions } from "../src/regions.js";

function fixture(width, height, dark = true) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const value = dark ? 255 : 20;
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = rgba[i + 1] = rgba[i + 2] = value;
    rgba[i + 3] = 255;
  }
  const paint = (x, y, w, h) => {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        const at = (yy * width + xx) * 4;
        const ink = dark ? 0 : 255;
        rgba[at] = rgba[at + 1] = rgba[at + 2] = ink;
      }
    }
  };
  return { rgba, paint };
}

function cropReader(rgba, pageWidth) {
  return (x, y, w, h) => {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
      const start = ((y + row) * pageWidth + x) * 4;
      out.set(rgba.subarray(start, start + w * 4), row * w * 4);
    }
    return out;
  };
}

test("column-sized text_free detections split into aligned table rows", () => {
  const W = 140;
  const H = 96;
  const { rgba, paint } = fixture(W, H);
  const rows = [[4, 10], [31, 10], [60, 10], [79, 8]];
  for (const [y, h] of rows) {
    paint(7, y, 21, h);
    paint(39, y, 73, h);
    paint(123, y, 11, h);
  }
  const dets = [
    { cls: "text_free", x: 4, y: 2, w: 28, h: 90, score: 0.9 },
    { cls: "text_free", x: 36, y: 2, w: 80, h: 90, score: 0.9 },
    { cls: "text_free", x: 119, y: 2, w: 18, h: 90, score: 0.9 },
  ];
  const before = structuredClone(dets);
  const split = splitTextDetectionRows(dets, W, H, cropReader(rgba, W));
  assert.deepEqual(dets, before);
  assert.equal(split.length, 12);
  assert.deepEqual(split.slice(0, 4).map((det) => [det.x, det.y, det.w, det.h]), [
    [7, 4, 21, 10], [7, 31, 21, 10], [7, 60, 21, 10], [7, 79, 21, 8],
  ]);
  const regions = buildRegions(split);
  assert.equal(regions.length, 12);
  assert.deepEqual([...new Set(regions.map((region) => region.y))], [1, 28, 57, 76]);
});

test("bubble text, prose and sparse Chinese columns are not split into lines", () => {
  const W = 100;
  const H = 90;
  const { rgba, paint } = fixture(W, H);
  for (const y of [6, 19, 32, 45]) paint(15, y, 60, 9);
  const read = cropReader(rgba, W);
  const prose = { cls: "text_free", x: 10, y: 2, w: 72, h: 60, score: 0.8 };
  assert.deepEqual(splitTextDetectionRows([prose], W, H, read), [prose]);
  assert.deepEqual(splitTextDetectionRows([{ ...prose, cls: "text_bubble" }], W, H, read), [
    { ...prose, cls: "text_bubble" },
  ]);
});

test("invalid, oversized and unreadable crops stay unchanged without extra reads", () => {
  let reads = 0;
  const oversized = { cls: "text_free", x: 0, y: 0, w: 600, h: 600 };
  const malformed = { cls: "text_free", x: 2, y: 2, w: 50, h: 70 };
  assert.deepEqual(splitTextDetectionRows([oversized], 600, 600, () => {
    reads++;
    return new Uint8ClampedArray(0);
  }), [oversized]);
  assert.deepEqual(splitTextDetectionRows([malformed], 100, 100, () => {
    reads++;
    throw new Error("unreadable");
  }), [malformed]);
  assert.equal(reads, 1);
});

test("ink projection detects light lettering on a dark background", () => {
  const W = 20;
  const H = 68;
  const { rgba, paint } = fixture(W, H, false);
  for (const y of [5, 25, 45]) paint(5, y, 10, 8);
  const bands = inkRowBands(rgba, W, H);
  assert.deepEqual(bands.map((band) => [band.y, band.h]), [[5, 8], [25, 8], [45, 8]]);
});

test("browser adapter lazily reads cropped pixels through a canvas", () => {
  const W = 60;
  const H = 68;
  const { rgba, paint } = fixture(W, H);
  for (const y of [5, 24, 43, 57]) paint(8, y, 28, 6);
  const originalDocument = globalThis.document;
  let canvasCreated = 0;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "canvas");
      canvasCreated++;
      let pixels = new Uint8ClampedArray(0);
      const ctx = {
        drawImage(_image, sx, sy, sw, sh) {
          pixels = new Uint8ClampedArray(sw * sh * 4);
          for (let row = 0; row < sh; row++) {
            const start = ((sy + row) * W + sx) * 4;
            pixels.set(rgba.subarray(start, start + sw * 4), row * sw * 4);
          }
        },
        getImageData(_x, _y, sw, sh) {
          assert.equal(pixels.length, sw * sh * 4);
          return { data: pixels };
        },
      };
      return { width: 0, height: 0, getContext: () => ctx };
    },
  };
  try {
    const split = splitImageTextDetectionRows(
      { width: W, height: H },
      [{ cls: "text_free", x: 4, y: 2, w: 40, h: 62, score: 0.8 }],
    );
    assert.equal(split.length, 4);
    assert.equal(canvasCreated, 1);
  } finally {
    globalThis.document = originalDocument;
  }
});
