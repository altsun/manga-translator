import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as app from "../../src/reconstruct-cleanup.js";
import { cleanupCrop } from "../../src/cleanup-policy.js";
import { inkMaskRuns } from "../../src/ink-mask.js";
import { balloon, balloonBox, stripe, stripeBox, raster, punctuationFixture, punctuationBox, edgeFixture, edgeBox, dashFixture, reportedDashFixture, contourLinkFixture } from "./fixtures.mjs";

function checkStripes(subject) {
  let accepted = 0, rejected = 0;
  function run(bad, ink) {
    const {w, h, original, truth} = stripe(bad, ink);
    const actual = subject.screentoneCleanup(original, w, h, stripeBox);
    if (bad === 0) {
      assert.deepEqual(actual, truth, "valid stripe must be complete and match the printed pixels");
      accepted++;
    } else {
      assert.equal(actual === null, true, "incomplete donor coverage must not publish");
      rejected++;
    }
  }
  // Exhaust every 8-block donor vector. Lettering in each block witnesses a
  // counterexample to treating fewer than eight trusted blocks as complete.
  for (let bad = 0; bad < 256; bad++) run(bad, 255);
  for (let bit = 0; bit < 8; bit++) {
    const bad = 1 << bit;
    run(bad, 255 ^ bad); // lettering only outside the uncertain block
    run(bad, bad | (1 << ((bit + 1) % 8))); // inside and on a known-good neighbor
  }
  return {accepted, rejected};
}

function checkPaper(subject) {
  let flat = 0, ambiguous = 0;
  for (let left = 245; left <= 255; left++) for (let right = 245; right <= 255; right++) {
    // Two equal glyphs, independently chosen paper shades, distant white
    // distractor. A single exact swatch exists for both iff the shades agree.
    const {w, h, original, truth} = balloon(left, right, 255);
    const runs = subject.balloonInk(original, w, h, balloonBox);
    assert.ok(runs?.length, "non-vacuous glyph selection");
    const rgb = subject.balloonPaperColor(original, w, h, runs);
    if (left !== right) {
      assert.equal(rgb, null, "conflicting local fields must not receive a single flat fill");
      ambiguous++;
    } else {
      assert.deepEqual(rgb, [left, left, left], "must use the observed paper swatch");
      const restored = original.slice();
      for (const [x, y, n] of runs) for (let dx = 0; dx < n; dx++)
        restored.set(rgb, 4 * (y * w + x + dx));
      assert.deepEqual(restored, truth, "changed glyphs and never touched off-mask artwork");
      flat++;
    }
  }
  const tint = [246, 249, 247], f = balloon(tint, tint, 255);
  assert.deepEqual(subject.balloonPaperColor(f.original, f.w, f.h,
    subject.balloonInk(f.original, f.w, f.h, balloonBox)), tint);
  return {flat, ambiguous, tint: 1};
}


function checkPunctuation(subject) {
  let admitted=0, retained=0;
  for(let distance=2;distance<=7;distance++) for(const length of [1,2]) {
    const f=punctuationFixture(distance,length);
    const {w,h,original,art,glyph,dot}=f;
    const runs=subject.balloonInk(original,w,h,punctuationBox);
    assert.deepEqual(subject.balloonPaperColor(original,w,h,runs),[247,247,247]);
    const mask=new Uint8Array(w*h);
    for(const [x,y,n] of runs) mask.fill(1,y*w+x,y*w+x+n);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const expected=glyph(x,y) || distance<=4 && dot(x,y);
      assert.equal(mask[y*w+x],Number(expected),"small-mark geometry or rim retention");
      assert.equal(mask[y*w+x]?247:original[4*(y*w+x)],dot(x,y)&&distance>4?15:art(x,y));
    }
    if(distance<=4) admitted++;
    else retained++;
  }
  // The first dot is close to primary ink, the second only to the first dot,
  // and the third lies outside focus. Added punctuation cannot chain.
  const w=34,h=34,f=punctuationFixture(4,1);
  const dots=[[20,16],[24,16],[9,5]];
  const samples=f.original.slice();
  for (const [x,y] of dots) samples.fill(15,4*(y*w+x),4*(y*w+x)+3);
  const out=subject.balloonInk(samples,w,h,punctuationBox);
  assert.deepEqual(dots.map(([x,y])=>out.some(([xx,yy,n])=>yy===y && xx<=x && x<xx+n)),
    [true,false,false],"punctuation may neither chain nor leave focus");
  // A medium-gray bridge is a contour link but does not merge this two-pixel
  // mark into a dark component. The rim wins despite nearby primary ink.
  const linked=raster(56,42,(x,y)=>{
    if (x<=2 || x===6 && (y===15 || y===16)) return 12;
    if (y===15 && x>=3 && x<=5) return 220;
    if (x>=9 && x<=14 && y>=12 && y<=22) return 12;
    return 255;
  });
  const protectedMask=subject.balloonInk(linked,56,42,balloonBox);
  assert.ok(protectedMask.every(([x])=>x>=9),"rim-connected detached mark must remain");
  return {admitted,retained,controls:2};
}

