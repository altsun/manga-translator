import assert from "node:assert/strict";
import test from "node:test";
import { applyReconstructedTexture, balloonInk, balloonLayoutBox, orderCleanupTargets, screentoneCleanup } from "../src/reconstruct-cleanup.js";

function raster(w, h, value) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y * w + x) * 4;
    out.set([value(x, y), value(x, y), value(x, y), 255], p);
  }
  return out;
}
const pixel = (a, w, x, y) => a[(y * w + x) * 4];

test("only enclosed dark marks are erased on neutral balloon paper", () => {
  const w = 56, h = 42;
  const glyph = (x, y) => x >= 15 && x <= 19 && y >= 12 && y <= 24;
  const border = (x, y) => x < 3 || y === 35 && x < 26;
  const original = raster(w, h, (x, y) => glyph(x, y) || border(x, y) ? 15 : 255);
  const runs = balloonInk(original, w, h, { x: 8, y: 6, w: 32, h: 32 });
  const mask = new Set(runs.flatMap(([x, y, n]) => Array.from({ length: n }, (_, k) => y * w + x + k)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    assert.equal(mask.has(y * w + x), glyph(x, y));
  }
  const color = original.slice();
  color.set([255, 192, 192, 255], (16 * w + 16) * 4);
  assert.equal(balloonInk(color, w, h, { x: 8, y: 6, w: 32, h: 32 }), null);
});

test("rebuilds a vertically graded stripe without touching outside the text box", () => {
  const w = 84, h = 84, box = { x: 6, y: 20, w: 72, h: 44 };
  const underlying = (x, y) => [29, 94, 117, 44][x % 4] + y;
  const defect = (x, y) => x >= 16 && x < 66 && y > 28 && y < 53 &&
    ((x % 13) < 4 || (y % 9) < 2);
  const original = raster(w, h, (x, y) => defect(x, y) ? 255 : underlying(x, y));
  const patch = screentoneCleanup(original, w, h, box);
  assert.ok(patch);
  let repaired = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (defect(x, y)) {
      assert.equal(pixel(patch, w, x, y), underlying(x, y));
      repaired++;
    } else assert.equal(pixel(patch, w, x, y), pixel(original, w, x, y));
  }
  assert.ok(repaired > 100);
  const horizontal = raster(w, h, (x, y) => y % 2 ? 70 : 165);
  const mismatched = raster(w, h, (x, y) => y < 64 ? underlying(x, y) : underlying(x + 2, y));
  const opaqueShape = raster(w, h, (x, y) => x >= 6 && x < 78 && y >= 20 && y < 64 ? 230 : underlying(x, y));
  for (const negative of [horizontal, mismatched, opaqueShape]) {
    assert.equal(screentoneCleanup(negative, w, h, box), null);
  }
  assert.equal(screentoneCleanup(original, w, h, { ...box, y: 1 }), null);
});

test("bounded layout contract: only automatic, centered balloon text gets a gutter", () => {
  const variants = [
    [true,{}], [false,{ cls:"text_free" }], [false,{ shape:"quad" }],
    [false,{rot:12}], [false,{translationPosition:{x:60,y:60}}],
    [false,{style:{autoFit:false}}], [false,{style:{autoFit:true,align:"left"}}],
    [false,{style:{autoFit:true,manualStyleKeys:["size"]}}],
    [false,{style:{autoFit:true,outline:true}}],
  ];
  let count = 0, admissions = 0;
  for (const [eligible, variation] of variants) {
    for (const [w, h, bw, shouldTighten] of [
      [98, 60, 100, true], [72, 60, 100, false], [18, 75, 20, false],
      [90, 20, 100, false], [120, 98, 110, true],
    ]) {
      const r = {cls:"text_bubble",shape:"rect",style:{autoFit:true,align:"center"},bubble:{w:bw},...variation};
      const actual = balloonLayoutBox(r,w,h);
      if (eligible && shouldTighten) {
        assert.ok(actual.w >= 16 && actual.w < w && actual.h < h);
        admissions++;
      } else assert.deepEqual(actual,{w,h});
      count++;
    }
  }
  assert.equal(count,45);
  assert.equal(admissions,2);
});


