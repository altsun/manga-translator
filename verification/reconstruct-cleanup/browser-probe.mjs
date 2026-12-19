import { inpaintImage } from "../../src/inpaint.js";
import { stripe, stripeBox, balloon, balloonBox, punctuationFixture, punctuationBox, edgeFixture, edgeBox, reportedDashFixture, contourLinkFixture } from "./fixtures.mjs";

export async function probe() {
  // Isolated throwaway browser context; the ORT stub proves fallback routing,
  // not LaMa's perceptual quality. A network call is a test failure.
  let calls = 0;
  const response = new Response(new Uint8Array([0]));
  Object.defineProperty(globalThis, "caches", {configurable: true,
    value: {open: async () => ({match: async () => response.clone()})}});
  globalThis.fetch = () => { throw new Error("unexpected external fetch"); };
  globalThis.ort = {env: {wasm: {}}, Tensor: class {},
    InferenceSession: {create: async () => ({inputNames:["input"],outputNames:["out"],
      run: async () => { calls++; return {out:{data:new Float32Array(512*512*3).fill(0.4)}}; }})}};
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
      wrong, calls:calls-before, fallback:result.fallback, glyph:bytes[4*(f.w*17+14)], stripeHole:bytes[4*(f.w*32+67)]};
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
  return {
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