function checkOverhang(subject) {
  let complete=0, deferred=0;
  for(const edge of ["left","right","top","bottom"])
    for(const overhang of [0,1,2,3,4]) for(const phase of [0,1]) for(const ink of [15,255]) {
      const {w,h,original,truth,stroke}=edgeFixture({edge,overhang,phase,ink});
      const crop=cleanupCrop(edgeBox,w,h);
      const analysis=raster(crop.w,crop.h,(x,y)=>original[4*((y+crop.y)*w+x+crop.x)]);
      const runs=inkMaskRuns(analysis,crop.w,crop.h,{inpaintFringe:true,focus:crop.focus,adaptivePolarity:true});
      assert.ok(runs?.length,"old sparse mask case is reachable");
      const covered=new Set(runs.flatMap(([x,y,n])=>Array.from({length:n},(_,dx)=>(y+crop.y)*w+x+crop.x+dx)));
      const inside=(x,y)=>x>=edgeBox.x && x<edgeBox.x+edgeBox.w && y>=edgeBox.y && y<edgeBox.y+edgeBox.h;
      let knownOutside=0;
      for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(stroke(x,y)&&!inside(x,y)) {
        assert.ok(covered.has(y*w+x),"legacy sparse route covers the outside witness");
        knownOutside++;
      }
      const actual=subject.screentoneCleanup(original,w,h,edgeBox,{x:crop.x,y:crop.y,runs});
      if(knownOutside) {
        assert.equal(actual===null,true,"confirmed ink overhang must defer to the broader mask");
        deferred++;
      } else {
        assert.deepEqual(actual,truth,"ordinary mask halo is not pre-existing outside ink");
        complete++;
      }
    }
  return {complete,deferred};
}


function checkEdgeConfidence(subject) {
  let kept=0, thresholdWitnesses=0;
  for(const [outer,inner,defer] of [[31,31,false],[31,32,false],[32,31,false],
      [32,32,true],[32,-38,false]]) {
    const {w,h,original}=edgeFixture({edge:"top",overhang:0});
    // Place an isolated neighboring pair on the same 175-gray stripe,
    // far enough from the main stroke to exercise each pair's exact threshold.
    original.fill(175+outer,4*(11*w+29),4*(11*w+29)+3);
    original.fill(175+inner,4*(12*w+29),4*(12*w+29)+3);
    const crop=cleanupCrop(edgeBox,w,h);
    const analysis=raster(crop.w,crop.h,(x,y)=>original[4*((y+crop.y)*w+x+crop.x)]);
    const runs=inkMaskRuns(analysis,crop.w,crop.h,{inpaintFringe:true,focus:crop.focus,adaptivePolarity:true});
    assert.ok(runs.some(([x,y,n])=>y+crop.y===11 && x+crop.x<=29 && 29<x+crop.x+n),
      "ordinary sparse evidence reaches the boundary witness");
    const actual=subject.screentoneCleanup(original,w,h,edgeBox,{x:crop.x,y:crop.y,runs});
    assert.equal(actual===null,defer,"strong paired residual boundary");
    if(defer) thresholdWitnesses++;
    else {
      assert.deepEqual(actual.slice(0,4*12*w),original.slice(0,4*12*w),
        "weak/contradictory boundary luma remains outside deterministic paint");
      kept++;
    }
  }
  return {kept,thresholdWitnesses};
}


function checkDashes(subject) {
  let erased=0, preserved=0;
  function run(options, expected) {
    const f=dashFixture(options), {w,h,focus,art,dash,primary,original}=f;
    const runs=subject.balloonInk(original,w,h,focus);
    assert.ok(runs?.length,"fixture's primary lettering must stay selected");
    const marked=new Uint8Array(w*h);
    for(const [x,y,n] of runs) marked.fill(1,y*w+x,y*w+x+n);
    const paper=subject.balloonPaperColor(original,w,h,runs);
    assert.deepEqual(paper,[247,247,247],"surrounding independent paper witness");
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const p=y*w+x;
      assert.equal(marked[p], Number(primary(x,y) || expected && dash(x,y)),
        "line-like punctuation or artwork boundary");
      assert.equal(marked[p]?paper[0]:original[4*p], !expected&&dash(x,y)?15:art(x,y));
    }
    if(expected) erased++;
    else preserved++;
  }
  for(const transpose of [false,true]) {
    for(const [length, thickness] of [[9,1],[14,1],[17,2],[24,1],[24,2],[25,1],[28,2]]) {
      for(const mode of ["aligned","inline","oneEnd","remote","outside","rim"]) {
        // An annotation from the generated geometry, not the implementation:
        // only aligned or bracketed strokes here represent intended text.
        const knownText=mode==="aligned"||mode==="inline";
        run({length,thickness,mode,transpose},knownText&&length<=24);
      }
    }
    run({length:16,span:24,transpose},true);
    run({length:17,span:24,transpose},false);
    run({length:20,thickness:2,mode:"sparse",transpose},false);
  }
  // Reported exact geometry and a chain of separated dashes below it:
  // only the first is within range of the primary glyph.
  const f=reportedDashFixture();
  for(let x=10;x<=23;x++) f.original.fill(15,4*(27*f.w+x),4*(27*f.w+x)+3);
  const runs=subject.balloonInk(f.original,f.w,f.h,punctuationBox);
  assert.ok(runs.some(([x,y,n])=>y===23 && x===10 && n===14),"reported thin dash must erase");
  assert.ok(runs.every(([,y])=>y!==27),"one added dash must not corroborate another");
  return {erased,preserved,reportedAndChain:2};
}


