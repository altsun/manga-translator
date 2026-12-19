import { inpaintImage } from "../../src/inpaint.js";
import { stripe, stripeBox, balloon, balloonBox, punctuationFixture, punctuationBox, edgeFixture, edgeBox, reportedDashFixture, contourLinkFixture, completionFixture } from "./fixtures.mjs";

import { onPaper } from "../balloon-paper-vote/fixture.mjs";

export async function probe() {
  // Isolated throwaway browser context; the ORT stub proves fallback routing,
  // not LaMa's perceptual quality. A network call is a test failure.
  let calls = 0;
  let record = null;
  const response = new Response(new Uint8Array([0]));
  Object.defineProperty(globalThis, "caches", {configurable: true,
    value: {open: async () => ({match: async () => response.clone()})}});
  globalThis.fetch = () => { throw new Error("unexpected external fetch"); };
  globalThis.ort = {env: {wasm: {}}, Tensor: class {
      constructor(_type, data, dims) { this.data=data;this.dims=dims; }
    },
    InferenceSession: {create: async () => ({inputNames:["input"],outputNames:["out"],
      run: async ({input}) => {
        calls++;
        if (record) record(input.data, input.dims);
        return {out:{data:new Float32Array(512*512*3).fill(record ? 247/255 : 0.4)}};
      }})}};
  const run = async (f, box, cls, keep = false) => {
    const canvas = document.createElement("canvas");
    canvas.width=f.w; canvas.height=f.h;
    canvas.getContext("2d").putImageData(new ImageData(f.original, f.w, f.h), 0, 0);
    const before = calls;
    const result = await inpaintImage(canvas, [{...box, cls, shape:"rect", style:{eraseMode:"text",keep},
      bubble:cls==="text_bubble"?{...box}:null}]);
    const bytes = result.canvas.getContext("2d").getImageData(0,0,f.w,f.h).data;
    let wrong = 0;
    for (let k=0;k<bytes.length;k+=4)
      if ([0,1,2,3].some(c => bytes[k+c] !== (keep ? f.original : f.truth)[k+c])) wrong++;
    return {flat:result.flat, reconstructed:result.reconstructed || 0, processed:result.processed,
      wrong, calls:calls-before, fallback:result.fallback, skipped:result.skipped, glyph:bytes[4*(f.w*17+14)], stripeHole:bytes[4*(f.w*32+67)]};
  };
  const unrelated = reportedDashFixture(27);
  for (let x=10;x<=23;x++) unrelated.truth.fill(15,4*(27*unrelated.w+x),4*(27*unrelated.w+x)+3);
  const contour = (options)=> {
    const f = contourLinkFixture({...options, antialias:true});
    return run(f,f.focus,"text_bubble");
  };
  const gradient = contourLinkFixture({tones:[241,242,243],expectRim:false,antialias:true});
  // The first gradient pixel is known rim-adjacent art; the remaining two
  // belong to the glyph's two-pixel fringe, not a uniform seam.
  gradient.truth.fill(241,4*(18*gradient.w+4),4*(18*gradient.w+4)+3);
  const coverage = completionFixture();
  const actualMask = {large:0,small:0,rim:0,dims:null};
  record=(input,dims)=>{
    actualMask.dims=dims;
    // Fixture (56×42) is centered in a 64×64 square at (4,11), then
    // projected to 512×512; independently check each source pixel center.
    for (let y=0;y<42;y++) for (let x=0;x<56;x++) {
      if (input[3*512*512 + (8*y+92)*512 + 8*x+36] !== 1) continue;
      if (coverage.large(x,y)) actualMask.large++;
      if (coverage.small(x,y)) actualMask.small++;
      if (x<4) actualMask.rim++;
    }
  };
  const completeModel = await run(coverage,coverage.focus,"text_bubble");
  record=null;
  const blocked = completionFixture({contour:true});
  blocked.truth=blocked.original;
  const blockedModel = await run(blocked,blocked.focus,"text_bubble");
  return {
    completeModel, blockedModel, actualMask,
    paperTip:await run(onPaper(),onPaper().focus,"text_bubble"),
    mixedTip:await run(onPaper({ring:"weak"}),onPaper().focus,"text_bubble"),
    strongContour:await contour({tones:[220,220,220]}),
    faintContour231:await contour({tones:[231,231,231]}),
    faintContour242:await contour({tones:[242,242,242]}),
    diagonalContour:await contour({tones:[242,242,242],diagonal:true}),
    gradientGlyph:await run(gradient,gradient.focus,"text_bubble"),
    dash:await run(reportedDashFixture(),punctuationBox,"text_bubble"),
    unrelatedLine:await run(unrelated,punctuationBox,"text_bubble"),
    white:await run(balloon(255),balloonBox,"text_bubble"),
    offwhite:await run(balloon(247),balloonBox,"text_bubble"),
    split:await run(balloon(247,255,255),balloonBox,"text_bubble"),
    stripe:await run(stripe(0),stripeBox,"text_free"),
    hole:await run(stripe(8),stripeBox,"text_free"),
    keep:await run(balloon(247),balloonBox,"text_bubble",true),
    punctuation:await run(punctuationFixture(),punctuationBox,"text_bubble"),
    overhang:await run(edgeFixture(),edgeBox,"text_free"),
    halo:await run(edgeFixture({overhang:0}),edgeBox,"text_free"),
  };
}
