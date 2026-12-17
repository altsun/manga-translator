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

const text = (x, y, w, h, score = 0.9) => ({ cls: "text_free", x, y, w, h, score });

test("large table strips retain a crossing glyph and discard partial reads on failure", () => {
  const W = 1024, H = 620;
  const block = text(0, 0, W, H);
  const rows = [42, 246, 310, 501, 567];
  for (const dark of [true, false]) {
    const { rgba, paint } = fixture(W, H, dark);
    for (const y of rows) paint(4, y, 984, 22);
    const crop = cropReader(rgba, W);
    const reads = [];
    const split = splitTextDetectionRows([block], W, H, (x, y, w, h) => {
      reads.push([x, y, w, h]);
      return crop(x, y, w, h);
    }, { tileLarge: true });
    assert.deepEqual(reads, [[0, 0, W, 256], [0, 256, W, 256], [0, 512, W, 108]]);
    assert.deepEqual(split, rows.map(y => text(4, y, 984, 22)));
    for (const bad of [() => null, () => { throw new Error("unreadable"); }]) {
      const result = splitTextDetectionRows([block], W, H,
        (x, y, w, h) => y === 512 ? bad() : crop(x, y, w, h), { tileLarge: true });
      assert.deepEqual(result, [block], "never publish just the rows before an unreadable strip");
    }
  }
});

test("large-crop limits bound total work even for duplicate model outputs", () => {
  const tooLarge = text(0, 0, 4096, 2049);
  const tooWide = text(0, 0, 8193, 100);
  const block = text(0, 0, 4096, 2048);
  const dets = [tooLarge, tooWide, block, { ...block }, { ...block }];
  const strip = new Uint8ClampedArray(4 * 262144).fill(255);
  const calls = [];
  const result = splitTextDetectionRows(dets, 8193, 2049, (x, y, w, h) => {
    calls.push([w, h]);
    return strip;
  }, { tileLarge: true });
  assert.equal(calls.length, 64);
  assert.ok(calls.every(([w, h]) => w === 4096 && h === 64));
  assert.deepEqual(result, dets);
});

test("overlapping column, row and title hypotheses become disjoint cells before NMS", () => {
  const W = 500, H = 180;
  const ys = [20, 50, 80, 110, 140];
  for (const dark of [true, false]) {
    const { rgba, paint } = fixture(W, H, dark);
    const dets = [text(21, 15, 460, 150), text(25, 15, 76, 150)];
    for (const y of ys) {
      paint(30, y, 65, 12);
      paint(114, y, 323, 12);
      paint(452, y, 17, 12);
      dets.push(text(29.5, y - 1.5, 442, 15, 0.7),
        text(114, y, 323, 12, 0.99), text(450, y - 5, 25, 22));
    }
    const before = structuredClone(dets);
    for (const input of [dets, [...dets].reverse()]) {
      const split = splitTextDetectionRows(input, W, H, cropReader(rgba, W));
      const actual = buildRegions(split).map(r => [r.x, r.y, r.w, r.h]);
      assert.deepEqual(actual, ys.flatMap(y => [
        [27, y - 3, 71, 18], [111, y - 3, 329, 18], [449, y - 3, 23, 18],
      ]));
    }
    assert.deepEqual(dets, before);
  }
});

test("a narrow word gap keeps a single owner without clipping a label or wrapping into neighbors", () => {
  const W = 320, H = 110;
  const ys = [15, 45, 75];
  const { rgba, paint } = fixture(W, H);
  const dets = [];
  for (const y of ys) {
    for (const [x, w] of [[10, 50], [66, 215], [291, 18]]) paint(x, y, w, 12);
    dets.push(text(10, y, 299, 12), text(10, y - 6, 50, 24), text(291, y - 6, 18, 24));
  }
  const split = splitTextDetectionRows(dets, W, H, cropReader(rgba, W));
  assert.deepEqual(split, ys.map(y => text(10, y, 299, 12)));
});

