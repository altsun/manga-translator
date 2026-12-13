import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
const block = main.slice(main.indexOf("function regionSvg("), main.indexOf("function fitPreview("));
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
    "regionAngleDeg", "CLASS_LABEL_VI", code + "\nrenderOverlay();");
  const { compare, boxes, labels, scale, shape, keep, rot, present, cls } = model;
  const r = { ...base, rot, shape, cls, style: { keep } };
  const before = JSON.stringify(r);
  body(document, els, { display: { compare, showBoxes: boxes, scale } },
    () => present ? { width: 200, height: 300, regions: [r] } : null,
    "svg", () => "", "r", labels, noop, noop, noop, preview,
    shapeSize, () => ({x: 40, y: 20}), () => rot, { text_bubble: "chữ trong bong bóng" });
  assert.equal(JSON.stringify(r), before, "guides must not modify manga data");
  const original = track(els.overlay);
  const result = track(els.resultRegions);
  assert.equal(original.filter(n => n.className === "tag").length,
    Number(present && boxes && (cls !== "text_bubble" || labels) && shape === "rect"));
  assert.equal(original.filter(n => n.className === "preview").length,
    Number(present && !compare && !keep), "hiding guides must not hide single-pane text");
  assert.equal(result.filter(n => n.className === "tag" || n.className?.startsWith("handle")).length, 0);
  const guide = result.find(shape === "quad" ? isQuad : isBox);
  assert.equal(Boolean(guide), present && compare && boxes);
  if (!guide) return;
  const src = original.find(shape === "quad" ? isQuad : isBox);
  if (shape === "quad") {
    assert.equal(guide.attrs.points, "20,11 60,12 58,29 19,28");
    assert.equal(src.attrs.points, guide.attrs.points);
    assert.equal(result.find(n => n.attrs.viewBox).attrs.width, String(scale * 200));
  } else {
    for (const [field, val] of Object.entries({ left: 20, top: 11, width: 40, height: 18 })) {
      assert.equal(guide.style[field], `${scale * val}px`);
      assert.equal(src.style[field], guide.style[field]);
    }
    assert.equal(src.style.transform, guide.style.transform);
    assert.equal(guide.style.transform, rot ? `rotate(${rot}deg)` : undefined);
  }
  assert.equal(guide.dataset.id, undefined);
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
for (const [old, bad, model] of [
  ['if (r.cls !== "text_bubble" || showRegionLabels) {', "if (true) {", visible],
  ['if (r.cls !== "text_bubble" || showRegionLabels) {', "if (showRegionLabels) {", {...visible, cls: "text_free"}],
  ["nodes.push(regionBox(r, scale));", "nodes.push(regionBox(r, 1));", visible],
  ["(!state.display.showBoxes && state.display.compare)", "!state.display.showBoxes", {...visible, compare: false, boxes: false}],
]) {
  const mutant = block.replace(old, bad);
  assert.notEqual(mutant, block);
  assert.throws(() => run(mutant, model), assert.AssertionError);
}
console.log(`Region guides: ${count} bounded render states and 4 rejected mutants.`);

const moveSource = main.slice(main.indexOf('window.addEventListener("pointermove"'),
  main.indexOf('window.addEventListener("pointerup"'));
const positionSource = main.slice(main.indexOf("function positionBox("), main.indexOf("let ghostEl"));
function checkGesture(source, {mode, dir, scale, rot, dx, dy, compare}) {
  const region = { ...base, rot, style: {} };
  const page = { regions: [region] };
  const originalBox = new Node();
  const drag = { mode, dir, region, start: {x: 0, y: 0}, orig: {...region}, boxEl: originalBox };
  const before = JSON.stringify(region);
  let refreshed = 0;
  let prevented = false;
  const state = { display: { scale, compare } };
  const runtime = new Function("window", "drag", "projectOpen", "currentStroke", "drawStart",
    "state", "toImageCoords", "activePage", "renderResultRegions", "scheduleOverlayFills",
    positionSource + source);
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
  }, noop);
  assert.notEqual(JSON.stringify(region), before);
  assert.equal(refreshed, 1, "refresh guides before pointer release");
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
  moveSource.replace("positionBox(drag.boxEl, r, s);", "positionBox({style:{}}, r, s);"),
]) {
  assert.notEqual(source, moveSource);
  assert.throws(() => checkGesture(source, {
    mode:"move", dir:"move", scale:2, rot:0, dx:80, dy:75, compare:true,
  }), assert.AssertionError);
}
console.log(`Region guides: ${gestures} bounded pointer-move states and 2 rejected mutants.`);
