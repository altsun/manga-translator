import assert from "node:assert/strict";
import test from "node:test";
import { inkMaskRuns, projectInkRuns } from "../src/ink-mask.js";
import { pathShape } from "../src/regions.js";
import { inpaintImage } from "../src/inpaint.js";

function fixture(w, h, bg = 255) {
  const data = new Uint8ClampedArray(w * h * 4);
  const pixel = (x, y, level, a = 255) => data.set([level, level, level, a], (y * w + x) * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pixel(x, y, bg);
  return { data, pixel };
}
const selected = (runs, x, y) => runs?.some(([l, row, w]) => y === row && l <= x && x < l + w);

test("sparse glyph and antialias halo leave most of an oversized box untouched", () => {
  const { data, pixel } = fixture(20, 12);
  pixel(9, 5, 0); pixel(10, 5, 0);
  const runs = inkMaskRuns(data, 20, 12);
  assert.ok(selected(runs, 9, 5));
  assert.ok(selected(runs, 8, 5));
  assert.equal(selected(runs, 17, 7), false);
  assert.equal(runs.reduce((n, r) => n + r[2], 0), 8);
});

test("art connected to an edge, including diagonals, does not join the glyph mask", () => {
  const { data, pixel } = fixture(20, 12);
  for (let n = 0; n < 6; n++) pixel(n, n, 0);
  pixel(12, 6, 0);
  const runs = inkMaskRuns(data, 20, 12);
  assert.ok(selected(runs, 12, 6));
  for (let n = 0; n < 6; n++) assert.equal(selected(runs, n, n), false);
});

test("dark, empty and invalid inputs never request a rectangle fallback", () => {
  assert.equal(inkMaskRuns(fixture(20, 12, 40).data, 20, 12), null);
  assert.equal(inkMaskRuns(fixture(20, 12).data, 20, 12), null);
  assert.equal(inkMaskRuns(new Uint8Array(4), 900, 900), null);
  assert.equal(inkMaskRuns(new Uint8Array(4), 6.5, 9), null);
});

test("mask paths preserve pixel runs rather than joining across artwork", () => {
  const rects = [];
  pathShape({ beginPath() {}, rect: (...p) => rects.push(p) },
    { kind: "runs", x: 100, y: 200, runs: [[1, 3, 2], [8, 3, 1]] });
  assert.deepEqual(rects, [[101, 203, 2, 1], [108, 203, 1, 1]]);
});

test("disabled regions avoid reading pixels or loading the model", async () => {
  const image = { width: 20, height: 20 };
  let reads = 0;
  const orig = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({
    drawImage() {}, getImageData(x, y, w, h) { reads++; return { data: fixture(w, h, 40).data }; },
  }) }) };
  try {
    const rect = { x: 0, y: 0, w: 12, h: 12, shape: "rect", cls: "text_bubble" };
    const result = await inpaintImage(image, [
      { ...rect, style: { eraseMode: "none" } },
      { ...rect, style: { eraseMode: "text", keep: true } },
    ]);
    assert.equal(reads, 0);
    assert.equal(result.processed, 0);
    assert.equal(result.skipped, 0);
  } finally { globalThis.document = orig; }
});

test("an ambiguous detected crop erases the bounded text box instead of skipping it", async () => {
  const W = 30, H = 30;
  const page = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = 0; y < 23; y++) page.fill(0, (y * W + 22) * 4, (y * W + 22) * 4 + 3);
  const rects = [];
  let fillStyle = "";
  function context() {
    return {
      drawImage() {}, save() {}, restore() {}, beginPath() {},
      get fillStyle() { return fillStyle; },
      set fillStyle(value) { fillStyle = value; },
      getImageData(x, y, w, h) {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let yy = 0; yy < h; yy++) {
          const start = ((y + yy) * W + x) * 4;
          data.set(page.subarray(start, start + w * 4), yy * w * 4);
        }
        return { data };
      },
      rect(...args) { rects.push(args); },
      fill() {},
    };
  }
  const orig = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: context }) };
  try {
    const result = await inpaintImage({ width: W, height: H }, [{
      x: 5, y: 5, w: 12, h: 12, cls: "text_free", shape: "rect",
      style: { eraseMode: "text" },
    }]);
    assert.equal(result.processed, 1);
    assert.equal(result.skipped, 0);
    assert.equal(result.fallback, 1);
    assert.equal(result.flat, 1);
    assert.equal(fillStyle, "rgb(255, 255, 255)");
    assert.deepEqual(rects, [[2, 2, 18, 18]]);
  } finally { globalThis.document = orig; }
});

