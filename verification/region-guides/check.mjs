globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import { withCanvasProbe } from "../canvas-probe-fixture.mjs";
await import("./check-reload.mjs");
await import("../translation-placement/check.mjs");
await import("../translation-placement/check-export-failure.mjs");
await import("../translation-placement/check-render-space.mjs");
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { regionCenter, translationCenter, translationRegion, pageTranslationRegion, pageTranslationPlacement, pinTranslationPosition } from "../../src/regions.js";
import { keepOriginalEnabled } from "../../src/page-policy.js";
import { nestedLabelDuplicates } from "../../src/nested-labels.js";
import { layoutFrameRegion } from "../../src/render.js";
import { clearOcrEvidence, prunePageOcrEvidence } from "../../src/ocr-evidence.js";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const block = main.slice(main.indexOf("function regionSvg("), main.indexOf("function syncOverflowWarning("));
assert.ok(block.includes("function renderOverlay("));
class Node {
  constructor() { this.style = {}; this.attrs = {}; this.dataset = {}; this.children = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  appendChild(el) { this.children.push(el); }
  replaceChildren(...els) { this.children = els; }
  set innerHTML(val) { assert.equal(val, ""); this.children = []; }
}
const document = {
  createElement: () => new Node(),
  createElementNS: () => new Node(),
  createDocumentFragment: () => new Node(),
};
const track = (n) => [n, ...n.children.flatMap(track)];
const isBox = n => n.className?.startsWith("box ");
const isQuad = n => n.attrs.class?.startsWith("quad-poly");
const base = { id: "r", cls: "text_bubble", x: 20, y: 11, w: 40, h: 18, text: "…",
  source: "…", quad: [[20, 11], [60, 12], [58, 29], [19, 28]] };
const noop = () => {};
function run(code, model) {
  const els = { overlay: new Node(), resultRegions: new Node() };
  const preview = () => { const n = new Node(); n.className = "preview"; return n; };
  const shapeSize = r => ({ w: r.w, h: r.h });
  const body = new Function("document", "els", "state", "activePage", "SVGNS", "regionClass",
    "selectedId", "showRegionLabels", "syncOverflowWarning", "scheduleResult",
    "scheduleOverlayFills", "makePreview", "regionSize", "regionCenter",
    "regionAngleDeg", "CLASS_LABEL_VI", "pageTranslationRegion", "pageTranslationPlacement", "resultRasterMatches",
    "keepOriginalEnabled", "globalTextStyle", "tableTitleLayouts", "activeRegion", "computeLayout", "nestedLabelDuplicates", "layoutFrameRegion", code + "\nrenderOverlay();");
  const { compare, boxes, labels, scale, shape, keep, rot, present, cls, nested } = model;
  const r = { ...base, rot, shape, cls, style: { keep } };
  const regions = nested ? [
    { ...r, cls: "text_free", shape: "rect", rot: 0, x: 20, y: 10, w: 75, h: 210, source: "Title", text: "Nhan de" },
    { ...r, id: "header", cls: "text_free", shape: "rect", rot: 0, x: 27, y: 12, w: 60, h: 18,
      source: nested === "duplicate" ? "Title" : "Subtitle", text: "Nhan de" },
  ] : [r];
  const before = JSON.stringify(regions);
  body(document, els, { display: { compare, showBoxes: boxes, scale } },
    () => present ? { width: 200, height: 300, regions } : null,
    "svg", () => "", "r", labels, noop, noop, noop, preview,
    shapeSize, regionCenter, () => rot, { text_bubble: "chữ trong bong bóng" }, pageTranslationRegion,
    pageTranslationPlacement, p => !!p, keepOriginalEnabled, () => ({size: 24}),
    () => new Map(), () => r, () => ({size: 24}), nestedLabelDuplicates, layoutFrameRegion);
  assert.equal(JSON.stringify(regions), before, "guides must not modify manga data");
  const original = track(els.overlay);
  const result = track(els.resultRegions);
  if (nested) {
    const shown = nested === "duplicate" ? 1 : 2;
    assert.equal(original.filter(isBox).length, 2, "both original guides stay editable");
    assert.equal(result.filter(isBox).length, compare ? shown : 0, "translated guides use visible label set");
    assert.equal(original.filter(n => n.className === "preview").length, compare ? 0 : shown,
      "single-pane preview uses the same decision");
    return;
  }
  assert.equal(original.filter(n => n.className === "tag").length,
    Number(present && boxes && (cls !== "text_bubble" || labels) && shape === "rect"));
  assert.equal(original.filter(n => n.className === "preview").length,
    Number(present && !compare && !keep), "hiding guides must not hide single-pane text");
  assert.equal(result.filter(n => n.className === "tag" || n.className?.startsWith("handle")).length, 0);
  const guide = result.find(shape === "quad" ? isQuad : isBox);
  assert.equal(Boolean(guide), present && compare && boxes);
  if (!guide) return;
  const src = original.find(shape === "quad" ? isQuad : isBox);
  const translated = pageTranslationRegion(r, {width:200,height:300});
  if (shape === "quad") {
    assert.equal(guide.attrs.points, translated.quad.map(([x,y])=>`${x},${y}`).join(" "));
    assert.equal(src.attrs.points, "20,11 60,12 58,29 19,28");
    assert.equal(result.find(n => n.attrs.viewBox).attrs.width, String(scale * 200));
  } else {
    for (const [field, val] of Object.entries({ left: translated.x, top: translated.y, width: translated.w, height: translated.h })) {
      assert.equal(guide.style[field], `${scale * val}px`);
    }
    assert.equal(src.style.left, `${scale * 20}px`);
    assert.equal(src.style.top, `${scale * 11}px`);
    assert.equal(src.style.transform, guide.style.transform);
    assert.equal(guide.style.transform, rot ? `rotate(${rot}deg)` : undefined);
  }
  assert.equal(guide.dataset.id, src.dataset.id);
  assert.equal(guide.attrs["aria-pressed"], "true");
  assert.match(guide.attrs.class || guide.className, /selected/);
}

let count = 0;
for (const compare of [false, true])
for (const boxes of [false, true])
for (const labels of [false, true])
for (const keep of [false, true])
for (const present of [false, true])
for (const scale of [0.25, 1, 2.5])
for (const rot of [0, 30, -15])
for (const shape of ["rect", "quad"])
for (const cls of ["text_bubble", "text_free", "manual"]) {
  run(block, { compare, boxes, labels, keep, present, scale, rot, shape, cls });
  count++;
}
const visible = {compare: true, boxes: true, labels: false, keep: false, present: true, scale: 2, rot: 30, shape: "rect", cls: "text_bubble"};
for (const compare of [false, true]) for (const nested of ["duplicate", "distinct"]) {
  run(block, { ...visible, compare, nested });
}
console.log("Nested label guide wiring: 4 application-boundary controls.");
for (const [old, bad, model] of [
  ['if (r.cls !== "text_bubble" || showRegionLabels) {', "if (true) {", visible],
  ['if (r.cls !== "text_bubble" || showRegionLabels) {', "if (showRegionLabels) {", {...visible, cls: "text_free"}],
  ["regionBox(translated, scale, selected)", "regionBox(translated, 1, selected)", visible],
  ["(!state.display.showBoxes && state.display.compare)", "!state.display.showBoxes", {...visible, compare: false, boxes: false}],
]) {
  const mutant = block.replace(old, bad);
  assert.notEqual(mutant, block);
  assert.throws(() => run(mutant, model), assert.AssertionError);
}
console.log(`Region guides: ${count} bounded render states and 4 rejected mutants.`);

const moveSource = main.slice(main.indexOf('window.addEventListener("pointermove"'),
  main.indexOf('function finishTranslationDrag('));
const positionSource = main.slice(main.indexOf("function positionBox("), main.indexOf("let ghostEl"));
function checkGesture(source, {mode, dir, scale, rot, dx, dy, compare}) {
  const region = { ...base, rot, style: {} };
  const page = { regions: [region] };
  const originalBox = new Node();
  const drag = { mode, dir, region, start: {x: 0, y: 0}, orig: {...region}, boxEl: originalBox };
  const before = JSON.stringify(region);
  // The synthetic sentinel is unbound. Source movement must discard it;
  // keep the historical geometry comparison independent of that deletion.
  region.ocrEvidence = { fixture: "unbound" };
  let refreshed = 0, singlePreview = 0;
  let prevented = false;
  const state = { display: { scale, compare } };
  const runtime = new Function("window", "drag", "projectOpen", "currentStroke", "drawStart",
    "state", "toImageCoords", "activePage", "renderResultRegions", "scheduleOverlayFills", "pinTranslationPosition", "scheduleResult", "els", "refreshSinglePanePreview", "resultRasterMatches", "placeTranslation",
    "clearOcrEvidence", "prunePageOcrEvidence", positionSource + source);
  runtime({addEventListener(name, handler) {
    assert.equal(name, "pointermove");
    handler({preventDefault() { prevented = true; }});
  }}, drag, {active:false}, null, null, state, () => ({x: dx, y: dy}), () => page,
  (p, s) => {
    refreshed++;
    assert.equal(p, page);
    assert.equal(s, scale);
    assert.equal(drag.boxEl, originalBox);
    for (const [key, coord] of Object.entries({left: "x", top: "y", width: "w", height: "h"}))
      assert.equal(originalBox.style[key], `${region[coord] * scale}px`, "original geometry current at result redraw");
  }, noop, pinTranslationPosition, noop, {resultStage: {}}, (r, s) => {
    assert.equal(r, region);
    assert.equal(s, scale);
    assert.equal(originalBox.style.width, `${r.w * s}px`);
    singlePreview++;
  }, undefined, undefined, clearOcrEvidence, prunePageOcrEvidence);
  assert.equal(Object.hasOwn(region, "ocrEvidence"), false, "source geometry edit drops OCR provenance");
  assert.notEqual(JSON.stringify(region), before);
  if (mode === "move") assert.deepEqual(translationCenter(region), regionCenter(base));
  assert.equal(refreshed, 1, "refresh guides before pointer release");
  assert.equal(singlePreview, 1, "refresh the single-pane preview before pointer release");
  assert.ok(prevented);
}
let gestures = 0;
for (const compare of [false, true])
for (const scale of [0.5, 1, 2])
for (const rot of [0, 25, -30])
for (const [dx, dy] of [[80, 75], [-29, -37]])
for (const dir of ["move", "nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
  checkGesture(moveSource, {mode: dir === "move" ? "move" : "resize", dir, scale, rot, dx, dy, compare});
  gestures++;
}
for (const source of [
  moveSource.replace("  renderResultRegions(activePage(), s);\n", ""),
  moveSource.replace("  refreshSinglePanePreview(r, s);\n", ""),
  moveSource.replace("positionBox(drag.boxEl, r, s);", "positionBox({style:{}}, r, s);"),
]) {
  assert.notEqual(source, moveSource);
  assert.throws(() => checkGesture(source, {
    mode:"move", dir:"move", scale:2, rot:0, dx:80, dy:75, compare:true,
  }), assert.AssertionError);
}
console.log(`Region guides: ${gestures} bounded pointer-move states and 3 rejected mutants.`);

const placeStart = main.indexOf("function placeTranslation(");
const placeSource = main.slice(placeStart, main.indexOf('els.resultRegions.addEventListener("keydown"', placeStart));
const placeTranslation = new Function("pageTranslationPlacement", placeSource+"\nreturn placeTranslation;")(pageTranslationPlacement);
const resultGesture = (source, region, sample) => {
  const evidence = { fixture: "unbound" };
  region.ocrEvidence = evidence;
  const original = {...region};
  const stage = {};
  const page = {regions:[region],width:200,height:300};
  let renders = 0, paints = 0;
  const drag = {mode:"translationMove", region, pointerId:1, start:{x:0,y:0},
    orig:translationCenter(region), moved:sample.started};
  const handle = new Function("window", "drag", "projectOpen", "currentStroke", "drawStart",
    "state", "toImageCoords", "activePage", "renderResultRegions", "scheduleOverlayFills",
    "pinTranslationPosition", "scheduleResult", "els", "refreshSinglePanePreview", "resultRasterMatches", "placeTranslation",
    "clearOcrEvidence", "prunePageOcrEvidence", source);
  handle({addEventListener(name, fn) { assert.equal(name, "pointermove"); fn(sample); }},
    drag, {active:false}, null, null, {display:{scale:2}},
    (e, from) => { assert.equal(from, stage); return {x:e.dx, y:e.dy}; }, () => page,
    () => renders++, noop, pinTranslationPosition, () => paints++, {resultStage:stage}, noop, () => !sample.stale, placeTranslation,
    clearOcrEvidence, prunePageOcrEvidence);
  const expected = pageTranslationPlacement(original, page,
    {x:drag.orig.x + Math.round(sample.dx), y:drag.orig.y + Math.round(sample.dy)});
  const moved = !sample.stale && sample.pointerId === 1 &&
    (expected.x !== drag.orig.x || expected.y !== drag.orig.y);
  assert.equal(renders, Number(moved));
  assert.equal(paints, Number(moved));
  assert.deepEqual(translationCenter(region), moved ?
    {x:expected.x, y:expected.y} : drag.orig);
  assert.deepEqual(regionCenter(region), regionCenter(original));
  assert.deepEqual(region.quad, original.quad);
  assert.equal(region.ocrEvidence, evidence, "translation-only movement must not clear source provenance");
};
let rightStates=0;
for (const shape of ["rect", "quad"])
for (const pointerId of [1, 2])
for (const started of [false, true])
for (const stale of [false, true])
for (const [dx,dy] of [[0,0], [0.2,-0.4], [37,-22]]) {
  resultGesture(moveSource, {...base, shape, style:{}}, {pointerId,started,stale,dx,dy,preventDefault:noop});
  rightStates++;
}
for (const source of [
  moveSource.replace("e.pointerId !== drag.pointerId || ", ""),
  moveSource.replace("!resultRasterMatches(page) || ", ""),
  moveSource.replace("toImageCoords(e, els.resultStage)", "toImageCoords(e)"),
  moveSource.replace("placeTranslation(drag.region, page, drag.orig.x + dx, drag.orig.y + dy)", "true"),
]) {
  assert.notEqual(source, moveSource);
  assert.throws(() => {
    for (const pointerId of [2,1]) for (const stale of [true,false])
      resultGesture(source, {...base, shape:"rect", style:{}},
        {pointerId,started:false,stale,dx:37,dy:-22,preventDefault:noop});
  }, assert.AssertionError);
}
console.log(`Region guides: ${rightStates} result-pointer states and 4 rejected mutants.`);

let sequenceStates=0;
const steps = ["source-left","source-right","translated-left","translated-right"];
for (const shape of ["rect","quad"])
for (const a of steps) for (const b of steps) for (const c of steps) for (const d of steps) {
  let region={...base,shape,style:{}};
  let left=regionCenter(region).x, right=left;
  for (const step of [a,b,c,d]) {
    const delta = step.endsWith("left") ? -7 : 11;
    if (step.startsWith("source")) {
      pinTranslationPosition(region);
      region.x += delta;
      if (shape === "quad") region.quad = region.quad.map(([x,y]) => [x+delta,y]);
      left += delta;
    } else {
      const at=translationCenter(region);
      region.translationPosition={x:at.x+delta,y:at.y};
      right += delta;
    }
    region=JSON.parse(JSON.stringify(region));
    assert.equal(regionCenter(region).x,left);
    assert.equal(regionCenter(translationRegion(region)).x,right);
    assert.equal(translationRegion({...region,style:{keep:true}}).x,region.x);
    sequenceStates++;
  }
}
console.log(`Region guides: ${sequenceStates} transitions of paired placement with JSON round trips.`);

const { renderPage, exportPageBlob } = await import("../../src/render.js");
const { defaultStyle } = await import("../../src/regions.js");
let trace = [];
globalThis.document = {createElement() {
  const canvas = {
    getContext() {
      return withCanvasProbe({
        canvas, font:"12px sans-serif", measureText(s) {return {width:s.length*6};},
        drawImage:noop, save:noop, restore:noop, beginPath:noop, rect:noop, clip:noop, rotate:noop,
        fillRect(...args) {trace.push(["fill",...args]);},
        translate(...args) {trace.push(["center",...args]);},
        fillText:noop, strokeText:noop,
      });
    },
    toBlob(resolve) {resolve(new Blob(["fixture"], {type:"image/png"}));},
  };
  return canvas;
}};
const dialogue = {...base, shape:"rect", cls:"manual", rot:0, text:"Sample", style:{...defaultStyle(14),eraseMode:"text",fill:true}};
const image = {width:200,height:300};
let rasterStates=0;
for (const skipErase of [false,true]) {
  for (const x of [40,60,120]) for (const y of [20,50,85]) {
    trace=[];
    const layout={...dialogue,translationPosition:{x,y}};
    renderPage(image,[layout],{skipErase});
    const previewTrace = trace;
    trace=[];
    await exportPageBlob(image,[layout],{skipErase});
    assert.deepEqual(trace, previewTrace, "preview and PNG share placement");
    assert.deepEqual(trace, [...(skipErase ? [] : [["fill",18,9,44,22]]),["center",x,y]]);
    rasterStates++;
  }
}
console.log(`Region guides: ${rasterStates} source-mask / translated-render observations across preview and export.`);

const refreshStart = main.indexOf("function refreshSinglePanePreview(");
const refreshCode = main.slice(refreshStart, main.indexOf("function renderOverlay(", refreshStart));
let refreshStates = 0;
function checkRefresh(code, compare, hasText, keep, hasNode) {
  const region = {...base, text: hasText ? base.text : "", style: {keep}};
  const expected = !compare && hasText && !keep && hasNode;
  let replaced = false, removed = false, added = false;
  const replacement = {};
  const current = {
    dataset: {previewFor: "r"},
    replaceWith(node) {assert.equal(node, replacement); replaced = true;},
    remove() {removed = true;},
  };
  const get = new Function("state", "els", "translatedPreview", "activePage", "keepOriginalEnabled",
    "tableTitleLayouts", "globalTextStyle", "syncOverflowWarning", "nestedLabelDuplicates",
    code + "\nreturn refreshSinglePanePreview;");
  get({display:{compare}}, {overlay:{querySelectorAll(selector) {
    assert.equal(selector, "[data-preview-for]");
    return hasNode ? [current] : [];
  }, appendChild(node) { assert.equal(node, replacement); added = true; }}}, (r,s) => {
    assert.equal(r,region); assert.equal(s,2);
    return r.text && !r.style.keep ? replacement : null;
  }, () => ({ keepOriginal: false, regions: [region] }), keepOriginalEnabled,
  () => new Map(), () => ({size: 24}), noop, nestedLabelDuplicates)(region, 2);
  assert.equal(replaced, expected);
  assert.equal(added, !compare && hasText && !keep && !hasNode);
  assert.equal(removed, !compare && hasNode && (!hasText || keep));
}
for (const compare of [true,false])
for (const hasText of [true,false])
for (const keep of [true,false])
for (const hasNode of [true,false]) {
  checkRefresh(refreshCode, compare, hasText, keep, hasNode);
  refreshStates++;
}
assert.throws(() => checkRefresh(refreshCode.replace("state.display.compare || ", ""),
  true,true,false,true), assert.AssertionError);
console.log(`Region guides: ${refreshStates} detached-preview refresh states and one rejected mutant.`);

// The actual hit-test gate must reject an old page, old source, or old clean layer.
const rasterCode = main.slice(main.indexOf("let resultRaster = null;"), main.indexOf("function scheduleResult("));
const hitStart = main.indexOf("function resultRegionForEvent(");
const hitCode = main.slice(hitStart, main.indexOf('els.resultRegions.addEventListener("pointerdown"',hitStart));
function checkHit(source, model) {
  const {samePage,sameSource,sameClean,compare,boxes,active} = model;
  const r={id:"reused-id"};
  const shown={imageBlob:{},cleanBlob:{},regions:[r]};
  const page=active ? (samePage?shown:{...shown,regions:[{id:"reused-id"}]}) : null;
  const render = new Function("els","state","activePage","renderResultRegions","keepOriginalEnabled",
    rasterCode+source+"\nreturn {publishResultRaster,resultRegionForEvent};");
  const fixture=render({}, {display:{compare,showBoxes:boxes}},()=>page,noop,keepOriginalEnabled);
  fixture.publishResultRaster(shown,shown.imageBlob,shown.cleanBlob);
  if (page && !sameSource) page.imageBlob={};
  if (page && !sameClean) page.cleanBlob={};
  const result=fixture.resultRegionForEvent({target:{closest:()=>({dataset:{id:r.id}})}});
  assert.equal(result, samePage&&sameSource&&sameClean&&compare&&boxes&&active ? r : null);
}
let rasterGates=0;
for(const samePage of [false,true]) for(const sameSource of [false,true]) for(const sameClean of [false,true])
for(const compare of [false,true]) for(const boxes of [false,true]) for(const active of [false,true]) {
  checkHit(hitCode,{samePage,sameSource,sameClean,compare,boxes,active});
  rasterGates++;
}
const bypass=hitCode.replace("!resultRasterMatches(page)","!page");
assert.notEqual(bypass,hitCode);
assert.throws(()=>checkHit(bypass,{samePage:false,sameSource:true,sameClean:true,compare:true,boxes:true,active:true}),assert.AssertionError);
let edgeStates=0;
for(const width of [1,8,300]) for(const height of [1,10,200])
for(const x of [-100,0,2,999]) for(const y of [-50,0,2,999]) {
  const region={...base,shape:"rect",style:{}};
  placeTranslation(region,{width,height},x,y);
  const target=pageTranslationPlacement(region,{width,height});
  const scale=Math.min(1,width/40,height/18);
  const fit=(v,max,half)=>Math.max(half,Math.min(max-half,v));
  assert.ok(Math.abs(target.x-fit(x,width,20*scale))<1e-9);
  assert.ok(Math.abs(target.y-fit(y,height,9*scale))<1e-9);
  assert.equal(region.x,base.x);
  assert.equal(region.y,base.y);
  edgeStates++;
}
console.log(`Region guides: ${rasterGates} raster identity states, one stale-raster mutant, and ${edgeStates} bounded placement states.`);

const keepSource = main.slice(main.indexOf("function setRegionKeep("), main.indexOf("function toggleKeep("));
function keepCase(source, {mode, matching, hadCapture, firstKeep, secondKeep}) {
  let released = 0;
  const first = {style:{keep:false},translationPosition:{x:20,y:30}};
  const second = {style:{keep:false}};
  const drag = mode ? {mode,region:matching?first:second,pointerId:7} : null;
  const original = JSON.stringify(first.translationPosition);
  const open = new Function("drag","els",source+"\nreturn {setRegionKeep,get:()=>drag};");
  let model;
  model = open(drag,{resultRegions:{
    hasPointerCapture(id){assert.equal(id,7);return hadCapture;},
    releasePointerCapture(id){assert.equal(id,7);assert.equal(model.get(),null);released++;},
  }});
  model.setRegionKeep(first,firstKeep);
  model.setRegionKeep(first,secondKeep);
  const revoked = mode === "translationMove" && matching && (firstKeep || secondKeep);
  assert.equal(model.get(),revoked?null:drag);
  assert.equal(released,Number(revoked&&hadCapture));
  assert.equal(first.style.keep,secondKeep);
  assert.equal(JSON.stringify(first.translationPosition),original);
  if (secondKeep) {
    assert.equal(placeTranslation(first,{width:300,height:200},45,45),false);
    assert.equal(JSON.stringify(first.translationPosition),original);
  }
}
let keepStates=0;
for (const mode of [null,"move","translationMove"])
for (const matching of [false,true]) for (const hadCapture of [false,true])
for (const firstKeep of [false,true]) for (const secondKeep of [false,true]) {
  keepCase(keepSource,{mode,matching,hadCapture,firstKeep,secondKeep});
  keepStates++;
}
const keepWitness={mode:"translationMove",matching:true,hadCapture:true,firstKeep:true,secondKeep:false};
assert.throws(()=>keepCase(keepSource.replace("drag = null;","/* mutant keeps ownership */"),keepWitness),assert.AssertionError);
assert.match(main,/setRegionKeep\(r, !r\.style\.keep\)/);
assert.match(main,/setRegionKeep\(r, e\.target\.checked\)/);
console.log(`Region guides: ${keepStates} Keep transitions and one stale-gesture mutant rejected.`);

const projectSource=readFileSync(new URL("../../src/project.js",import.meta.url),"utf8");
const decodeStart=projectSource.indexOf("function decodeArchiveRegion(");
const decodeCode=projectSource.slice(decodeStart,projectSource.indexOf("function archiveStyle(",decodeStart));
function checkArchivePlacement(code) {
  const decode=new Function("archiveObject","archiveStyle","rectangleDimensions","uid","validTranslationPosition",
    code+"\nreturn decodeArchiveRegion;")(
      x=>!!x&&typeof x==="object"&&!Array.isArray(x),()=>({keep:false}),(w,h)=>({w,h}),()=>7,
      x=>!!x&&Number.isFinite(x.x)&&Number.isFinite(x.y));
  const valid=[{x:0,y:0},{x:1.5,y:-10}];
  const invalid=[undefined,null,"legacy",0,[],[1,2],{x:4},{x:"4",y:2},{x:NaN,y:3},{x:2,y:Infinity}];
  let cases=0;
  for(const shape of ["rect","quad"]) for(const a of [...valid,...invalid]) {
    const input={...base,shape,translationPosition:a,rot:12,extension:{unchanged:true}};
    const restored=decode(input,"fixture");
    if(valid.includes(a)) assert.deepEqual(restored.translationPosition,a);
    else assert.ok(!Object.hasOwn(restored,"translationPosition"));
    for(const key of ["id","shape","rot","text","source","quad","extension","x","y","w","h"])
      assert.deepEqual(restored[key],input[key]);
    assert.equal(input.translationPosition,a);
    cases++;
  }
  return cases;
}
const legacyCount=checkArchivePlacement(decodeCode);
assert.throws(()=>checkArchivePlacement(decodeCode.replace(
  "const { translationPosition, ...rest } = region;",
  "const { translationPosition, ...rest } = region; if (translationPosition != null && !validTranslationPosition(translationPosition)) fail();"
)),/không hợp lệ/);
console.log(`Region guides: ${legacyCount} archive placement states and the prior rejection mutant rejected.`);
