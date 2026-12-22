import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as app from "../../src/reconstruct-cleanup.js";
import { checkAutomaticCompletion } from "./publication.mjs";
import { cleanupCrop } from "../../src/cleanup-policy.js";
import { inkMaskRuns } from "../../src/ink-mask.js";
import { balloon, balloonBox, stripe, stripeBox, raster, punctuationFixture, punctuationBox, edgeFixture, edgeBox, dashFixture, reportedDashFixture, contourLinkFixture, antialiasBridgeFixture, shortRimLobeFixture, subCoreRimFixture, acceptedRimSeamFixture, completionFixture } from "./fixtures.mjs";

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


function checkBalloonCompletion(subject) {
  const legacyRuns = f=>inkMaskRuns(f.original,f.w,f.h,{
    focus:f.focus,adaptivePolarity:true,inpaintFringe:true,
  });
  const drop = (runs, xx, yy) => runs.flatMap(([x,y,n]) =>
    y===yy && xx>=x && xx<x+n
      ? [[x,y,xx-x],[xx+1,y,x+n-xx-1]].filter(([, , n])=>n>0)
      : [[x,y,n]]);
  let flat=0, model=0, blocked=0;
  for(const paper of [247,255]) for(const largeWidth of [10,11,12,13])
    for(const contour of [false,true]) {
      const f=completionFixture({largeWidth,contour,paper}), old=legacyRuns(f);
      assert.ok(old?.length,"legacy path must be reachable");
      const has=(runs,x,y)=>runs?.some(([rx,ry,n])=>ry===y&&x>=rx&&x<rx+n);
      for(let y=0;y<f.h;y++) for(let x=0;x<f.w;x++)
        if(f.large(x,y)||f.small(x,y)) assert.ok(has(old,x,y),"legacy mask must cover both real cores");
      const actual=subject.balloonMaskPlan(f.original,f.w,f.h,f.focus,old);
      // All generated glyphs are detached compact envelopes. A size-safety
      // threshold is permission to decline flat paint, not to forget a
      // corroborated glyph. A separately drawn contour may not be erased.
      const oversized=24*largeWidth>0.12*f.w*f.h;
      assert.equal(actual.needsLegacy,oversized,"known omitted large glyph cannot report a complete flat mask");
      assert.equal(actual.legacyConflict,contour,"legacy contour claims must invalidate model choice");
      assert.deepEqual(subject.balloonPaperColor(f.original,f.w,f.h,actual.runs),[paper,paper,paper]);
      if(!oversized) flat++;
      else if(contour) blocked++;
      else model++;
      const weaker=drop(old,contour?15:10,12);
      const incomplete=subject.balloonMaskPlan(f.original,f.w,f.h,f.focus,weaker);
      assert.equal(incomplete.needsLegacy,false,"a partial legacy claim is not coverage evidence");
    }
  const f=completionFixture({});
  const colored=f.original.slice();
  colored.set([230,247,247,255],4*(20*f.w+45));
  assert.equal(subject.balloonMaskPlan(colored,f.w,f.h,f.focus,legacyRuns(f)),null,
    "unsupported chroma declines the entire contour path");

  // Three ordinary dark components each under the single-component limit
  // exceed the cumulative safe coverage. Never offer an earlier partial mask.
  const dense=raster(56,42,(x,y)=>y>=10&&y<34&&([6,19,32].some(start=>x>=start&&x<start+11))?15:247);
  assert.equal(subject.balloonMaskPlan(dense,56,42,f.focus),null,"aggregate cap declines the whole flat plan");

  // Geometry deliberately excluded from the new credible-completion witness:
  // a large near-whole frame, a remote thin rule, a tiny out-of-focus speck,
  // and medium-gray-only marks. Full synthetic fallback coverage proves
  // that coverage alone is not sufficient to turn retained art into ink.
  const main=(x,y)=>x>=31&&x<=35&&y>=15&&y<=22;
  const artCases=[
    (x,y)=>x>=6&&x<50&&y>=9&&y<34&&(x===6||x===49||y===9||y===33),
    (x,y)=>x>=9&&x<=38&&y===29,
    (x,y)=>x===10&&y===4,
    (x,y)=>x>=15&&x<=20&&y>=15&&y<=18,
  ];
  for(let i=0;i<artCases.length;i++) {
    const art=artCases[i];
    const image=raster(56,42,(x,y)=>x<4||main(x,y)?15:art(x,y)?(i===3?190:15):247);
    const legacy=[];
    for(let y=0;y<42;y++) for(let x=0;x<56;x++) if(art(x,y)||main(x,y)) legacy.push([x,y,1]);
    const plan=subject.balloonMaskPlan(image,56,42,f.focus,legacy);
    assert.ok(plan?.runs?.length);
    assert.equal(plan.needsLegacy,false,"an art-only omission does not broaden cleanup");
    assert.equal(plan.legacyConflict,true,"ambiguous retained components are not safe legacy claims");
  }
  return {flat,model,blocked,partialSupport:flat+model+blocked,artCases:4,wholePlanDeclines:2};
}