for (const transpose of [false, true]) {
  test(`tight ${transpose ? "horizontal line" : "vertical column"} retains large outlined glyphs`, () => {
    const { data, pixel } = fixture(transpose ? 90 : 30, transpose ? 30 : 90);
    const put = (x, y) => transpose ? pixel(y, x, 0) : pixel(x, y, 0);
    for (const top of [3, 33, 63]) {
      for (let i = 0; i < 24; i++) {
        put(3 + i, top); put(3 + i, top + 23);
        put(3, top + i); put(26, top + i);
      }
    }
    const runs = inkMaskRuns(data, transpose ? 90 : 30, transpose ? 30 : 90);
    assert.ok(runs);
    for (const top of [3, 33, 63]) {
      assert.ok(transpose ? selected(runs, top + 8, 3) : selected(runs, 3, top + 8));
    }
  });
}

test("a long interior rule and a nearly full crop outline are still rejected", () => {
  const line = fixture(30, 90);
  for (let x = 3; x <= 26; x++) line.pixel(x, 45, 0);
  assert.equal(inkMaskRuns(line.data, 30, 90), null);
  const outline = fixture(30, 30);
  for (let i = 3; i <= 26; i++) {
    outline.pixel(i, 3, 0); outline.pixel(i, 26, 0);
    outline.pixel(3, i, 0); outline.pixel(26, i, 0);
  }
  assert.equal(inkMaskRuns(outline.data, 30, 30), null);
});

test("one-pixel ink survives a 2096-to-512 crop resize without filling the box", () => {
  const mask = projectInkRuns([[0, 0, 1]], 2096, 48, 48, 512);
  const selectedCells = Array.from(mask.keys()).filter(i => mask[i]);
  assert.deepEqual(selectedCells, [11 * 512 + 11]);
});

test("the projection clips out-of-window runs and handles partial edge overlap", () => {
  assert.equal(projectInkRuns([], 8, 0, 0, 4), null);
  assert.equal(projectInkRuns([[0, 0, 1]], 8, -1, 0, 4), null);
  const mask = projectInkRuns([[0, 0, 2]], 8, -1, 7, 4);
  assert.deepEqual(Array.from(mask.keys()).filter(i => mask[i]), [12]);
});

test("an empty geometric mask counts as skipped without initializing LaMa", async () => {
  const orig = globalThis.document;
  const blank = new Uint8ClampedArray(512 * 512 * 4);
  globalThis.document = { createElement: () => ({ getContext: () => ({
    drawImage() {}, fillRect() {}, save() {}, translate() {}, beginPath() {},
    rect() {}, fill() {}, restore() {}, getImageData: () => ({ data: blank }),
  }) }) };
  try {
    const result = await inpaintImage({ width: 20, height: 20 }, [
      { x: 4, y: 4, w: 12, h: 12, shape: "rect", cls: "manual" },
    ]);
    assert.equal(result.processed, 0);
    assert.equal(result.skipped, 1);
  } finally { globalThis.document = orig; }
});

test("LaMa includes the connected gray fringe but not paper or nearby artwork", () => {
  const { data, pixel } = fixture(20, 16);
  pixel(8, 7, 40);
  pixel(9, 7, 190);
  pixel(10, 7, 218);
  pixel(11, 7, 218); // More than two steps from selected ink.
  pixel(8, 8, 190);
  pixel(8, 9, 218); // Next to a rejected border-connected line.
  for (let y = 10; y < 16; y++) pixel(9, y, 5);
  pixel(5, 7, 218); // Separate background detail.
  const preview = inkMaskRuns(data, 20, 16);
  const lama = inkMaskRuns(data, 20, 16, { inpaintFringe: true });
  assert.equal(selected(preview, 10, 7), false);
  assert.equal(selected(lama, 10, 7), true);
  for (const [x, y] of [[11, 7], [8, 9], [9, 10], [5, 7], [10, 8]]) {
    assert.equal(selected(lama, x, y), false);
  }
  // The fringe cannot bootstrap a mask with no admitted dark foreground.
  pixel(8, 7, 190);
  assert.equal(inkMaskRuns(data, 20, 16, { inpaintFringe: true }), null);
});