function checkContourLinks(subject) {
  let robust=0, faint=0, fringe=0;
  function run(options, expectRim, exact) {
    const f=contourLinkFixture({...options,expectRim}), {w,h,original,focus}=f;
    const runs=subject.balloonInk(original,w,h,focus);
    if(exact) assert.deepEqual(subject.balloonPaperColor(original,w,h,runs),[255,255,255],"unchanged independent neutral paper witness");
    const mask=new Uint8Array(w*h);
    const output=original.slice();
    for(const [x,y,n] of runs) for(let k=0;k<n;k++) {
      const idx=y*w+x+k;
      mask[idx]=1;
      output.fill(255,4*idx,4*idx+3);
    }
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const p=y*w+x;
      if (f.rim(x,y)) assert.equal(mask[p],0,"robust crop rim never enters the erase mask");
      if (f.lobe(x,y)) assert.equal(mask[p],Number(!expectRim),"strong and witnessed faint contours remain original");
      if (f.core(x,y)||f.chainedInk(x,y)) assert.equal(mask[p],1,"neighboring real ink must not inherit rim status");
    }
    if(exact) assert.deepEqual(output,f.truth,"only independent glyph pixels may change");
  }
  for(const transpose of [false,true]) for(const diagonal of [false,true]) {
    for(const shade of [220,230,231,235,242,244]) {
      run({tones:[shade,shade,shade],transpose,diagonal,antialias:true},true,true);
      if(shade<231) robust++;else faint++;
    }
    run({tones:[242,242,242,242],focusX:7,transpose,diagonal},true,true);faint++;
    for(const [tones,focusX,bend] of [
      [[242],5,false],[[242,242],6,false],[[242,242,242,242,242],8,false],
      [[241,242,243],6,false],[[245,245,245],6,false],[[255,255,255],6,false],
      [[242,242,242],6,true],[[242,242,242],4,false],[[242,242,242],5,false],
    ]) {
      if(diagonal&&bend) continue; // fixture draws a single link topology
      run({tones,focusX,bend,transpose,diagonal},false,false);fringe++;
    }
  }
  // A second faint seam within focus never makes its adjacent genuine glyph
  // part of the originally robust crop-rim topology.
  run({transpose:false,chain:true},true,false);
  run({transpose:true,chain:true},true,false);
  return {robust,faint,fringe,nonChaining:2};
}

const actual = {...checkStripes(app), ...checkPaper(app),
  punctuation:checkPunctuation(app), edge:checkOverhang(app), edgeConfidence:checkEdgeConfidence(app), dashes:checkDashes(app), contour:checkContourLinks(app)};
const original = await readFile(new URL("../../src/reconstruct-cleanup.js", import.meta.url), "utf8");
async function rejectMutation(from, to, check, reason) {
  assert.equal(original.split(from).length, 2, "mutate exactly one production site");
  const source = original.replace(from, to);
  const mutant = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  assert.throws(() => check(mutant), error => error.code === "ERR_ASSERTION" && error.message.includes(reason));
}
await rejectMutation("x + end + 4))) return null;", "x + end + 4))) continue;",
  checkStripes, "incomplete donor coverage");
await rejectMutation("return paper;", "return [255, 255, 255];",
  checkPaper, "observed paper swatch");
await rejectMutation("return paper;", "return null;",
  checkPaper, "observed paper swatch");
await rejectMutation("if (!nearPrimary) continue;", "if (true) continue;",
  checkPunctuation, "small-mark geometry");
await rejectMutation("if (sparse && hasInkOverhang", "if (false && sparse && hasInkOverhang",
  checkOverhang, "confirmed ink overhang");
await rejectMutation("const minEvidence = 32;", "const minEvidence = 31;",
  checkEdgeConfidence, "strong paired residual boundary");
await rejectMutation("line ? lineHasPrimaryInk(selected, w, h, line)", "line ? false",
  checkDashes, "line-like punctuation");
await rejectMutation("line ? lineHasPrimaryInk(selected, w, h, line)", "line ? true",
  checkDashes, "line-like punctuation");
await rejectMutation("  protectFaintBoundaryLinks(gray, w, h, focus, contour, rimQueue, robustRimTail, queueRim);",
  "  // weak-seam protection disabled", checkContourLinks, "witnessed faint contours");
await rejectMutation("if (n < 3 || n > 4) continue;", "if (n < 1 || n > 4) continue;",
  checkContourLinks, "witnessed faint contours");
console.log({...actual, mutantsRejected: 10});
