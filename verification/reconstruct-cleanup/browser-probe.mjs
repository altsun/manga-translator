import { inpaintImage } from "../../src/inpaint.js";
import { inkMaskRuns } from "../../src/ink-mask.js";
import { flatPaperColor } from "../../src/flat-paper.js";
import { raster, stripe, stripeBox, balloon, balloonBox, punctuationFixture, punctuationBox, edgeFixture, edgeBox, reportedDashFixture, contourLinkFixture, shortRimLobeFixture, completionFixture } from "./fixtures.mjs";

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
    const initialRuns = (f.lobe || f.glyphRuns) ? inkMaskRuns(f.original, f.w, f.h,
      { inpaintFringe:true, focus:box, adaptivePolarity:true }) : null;
    const initialPaper = initialRuns ? flatPaperColor(f.original, f.w, f.h, initialRuns,
      { allowQuantized:true }) : null;
    const result = await inpaintImage(canvas, [{...box, cls, shape:"rect", style:{eraseMode:"text",keep},
      bubble:cls==="text_bubble"?{...box}:null}]);
    const bytes = result.canvas.getContext("2d").getImageData(0,0,f.w,f.h).data;
    let glyphExpected = 0, glyphCleared = 0;
    for (const [x,y,n] of f.glyphRuns ?? []) for (let i=0;i<n;i++) {
      const p=4*(y*f.w+x+i);
      if (![0,1,2,3].some(c=>f.original[p+c]!==f.truth[p+c])) continue;
      glyphExpected++;
      if ([0,1,2,3].every(c=>bytes[p+c]===f.truth[p+c])) glyphCleared++;
    }
    let wrong = 0;
    for (let k=0;k<bytes.length;k+=4)
      if ([0,1,2,3].some(c => bytes[k+c] !== (keep ? f.original : f.truth)[k+c])) wrong++;
    return {flat:result.flat, reconstructed:result.reconstructed || 0, processed:result.processed,
      initialPaper, glyphExpected, glyphCleared,
      corePaper: f.lobe ? bytes.filter((v,k) => k%4===0 && f.lobe(k/4%f.w,Math.floor(k/4/f.w)) && v===255).length : 0,
      rimChanged: f.rim ? bytes.filter((v,k) => k%4===0 && f.rim(k/4%f.w,Math.floor(k/4/f.w)) && v!==f.original[k]).length : 0,
      reason:result.outcomes?.[0]?.reason ?? null, wrong, calls:calls-before, fallback:result.fallback, skipped:result.skipped, glyph:bytes[4*(f.w*17+14)], stripeHole:bytes[4*(f.w*32+67)]};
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
  const shortRimArt=[];
  const shortRimGlyph=[];
  for(const mirror of [false,true]) for(const samples of [1,2]) {
    for(const oversized of [false,true]) {
      const f=shortRimLobeFixture({mirror,samples,oversized});
      f.truth=f.original;
      shortRimArt.push(await run(f,f.focus,"text_bubble"));
    }
    const f=shortRimLobeFixture({mirror,samples,artwork:false});
    // The bridge sample immediately beside the protected rim is not text.
    f.truth=raster(f.w,f.h,(x,y)=>f.rim(x,y)?15:
      f.bridge(x,y)&&(f.rim(x-1,y)||f.rim(x+1,y))?224:255);
    shortRimGlyph.push(await run(f,f.focus,"text_bubble"));
  }
  const earlyGlyph=(x,y)=>x>=18&&x<22&&y>=17&&y<22;
  const early={w:56,h:42,lobe:earlyGlyph,focus:{x:6,y:6,w:44,h:30}};
  early.original=raster(early.w,early.h,(x,y)=>earlyGlyph(x,y)?15:255);
  early.truth=raster(early.w,early.h,()=>255);
  // An explicit manual target covers the oversized refused lobe. A distant
  // supported glyph stays live: skipping the entire image would not pass.
  const overlapCases=[];
  for(const refuseFirst of [false,true]) {
    const f=shortRimLobeFixture();
    const w=192,h=f.h, farGlyph=(x,y)=>x>=151&&x<155&&y>=18&&y<23;
    const canvas=document.createElement("canvas");
    canvas.width=w; canvas.height=h;
    const fromLeft=(x,y)=>f.original[(y*f.w+x)*4];
    const original=raster(w,h,(x,y)=>x<f.w?fromLeft(x,y):farGlyph(x,y)?15:255);
    const expected=raster(w,h,(x,y)=>x<f.w?fromLeft(x,y):255);
    canvas.getContext("2d").putImageData(new ImageData(original,w,h),0,0);
    const detected=box=>({...box,shape:"rect",cls:"text_bubble",bubble:box,style:{eraseMode:"text"}});
    const refused=detected(f.focus);
    const overlap={shape:"rect",x:4,y:6,w:25,h:30,style:{eraseMode:"all"}};
    const distant=detected({x:141,y:8,w:25,h:24});
    const before=calls;
    const result=await inpaintImage(canvas,[...(refuseFirst?[refused,overlap]:[overlap,refused]),distant]);
    const bytes=result.canvas.getContext("2d").getImageData(0,0,w,h).data;
    const wrong=bytes.reduce((n,v,k)=>n+(v!==expected[k]),0);
    const protectedArea=bytes.reduce((n,v,k)=>n+((k/4|0)%w<f.w&&v!==original[k]),0);
    const outcome=result.outcomes.map(({status,reason,review,shape})=>({status,reason:reason??null,review,hasShape:!!shape}));
    overlapCases.push({wrong,protectedArea,calls:calls-before,flat:result.flat,processed:result.processed,skipped:result.skipped,outcome});
  }
  const mixedTip=onPaper({ring:"weak"});
  mixedTip.glyphRuns=mixedTip.runs;
  return {
    initialPaperPositive:await run(early,early.focus,"text_bubble"),
    overlapCases, shortRimArt, shortRimGlyph, completeModel, blockedModel, actualMask,
    paperTip:await run(onPaper(),onPaper().focus,"text_bubble"),
    mixedTip:await run(mixedTip,mixedTip.focus,"text_bubble"),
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