test("keeps attached 243/244 fringe without reconnecting to the contour", () => {
  const w = 56, h = 42;
  const p = raster(w,h,(x,y) => {
    if (x <= 2 || (x === 4 && y > 9 && y < 25)) return 18;
    if (x === 3 && y > 9 && y < 25) return 244;
    if (x >= 15 && x <= 19 && y >= 12 && y <= 24) return 15;
    if (y === 16 && x === 20) return 243;
    if (y === 17 && x === 20) return 244;
    if (y === 18 && x === 20) return 245;
    return 255;
  });
  const runs = balloonInk(p,w,h,{x:3,y:6,w:35,h:32});
  const mask = new Set(runs.flatMap(([x,y,n]) => Array.from({length:n},(_,i)=>y*w+x+i)));
  assert.ok(mask.has(16*w+20));
  assert.ok(mask.has(17*w+20));
  assert.equal(mask.has(18*w+20),false);
  assert.equal(mask.has(16*w+3),false);
});

test("fully replaces a bright glyph at the left detector boundary", () => {
  const w = 84, h = 84, focus = {x:6,y:20,w:72,h:44};
  const truth = (x,y) => [29,94,117,44][x%4]+y;
  const image = raster(w,h,(x,y) => x >= 6 && x <= 9 && y >= 30 && y <= 39 ? 255 : truth(x,y));
  const patch = screentoneCleanup(image,w,h,focus);
  assert.ok(patch);
  for (let x=6;x<=9;x++) assert.equal(pixel(patch,w,x,34),truth(x,34));
  assert.equal(pixel(patch,w,5,34),truth(5,34));
});

test("first actual repair wins across bounded two-tile histories", () => {
  const vals = [32,96,128,255];
  const rgba=v=>new Uint8ClampedArray([v,v,v,255]);
  let states=0;
  for (const initial of vals) for (const first of vals) for (const second of vals) {
    const original=rgba(initial), current=rgba(initial);
    const ownership=new Uint8Array(1), tile={x:0,y:0,w:1};
    applyReconstructedTexture(current,original,rgba(first),ownership,tile,1);
    applyReconstructedTexture(current,original,rgba(second),ownership,tile,1);
    const expected=[first,second].filter(x=>x!==initial)[0] ?? initial;
    assert.deepEqual(current,rgba(expected));
    states++;
  }
  assert.equal(states,64);
});


test("inset retries the full measured balloon box rather than clipping fitting text", async () => {
  const { computeLayout } = await import("../src/render.js");
  const { defaultStyle, fitText } = await import("../src/regions.js");
  const metrics = () => ({
    font: "",
    measureText(text) { return { width: [...text].length * Number(this.font.match(/(\d+)px/)[1]) / 2 }; },
  });
  const prior = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: () => ({ getContext: metrics }) },
  });
  try {
    const r = { cls:"text_bubble", shape:"rect", w:28, h:24, bubble:{w:30},
      text:"ab ab ab ab", style:defaultStyle(8) };
    const inset = balloonLayoutBox(r,28,24);
    assert.equal(fitText(metrics(),r.text,inset.w,inset.h,r.style).overflow,true);
    const expected = fitText(metrics(),r.text,28,24,r.style);
    assert.equal(expected.overflow,undefined);
    assert.deepEqual(computeLayout(r),expected);
  } finally {
    if (prior) Object.defineProperty(globalThis,"document",prior);
    else delete globalThis.document;
  }
});


test("a full stripe repair wins over a partial model pixel in both target orders", () => {
  const rgba = v => new Uint8ClampedArray([v,v,v,255]);
  const original = rgba(255), full = {texture:rgba(32)}, partial = {modeled:rgba(199)};
  for (const targets of [[full,partial],[partial,full]]) {
    const current = rgba(255), ownership = new Uint8Array(1);
    for (const action of orderCleanupTargets(targets)) {
      if (action.modeled) current.set(action.modeled);
      else applyReconstructedTexture(current,original,action.texture,ownership,{x:0,y:0,w:1},1);
    }
    assert.deepEqual(current,rgba(32));
  }
  const flat={paper:[255,255,255]};
  assert.deepEqual(orderCleanupTargets([flat,full,partial]),[partial,full,flat]);
});