test("LaMa fringe reaches the paper boundary and masks every antialias shade below 245", () => {
  for (const tone of [226, 236, 244]) {
    const { data, pixel } = fixture(24, 16);
    pixel(8, 8, 40);
    pixel(9, 8, 210);
    pixel(10, 8, tone);
    pixel(11, 8, 245);
    const preview = inkMaskRuns(data, 24, 16);
    const lama = inkMaskRuns(data, 24, 16, { inpaintFringe: true });
    assert.equal(selected(preview, 9, 8), true, "ordinary halo already covers the first neighbor");
    assert.equal(selected(preview, 10, 8), false, "the preview keeps its previous one-pixel halo");
    assert.equal(selected(lama, 10, 8), true, `LaMa must mask the connected antialias shade ${tone}`);
    assert.equal(selected(lama, 11, 8), false, "paper at 245 must not grow the fringe");
  }
});

test("LaMa retains the narrow mask if a light gray field would exceed the area budget", () => {
  const { data, pixel } = fixture(20, 20, 215);
  for (const y of [3, 6, 9, 12, 15]) for (const x of [3, 6, 9, 12, 15]) pixel(x, y, 40);
  const core = inkMaskRuns(data, 20, 20);
  assert.equal(core.reduce((sum, run) => sum + run[2], 0), 125);
  assert.deepEqual(inkMaskRuns(data, 20, 20, { inpaintFringe: true }), core);
});

function lightOutlinedFixture(width = 84, height = 38, outlineWidth = 2) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const fill = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tone = 48 + ((x * 5 + y * 9) % 25);
      rgba.set([tone, tone, tone, 255], (y * width + x) * 4);
    }
  }
  for (const left of [18, 37, 56]) {
    for (let y = 9; y < 29; y++) {
      for (let x = left; x < left + 4; x++) fill[y * width + x] = 1;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!fill[y * width + x]) continue;
      rgba.set([255, 255, 255, 255], (y * width + x) * 4);
      for (let dy = -outlineWidth; dy <= outlineWidth; dy++) {
        for (let dx = -outlineWidth; dx <= outlineWidth; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || xx >= width || yy < 0 || yy >= height || fill[yy * width + xx]) continue;
          rgba.set([0, 0, 0, 255], (yy * width + xx) * 4);
        }
      }
    }
  }
  return { rgba, fill };
}

test("adaptive polarity masks outlined white lettering on dark textured artwork sparsely", () => {
  const width = 84;
  const height = 38;
  const { rgba, fill } = lightOutlinedFixture(width, height, 2);
  assert.equal(inkMaskRuns(rgba, width, height, { inpaintFringe: true }), null,
    "the dark-on-light mask alone must miss this crop");
  const runs = inkMaskRuns(rgba, width, height, {
    adaptivePolarity: true,
    inpaintFringe: true,
    focus: { x: 12, y: 4, w: 58, h: 30 },
  });
  assert.ok(runs);
  let pixels = 0;
  let fillHits = 0;
  for (let y = 9; y < 29; y++) for (let x = 18; x < 25; x++) {
    if (fill[y * width + x] && selected(runs, x, y)) fillHits++;
  }
  for (const [, , length] of runs) pixels += length;
  assert.ok(fillHits > 70, "the white glyph interiors must be selected");
  assert.equal(selected(runs, 10, 10), false, "unrelated textured background stays untouched");
  assert.equal(selected(runs, 82, 36), false, "the crop border stays untouched");
  assert.ok(pixels * 100 < width * height * 35, "the mask must stay sparse instead of covering the box");
});

test("adaptive polarity covers a thick dark outline without selecting border artwork", () => {
  const width = 84;
  const height = 38;
  const { rgba } = lightOutlinedFixture(width, height, 3);
  for (let y = 0; y < height; y++) rgba.set([240, 240, 240, 255], (y * width + 1) * 4);
  const runs = inkMaskRuns(rgba, width, height, {
    adaptivePolarity: true,
    inpaintFringe: true,
    focus: { x: 12, y: 4, w: 58, h: 30 },
  });
  assert.ok(runs);
  assert.equal(selected(runs, 15, 15), true, "three-pixel outline reaches the LaMa mask");
  assert.equal(selected(runs, 1, 12), false, "bright artwork touching the crop border is rejected");
});

test("adaptive polarity preserves the ordinary dark-on-light mask priority", () => {
  const { data, pixel } = fixture(24, 16);
  pixel(9, 5, 0);
  pixel(10, 5, 0);
  const ordinary = inkMaskRuns(data, 24, 16, { inpaintFringe: true });
  const adaptive = inkMaskRuns(data, 24, 16, { inpaintFringe: true, adaptivePolarity: true });
  assert.ok(ordinary);
  assert.deepEqual(adaptive, ordinary);
});

