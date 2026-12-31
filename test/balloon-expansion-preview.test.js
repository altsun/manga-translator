import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { defaultStyle, pageTranslationPlacement, regionAngleDeg, regionSize } from "../src/regions.js";
import { computeLayout, layoutFrameRegion } from "../src/render.js";
import { keepOriginalEnabled } from "../src/page-policy.js";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from "../src/ui-locale.js";

globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;

const widths = new Map([["m", 0.9], ["w", 0.85], ["i", 0.3], ["l", 0.35], [" ", 0.28],
  ["\u0301", 0], ["\u0300", 0], ["\u0303", 0], ["\u0323", 0]]);
const prior = Object.getOwnPropertyDescriptor(globalThis, "document");
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: {
    createElement: () => ({
      getContext: () => ({
        font: "",
        measureText(text) {
          const size = Number(this.font.match(/(\d+)px/)[1]);
          return { width: [...text].reduce((sum, char) => sum + (widths.get(char) ?? 0.56), 0) * size };
        },
      }),
    }),
  },
});
test.after(() => {
  if (prior) Object.defineProperty(globalThis, "document", prior);
  else delete globalThis.document;
});

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const start = main.indexOf("function translatedPreview(");
const end = main.indexOf("function refreshSinglePanePreview(", start);
assert.ok(start >= 0 && end > start);
const translatedPreview = new Function(
  "keepOriginalEnabled", "globalTextStyle", "computeLayout", "layoutFrameRegion",
  "pageTranslationPlacement", "regionSize", "regionAngleDeg", "makePreview",
  main.slice(start, end) + "\nreturn translatedPreview;",
)(keepOriginalEnabled, () => ({ size: 24 }), computeLayout, layoutFrameRegion,
  pageTranslationPlacement, regionSize, regionAngleDeg,
  (region, w, h, placement, angle, scale, layout, align) => ({
    style: {}, dataset: {},
    args: { region, w, h, placement, angle, scale, layout, align },
  }));

const page = { width: 1600, height: 400 };
const shortTopStrip = {
  id: "r-bubble", cls: "text_bubble", shape: "rect", x: 1251, y: 106, w: 88, h: 32,
  bubble: { x: 1247, y: 28, w: 91, h: 188 },
  text: "TÊN TEN!!", style: { ...defaultStyle(24), autoFit: true },
};

test("DOM preview uses the expanded frame size and bubble-centred placement", () => {
  const node = translatedPreview(shortTopStrip, 1, { ...page, regions: [shortTopStrip] });
  assert.ok(node);
  assert.ok(node.args.layout.frame, "the preview receives the expanded layout");
  assert.equal(node.args.w, 77);
  assert.equal(node.args.h, 158);
  assert.deepEqual(node.args.placement, { x: 1292.5, y: 122, scale: 1 });
  assert.equal(node.args.scale, 1);
  assert.equal(node.dataset.previewFor, "r-bubble");
});

test("DOM preview and canvas share the tall-bubble contour frame too", () => {
  const tallNarrow = {
    id: "r-tall", cls: "text_bubble", shape: "rect", x: 751, y: 182, w: 78, h: 110,
    bubble: { x: 746, y: 143, w: 84, h: 180 },
    text: "CẬU ĐI VỚI TÔI MỘT LÁT ĐƯỢC KHÔNG?",
    style: { ...defaultStyle(24), autoFit: true },
  };
  const node = translatedPreview(tallNarrow, 0.5, { ...page, regions: [tallNarrow] });
  assert.equal(node.args.w, 70);
  assert.equal(node.args.h, 152);
  assert.deepEqual(node.args.placement, { x: 788, y: 233, scale: 1 });
  const left = (node.args.placement.x - node.args.w / 2) * 0.5;
  const top = (node.args.placement.y - node.args.h / 2) * 0.5;
  assert.deepEqual([left, top], [node.args.layout.frame.x * 0.5, node.args.layout.frame.y * 0.5]);
});

test("a locally pinned translation keeps its stored frame and placement", () => {
  const pinned = { ...shortTopStrip, translationPosition: { x: 800, y: 200 } };
  const node = translatedPreview(pinned, 1, { ...page, regions: [pinned] });
  assert.equal(Object.hasOwn(node.args.layout, "frame"), false);
  assert.equal(node.args.w, 88);
  assert.equal(node.args.h, 32);
  assert.deepEqual(node.args.placement, { x: 800, y: 200, scale: 1 });
});


test("shared-bubble previews keep separate legacy frames in either page order", () => {
  const a = shortTopStrip;
  const b = { ...a, id: "r-bubble-2", y: 146, text: "TÊN TIN!!" };
  const before = JSON.stringify([a, b]);
  for (const regions of [[a, b], [b, a]]) {
    const actualPage = { ...page, regions };
    const first = translatedPreview(a, 1, actualPage);
    const second = translatedPreview(b, 1, actualPage);
    assert.equal(first.args.layout.frame, undefined);
    assert.equal(second.args.layout.frame, undefined);
    assert.deepEqual(first.args.placement, { x: 1295, y: 122, scale: 1 });
    assert.deepEqual(second.args.placement, { x: 1295, y: 162, scale: 1 });
    assert.deepEqual([first.args.w, first.args.h, second.args.w, second.args.h], [88, 32, 88, 32]);
  }
  assert.equal(JSON.stringify([a, b]), before);
});