test("rim topology can use gray links while the glyph fringe admits diagonal samples", () => {
  const w = 56, h = 42, focus = {x:6,y:6,w:44,h:30};
  const picked = (runs,x,y) => (runs || []).some(([l,row,len]) => row===y && x>=l && x<l+len);
  let states = 0;
  for (const intensity of [211, 220, 230, 231, 242, 243, 244, 245, 255]) {
    // The three-sample straight seam across focus now corroborates even a
    // uniform faint link. An isolated 231–244 halo still is not a rim link.
    const blocked = intensity < 245;
    const bridge = raster(w,h,(x,y) => x<=3 || x>=7 && x<=11 && y>=12 && y<=24 ?
      15 : x>=4 && x<=6 && y===18 ? intensity : 255);
    assert.equal(picked(balloonInk(bridge,w,h,focus),8,16),!blocked);
    const diagonalBridge = raster(w,h,(x,y) => x<=3 || x>=7 && x<=11 && y>=12 && y<=24 ?
      15 : x>=4 && x<=6 && y===x+11 ? intensity : 255);
    assert.equal(picked(balloonInk(diagonalBridge,w,h,focus),8,16),!blocked);
    const diagonal = raster(w,h,(x,y) => x<=3 || x>=15 && x<=19 && y>=12 && y<=24 ?
      15 : x===20 && y===25 ? intensity : 255);
    const runs=balloonInk(diagonal,w,h,focus);
    assert.ok(picked(runs,17,18));
    assert.equal(picked(runs,20,25),intensity<245);
    states+=3;
  }
  assert.equal(states,27);
});

test("one- or two-pixel antialias contacts do not carry rim protection into glyphs", async () => {
  const { antialiasBridgeFixture } = await import("../verification/reconstruct-cleanup/fixtures.mjs");
  let states = 0;
  for (const transpose of [false, true]) for (const first of [1, 2, 3]) for (const second of [1, 2, 3]) {
    for (const shadowSeam of first === 1 && second === 1 ? [false, true] : [false]) {
      const f = antialiasBridgeFixture({ first, second, transpose, shadowSeam });
      const runs = balloonInk(f.original, f.w, f.h, f.focus);
      const mask = new Uint8Array(f.w * f.h);
      for (const [x, y, n] of runs || []) mask.fill(1, y * f.w + x, y * f.w + x + n);
      const firstKept = first >= 3, secondKept = firstKept && second >= 3;
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
        const p = y * f.w + x;
        if (f.rim(x, y)) assert.equal(mask[p], 0);
        if (f.firstMark(x, y)) assert.equal(mask[p], firstKept ? 0 : 1);
        if (f.secondMark(x, y)) assert.equal(mask[p], secondKept ? 0 : 1);
      }
      states++;
    }
  }
  assert.equal(states, 20);
});


test("paper near glyphs outweighs distant white, while incompatible local shades are not flattened", async () => {
  const { balloonPaperColor } = await import("../src/reconstruct-cleanup.js");
  const { balloon, balloonBox } = await import("../verification/reconstruct-cleanup/fixtures.mjs");
  const sample = f => balloonPaperColor(f.original, f.w, f.h,
    balloonInk(f.original, f.w, f.h, balloonBox));

  // Authentic neutral color, not projected luminance, despite another tone
  // occupying much more of the unmasked image.
  assert.deepEqual(sample(balloon([246,249,247], [246,249,247], 255)), [246,249,247]);
  const f = balloon(247,247,255);
  // JPEG-like quantization: >= 3 in 5 nearby paper pixels still retain the
  // original swatch (the independent generative parameter). No mask pixel
  // changes in this fixture mutation.
  for (let y=0;y<f.h;y++) for (let x=0;x<f.w;x++) {
    const i=4*(y*f.w+x);
    if (f.original[i]===247 && (x+y)%5<2) f.original.set([248,249,247], i);
  }
  assert.deepEqual(sample(f), [247,247,247]);
  assert.equal(sample(balloon(247,255,255)), null);
});

test("a partially verified screentone never consumes the remaining text mask", async () => {
  const { stripe, stripeBox } = await import("../verification/reconstruct-cleanup/fixtures.mjs");
  for (const ink of [0xf7, 0x18]) {
    const f = stripe(0x08, ink);
    assert.equal(screentoneCleanup(f.original,f.w,f.h,stripeBox), null);
  }
});

test("a larger white stroke cannot outvote a separate stroke on darker 247 paper", async () => {
  const { balloonPaperColor } = await import("../src/reconstruct-cleanup.js");
  const { raster } = await import("../verification/reconstruct-cleanup/fixtures.mjs");
  const w = 80, h = 48;
  const image = raster(w, h, (x, y) => {
    if (x <= 4 || (x >= 11 && x <= 17 && y >= 9 && y <= 36) ||
        (x >= 59 && x <= 61 && y >= 21 && y <= 23)) return 15;
    return x >= 52 && x <= 67 && y >= 14 && y <= 30 ? 247 : 255;
  });
  const runs = balloonInk(image, w, h, {x:6, y:6, w:68, h:36});
  assert.ok(runs.some(([x]) => x === 11) && runs.some(([x]) => x === 59));
  assert.equal(balloonPaperColor(image, w, h, runs), null);
});