function screentoneOutlineFixture(width = 120, height = 60) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const tone = x % 6 < 2 ? 250 : 25;
    rgba.set([tone, tone, tone, 255], (y * width + x) * 4);
  }
  const glyphs = [[30, 14, 12, 32], [66, 18, 16, 26]];
  for (const [gx, gy, gw, gh] of glyphs) {
    for (let y = gy - 4; y < gy + gh + 4; y++) for (let x = gx - 4; x < gx + gw + 4; x++) {
      if (x >= 0 && y >= 0 && x < width && y < height) {
        rgba.set([255, 255, 255, 255], (y * width + x) * 4);
      }
    }
    for (let y = gy; y < gy + gh; y++) for (let x = gx; x < gx + gw; x++) {
      rgba.set([0, 0, 0, 255], (y * width + x) * 4);
    }
  }
  return { rgba, glyphs, width, height };
}

test("adaptive cleanup covers dark outlined SFX over screentone with its white halo", () => {
  const { rgba, glyphs, width, height } = screentoneOutlineFixture();
  const focus = { x: 20, y: 5, w: 76, h: 50 };
  assert.equal(inkMaskRuns(rgba, width, height, { inpaintFringe: true, focus }), null,
    "the legacy paper-brightness gate alone must still miss this busy crop");
  const runs = inkMaskRuns(rgba, width, height, {
    inpaintFringe: true,
    focus,
    adaptivePolarity: true,
  });
  assert.ok(runs);
  let pixels = 0;
  for (const [, , length] of runs) pixels += length;
  for (const [gx, gy, gw, gh] of glyphs) {
    for (let y = gy; y < gy + gh; y++) for (let x = gx; x < gx + gw; x++) {
      assert.ok(selected(runs, x, y), "the dark glyph core must be erased");
    }
    // Every white halo pixel up to the four-pixel outline reach is masked.
    for (let y = gy - 4; y < gy + gh + 4; y++) for (let x = gx - 4; x < gx + gw + 4; x++) {
      if (y >= gy && y < gy + gh && x >= gx && x < gx + gw) continue;
      assert.ok(selected(runs, x, y), "the white outline must be erased with the glyph");
    }
  }
  assert.equal(selected(runs, 5, 30), false, "distant screentone artwork must stay untouched");
  assert.equal(selected(runs, 35, 5), false, "the crop border stays untouched");
  assert.ok(pixels * 100 < width * height * 60, "the outline mask stays bounded below the full box");
});

test("adaptive cleanup keeps a tight mask for plain dark text on a mid-tone background", () => {
  const width = 60;
  const height = 30;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([190, 180, 150, 255], i * 4);
  for (let y = 10; y < 20; y++) for (let x = 20; x < 40; x++) {
    rgba.set([0, 0, 0, 255], (y * width + x) * 4);
  }
  const runs = inkMaskRuns(rgba, width, height, {
    inpaintFringe: true,
    focus: { x: 15, y: 5, w: 30, h: 20 },
    adaptivePolarity: true,
  });
  assert.ok(runs, "the relaxed component gate admits the lettering");
  assert.equal(selected(runs, 30, 15), true);
  assert.equal(selected(runs, 19, 15), true, "the ordinary one-pixel halo stays in the mask");
  assert.equal(selected(runs, 18, 15), false, "there is no white outline to dilate over");
  assert.equal(selected(runs, 30, 30), false, "unrelated background stays untouched");
});

test("adaptive cleanup prefers the broader light-lettering route when both polarities match", () => {
  const width = 64;
  const height = 30;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([185, 185, 185, 255], i * 4);
  const gx = 24, gy = 8, gw = 6, gh = 14, outline = 2;
  for (let y = gy - outline; y < gy + gh + outline; y++) {
    for (let x = gx - outline; x < gx + gw + outline; x++) {
      rgba.set([0, 0, 0, 255], (y * width + x) * 4);
    }
  }
  for (let y = gy; y < gy + gh; y++) for (let x = gx; x < gx + gw; x++) {
    rgba.set([255, 255, 255, 255], (y * width + x) * 4);
  }
  const runs = inkMaskRuns(rgba, width, height, {
    inpaintFringe: true,
    focus: { x: 16, y: 4, w: 40, h: 24 },
    adaptivePolarity: true,
  });
  assert.ok(runs);
  assert.equal(selected(runs, gx + 2, gy + 4), true, "white glyph interior is erased");
  assert.equal(selected(runs, gx - 1, gy + 4), true, "the light route's dilation covers the dark outline");
  let pixels = 0;
  for (const [, , length] of runs) pixels += length;
  assert.equal(pixels, 308, "the broader light-lettering mask wins over the thin dark outline");
});