function checkAntialiasBridges(subject) {
  let states=0, cleaned=0, protectedMarks=0;
  for(const transpose of [false,true]) for(const first of [1,2,3]) for(const second of [1,2,3]) {
    const shadowSeams=first===1&&second===1?[false,true]:[false];
    for(const shadowSeam of shadowSeams) {
      const f=antialiasBridgeFixture({first,second,transpose,shadowSeam});
      const runs=subject.balloonInk(f.original,f.w,f.h,f.focus);
      const mask=new Uint8Array(f.w*f.h);
      for(const [x,y,n] of runs||[]) mask.fill(1,y*f.w+x,y*f.w+x+n);
      const firstKept=first>=3, secondKept=firstKept&&second>=3;
      for(let y=0;y<f.h;y++) for(let x=0;x<f.w;x++) {
        const p=y*f.w+x;
        if(f.rim(x,y)) assert.equal(mask[p],0,"short antialias bridge: rim stays original");
        if(f.firstMark(x,y)) assert.equal(mask[p],firstKept?0:1,
          "short antialias bridge must not protect nearby glyph");
        if(f.secondMark(x,y)) assert.equal(mask[p],secondKept?0:1,
          "each faint bridge must be a witnessed seam");
      }
      if(runs?.length) assert.deepEqual(subject.balloonPaperColor(f.original,f.w,f.h,runs),
        [f.paper,f.paper,f.paper],"witnessed paper behind the remaining marks");
      if(shadowSeam) for(let i=2;i<=4;i++) {
        const [x,y]=transpose?[17,i]:[i,17];
        assert.equal(f.original[(y*f.w+x)*4],242,"shadow seam witness must rotate with the crop");
      }
      if(firstKept) protectedMarks++;
      if(!firstKept&&!secondKept) cleaned++;
      states++;
    }
  }
  return {states,cleaned,protectedMarks};
}


// Non-vacuity: these inputs reach the short-contact guard while exact
// legacy coverage requests the lobe and a separate glyph is genuinely present.
function checkShortRimArt(subject) {
  let kept=0,cleaned=0;
  for(const mirror of [false,true]) for(const samples of [1,2]) {
    for(const oversized of [false,true]) {
      const f=shortRimLobeFixture({samples,oversized,mirror});
      for(const legacy of [null,f.legacy]) {
        const p=subject.balloonMaskPlan(f.original,f.w,f.h,f.focus,legacy);
        assert.equal(p?.ambiguousRimContact,true,"large short-rim artwork must fail closed");
        assert.equal(p.runs,null,"large short-rim artwork must not publish a partial mask");
        assert.equal(p.needsLegacy,false,"large short-rim artwork must not reach model fallback");
        assert.equal(p.legacyConflict,true,"large short-rim artwork invalidates a legacy claim");
        kept++;
      }
    }
    const f=shortRimLobeFixture({samples,artwork:false,mirror});
    const p=subject.balloonMaskPlan(f.original,f.w,f.h,f.focus,f.legacy);
    const mask=new Uint8Array(f.w*f.h);
    for(const [x,y,n] of p.runs||[]) mask.fill(1,y*f.w+x,y*f.w+x+n);
    assert.equal(p.ambiguousRimContact??false,false,"small short-rim glyph still reaches flat path");
    assert.equal(p.needsLegacy,false,"small short-rim glyph still reaches flat path");
    for(let y=0;y<f.h;y++) for(let x=0;x<f.w;x++) {
      if(f.lobe(x,y)||f.glyph(x,y)) assert.equal(mask[y*f.w+x],1,"clean all supported glyph cores");
      if(f.rim(x,y)) assert.equal(mask[y*f.w+x],0,"preserve complete rim even when glyph is short-connected");
    }
    cleaned++;
  }
  return {kept,cleaned};
}