test("moving a peer refreshes both existing text previews, including the unchanged balloon", () => {
  const start = main.indexOf("function refreshSinglePanePreview(");
  const end = main.indexOf("function renderOverlay(", start);
  const refreshSource = main.slice(start, end);
  function witness(source) {
    const a = { ...shortTopStrip };
    const b = { ...a, id: "moving-peer", y: 146, text: "TÊN TIN!!" };
    const actualPage = { ...page, regions: [a, b] };
    const nodes = new Map();
    const wrap = (id, node) => Object.assign(node, {
      replaceWith(replacement) { nodes.set(id, wrap(id, replacement)); },
      remove() { nodes.delete(id); },
      hasAttribute() { return false; },
    });
    for (const r of actualPage.regions) nodes.set(r.id, wrap(r.id, translatedPreview(r, 1, actualPage)));
    assert.equal(nodes.get(a.id).args.layout.frame, undefined);
    const overlay = {
      querySelectorAll() { return [...nodes.values()]; },
      appendChild(node) { nodes.set(node.dataset.previewFor, wrap(node.dataset.previewFor, node)); },
    };
    const refresh = new Function("state", "els", "translatedPreview", "activePage", "keepOriginalEnabled",
      "tableTitleLayouts", "globalTextStyle", "syncOverflowWarning", "nestedLabelDuplicates",
      source + "\nreturn refreshSinglePanePreview;")(
      { display: { compare: false } }, { overlay }, translatedPreview, () => actualPage,
      keepOriginalEnabled, () => new Map(), () => ({ size: 24 }), () => {}, () => new Set());
    b.x -= 300;
    b.bubble = { ...b.bubble, x: b.bubble.x - 300 };
    refresh(b, 1);
    assert.ok(nodes.get(a.id).args.layout.frame, "the unaffected ID gains safe expansion when its peer leaves");
    b.x += 300;
    b.bubble = { ...b.bubble, x: b.bubble.x + 300 };
    refresh(b, 1);
    assert.equal(nodes.get(a.id).args.layout.frame, undefined, "peer returning revokes safe expansion");
  }
  witness(refreshSource);
  const oldScope = refreshSource.replace("const changed = new Map(page.regions.map(item => [item.id, item]));",
    "const changed = new Map([[r.id, r], ...[...titles.keys()].map(title => [title.id, title])]);");
  assert.notEqual(oldScope, refreshSource);
  assert.throws(() => witness(oldScope), /unaffected ID gains safe expansion/);
});

// Current partial fit, preview and active overflow warning share the same
// page reservation decision. Moving a kept peer must not leave stale text.
test("partial free area clears actual overflow warning and revokes on peer return", () => {
  const r = { ...shortTopStrip, x:90,y:100,w:20,h:12,bubble:{x:50,y:20,w:100,h:180},
    text:"READ THIS LONGER TEXT" };
  const peer = { id:"kept-peer",cls:"text_free",shape:"rect",x:58,y:35,w:20,h:120,
    text:"",style:{...defaultStyle(24),keep:true} };
  const actualPage={width:300,height:240,regions:[r,peer]}, notice={textContent:""};
  const start=main.indexOf("function syncOverflowWarning("),end=main.indexOf("/* ---------------- Overlay interaction",start);
  assert.ok(start>=0&&end>start);
  const warn=new Function("activeRegion","activePage","els","keepOriginalEnabled","globalTextStyle",
    "tableTitleLayouts","computeLayout",main.slice(start,end)+"\nreturn syncOverflowWarning;")(
      ()=>r,()=>actualPage,{fields:{querySelector:()=>notice}},keepOriginalEnabled,()=>({size:24}),()=>new Map(),computeLayout);
  const first=translatedPreview(r,0.5,actualPage);
  assert.ok(first.args.layout.frame&&first.args.layout.size>7);
  assert.equal(first.args.layout.overflow,undefined);
  warn(r);assert.equal(notice.textContent,"");
  peer.x=95;peer.y=100;peer.w=10;peer.h=12;
  const blocked=translatedPreview(r,0.5,actualPage);
  assert.equal(blocked.args.layout.frame,undefined);assert.equal(blocked.args.layout.overflow,true);
  warn(r);assert.ok(notice.textContent.length>0);
  peer.x=58;peer.y=35;peer.w=20;peer.h=120;
  assert.deepEqual(translatedPreview(r,0.5,actualPage).args.layout,first.args.layout);
  warn(r);assert.equal(notice.textContent,"");
});