test("a row whose title and page merged still becomes three matrix cells", () => {
  const W = 320, H = 100;
  const ys = [15, 35, 55, 75];
  const { rgba, paint } = fixture(W, H);
  for (const y of ys) {
    paint(10, y, 50, 12);
    paint(80, y, 140, 12);
    paint(280, y, 20, 12);
  }
  const expected = ys.flatMap(y => [
    text(10, y, 50, 12), text(80, y, 140, 12), text(280, y, 20, 12),
  ]);
  const dets = [];
  for (const [i, y] of ys.entries()) {
    dets.push(text(10, y, 50, 12));
    dets.push(i === 2 ? text(80, y, 220, 12) : text(80, y, 140, 12));
    if (i !== 2) dets.push(text(280, y, 20, 12));
  }
  const before = structuredClone(dets);
  for (const input of [dets, [...dets].reverse()]) {
    const split = splitTextDetectionRows(input, W, H, cropReader(rgba, W));
    assert.deepEqual(dets, before, "matrix normalization must not mutate detections");
    assert.equal(split.length, 12, "every row owns chapter, title and page");
    const key = det => [det.x, det.y, det.w, det.h].join(",");
    assert.deepEqual(split.map(key).sort(), expected.map(key).sort());
    assert.deepEqual(buildRegions(split).map(region => [region.x, region.y, region.w, region.h]).sort(),
      expected.map(det => [det.x - 3, det.y - 3, det.w + 6, det.h + 6])
        .map(item => item.join(",")).sort().map(item => item.split(",").map(Number)));
  }
});

test("matrix normalization never invents a missing cell or cuts through ink", () => {
  const W = 320, H = 100;
  const ys = [15, 35, 55, 75];
  const complete = ys.flatMap(y => [
    text(10, y, 50, 12), text(80, y, 140, 12), text(280, y, 20, 12),
  ]);
  const withMissing = complete.filter((_, i) => !(i >= 3 && i < 6));
  withMissing.push(text(10, 35, 50, 12), text(80, 35, 140, 12));
  assert.deepEqual(splitTextDetectionRows(withMissing, W, H, () => null), withMissing,
    "a row with only two cells is not padded with a fabricated third");

  const { rgba, paint } = fixture(W, H);
  for (const y of ys) {
    paint(10, y, 50, 12);
    paint(80, y, 140, 12);
    if (y !== 55) paint(280, y, 20, 12);
  }
  // On the merged row the page glyphs run into the title ink, leaving only
  // a 4px zero-run. There is no safe matrix gutter, so nothing may be cut.
  paint(220, 55, 4, 12);
  paint(224, 55, 76, 12);
  const unsafe = ys.flatMap((y, i) => i === 2
    ? [text(10, y, 50, 12), text(80, y, 220, 12)]
    : [text(10, y, 50, 12), text(80, y, 140, 12), text(280, y, 20, 12)]);
  assert.deepEqual(splitTextDetectionRows(unsafe, W, H, cropReader(rgba, W)), unsafe,
    "a matrix row without a safe whitespace gutter remains one title+page box");
});

test("ambiguous pixels, isolated captions, inset notes and protected regions retain raw detections", () => {
  const W = 350, H = 140;
  const ys = [15, 55, 95];
  const rows = ys.flatMap(y => [text(10, y, 310, 12), text(10, y, 50, 12), text(300, y, 20, 12)]);
  const { rgba, paint } = fixture(W, H);
  const read = cropReader(rgba, W);
  for (const bad of [read, () => null, () => { throw new Error("blocked"); }]) {
    assert.deepEqual(splitTextDetectionRows(rows, W, H, bad), rows);
  }
  for (const y of ys) {
    paint(10, y, 50, 12);
    paint(95, y, 190, 12);
    paint(300, y, 20, 12);
  }
  for (const dets of [
    rows.slice(0, 6),
    ys.flatMap(y => [text(10, y, 310, 12), text(79, y, 40, 12)]),
    ...["bubble", "text_bubble", "manual"].map(cls => [...rows, { ...text(5, 9, 330, 120), cls }]),
  ]) assert.deepEqual(splitTextDetectionRows(dets, W, H, read), dets);

  // One taller cell now also covers another line. Its pixels must not be
  // absorbed into a newly synthesized table cell.
  const overlapping = rows.map(d => ({ ...d, y: d.y - 6, h: 24 }));
  for (const y of ys) paint(15, y - 6, 300, 2);
  assert.deepEqual(splitTextDetectionRows(overlapping, W, H, read), overlapping);
});