function checkSubCoreRim(subject) {
  let kept=0, control=0;
  for(const mirror of [false,true]) for(const shade of [175,190,209,210,230]) {
    const f=subCoreRimFixture({shade,mirror});
    const marked=subject.balloonInk(f.original,f.w,f.h,f.focus)||[];
    let count=0;
    for(const [x,y,n] of marked) for(let i=0;i<n;i++) if(f.protectedLobe(x+i,y)) count++;
    assert.equal(count,shade<210?0:77,"sub-210 component must carry the independent downstream contour");
    if(shade<210) kept++;
    else control++;
  }
  return {kept,control};
}
function checkAcceptedRimSeam(subject) {
  let preserved=0, glyphs=0;
  for(const transpose of [false,true]) {
    const f=acceptedRimSeamFixture({transpose});
    const mask=new Uint8Array(f.w*f.h);
    for(const [x,y,n] of subject.balloonInk(f.original,f.w,f.h,f.focus)||[])
      mask.fill(1,y*f.w+x,y*f.w+x+n);
    for(let y=0;y<f.h;y++) for(let x=0;x<f.w;x++) {
      if(f.seam(x,y)||f.rim(x,y)||f.lobe(x,y))
        assert.equal(mask[y*f.w+x],0,"accepted contour witness must survive fringe expansion");
      if(f.glyph(x,y)||f.spur(x,y))
        assert.equal(mask[y*f.w+x],1,"ordinary glyph and unused weak spur remain erasable");
      if(f.seam(x,y)) preserved++;
      if(f.glyph(x,y)) glyphs++;
    }
  }
  return {preserved,glyphs};
}

const actual = {...checkStripes(app), ...checkPaper(app),
  punctuation:checkPunctuation(app), edge:checkOverhang(app), edgeConfidence:checkEdgeConfidence(app), dashes:checkDashes(app), contour:checkContourLinks(app), antialiasBridges:checkAntialiasBridges(app), completion:checkBalloonCompletion(app), shortRimArt:checkShortRimArt(app), subCoreRim:checkSubCoreRim(app), acceptedSeam:checkAcceptedRimSeam(app)};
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
await rejectMutation("if (!nearPrimary) { conflicts(mark, mark.length); continue; }", "if (true) continue;",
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
await rejectMutation("if (!lineLike && legacy && queue.subarray(0, tail).every(p => legacy[p])) needsLegacy = true;",
  "if (false) needsLegacy = true;", checkBalloonCompletion, "known omitted large glyph");
await rejectMutation("queue.subarray(0, tail).every(p => legacy[p])",
  "queue.subarray(0, tail).some(p => legacy[p])", checkBalloonCompletion, "partial legacy claim");
await rejectMutation("return { runs, needsLegacy, legacyConflict };",
  "return { runs, needsLegacy, legacyConflict: false };", checkBalloonCompletion, "legacy contour claims");
await rejectMutation("const nd = Math.min(3, d + 1);",
  "const nd = 3;", checkAntialiasBridges, "bridge");
await rejectMutation("        if (!blocked[p]) acceptComponent(p);",
  "        acceptComponent(p);", checkAntialiasBridges, "bridge");
await rejectMutation("shortRimContact && tail * 20 > gray.length", "shortRimContact && tail * 8 > gray.length",
  checkShortRimArt, "large short-rim artwork");
await rejectMutation("shortRimContact && tail * 20 > gray.length", "tail * 20 > 0",
  checkShortRimArt, "small short-rim glyph");
await rejectMutation("const coreCutoff = 210;", "const coreCutoff = 209;",
  checkSubCoreRim, "sub-210 component");
await rejectMutation("              protectWitness(p);", "              void p;",
  checkAcceptedRimSeam, "accepted contour witness");
console.log({...actual, automaticPublication:await checkAutomaticCompletion(), mutantsRejected: 19});
