import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./check-compound-names.mjs";
import { defaultStyle, fitText, pageTranslationPlacement } from "../../src/regions.js";
import { balloonLayoutBox } from "../../src/reconstruct-cleanup.js";

const widths = new Map([["m", 0.9], ["w", 0.85], ["i", 0.3], ["l", 0.35], [" ", 0.28],
  ["\u0301", 0], ["\u0300", 0], ["\u0303", 0], ["\u0323", 0]]);
let uniformMetrics = false;
const metrics = () => ({
  font: "",
  measureText(text) {
    const size = Number(this.font.match(/(\d+)px/)[1]);
    const width = [...text].reduce((sum, char) => sum + (uniformMetrics ? 0.56 : widths.get(char) ?? 0.56), 0) * size;
    return { width };
  },
});
const prior = Object.getOwnPropertyDescriptor(globalThis, "document");
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: { createElement: () => ({ getContext: metrics }) },
});
try {
  const { computeLayout, partialBalloonFrames } = await import("../../src/render.js");
  const PREFERRED = 24;
  const READABLE = Math.ceil(PREFERRED * 0.8);
  const text = "Tiếng Việt có dấu: câu thoại vừa theo bong bóng.";

  function safeFrame(region) {
    const { bubble } = region;
    const insetX = Math.max(4, Math.round(bubble.w * 0.08));
    const insetY = Math.max(4, Math.round(bubble.h * 0.08));
    return { x: bubble.x + insetX, y: bubble.y + insetY,
      w: bubble.w - 2 * insetX, h: bubble.h - 2 * insetY };
  }

  // Independent specification of the pre-expansion layout: the rectangle
  // fit and the old region-centred ellipse contour.
  function legacyLayout(region) {
    const width = region.w, height = region.h;
    const { w, h } = balloonLayoutBox(region, width, height);
    const style = region.style;
    const raw = `${style.prefix || ""}${region.text || ""}${style.suffix || ""}`;
    const boxed = fitText(metrics(), raw, w, h, style);
    const { bubble } = region;
    const eligible = region.cls === "text_bubble" && bubble && region.shape === "rect" &&
      !region.rot && !region.translationPosition && style?.autoFit && !style.keep &&
      !style.outline && (!style.align || style.align === "center") &&
      !style.manualStyleKeys?.includes("size") &&
      [region.x, region.y, width, height, bubble.x, bubble.y, bubble.w, bubble.h]
        .every(Number.isFinite) &&
      width >= 28 && height >= 24 && bubble.w > 0 && bubble.h > 0 &&
      width * 100 >= bubble.w * 85;
    let contour = null;
    if (eligible) {
      const insetX = Math.max(4, Math.round(bubble.w * 0.08));
      const insetY = Math.max(4, Math.round(bubble.h * 0.08));
      const rx = (Math.min(width, bubble.w) - 2 * insetX) / 2;
      const ry = (bubble.h - 2 * insetY) / 2;
      const cx = bubble.x + bubble.w / 2 - (region.x + width / 2);
      const cy = bubble.y + bubble.h / 2 - (region.y + height / 2);
      if (rx >= 4 && ry >= 4 && Math.abs(cx) < rx && Math.abs(cy) < ry) {
        contour = { rx, ry, cx, cy, frameH: height };
      }
    }
    const withContour = contour ? fitText(metrics(), raw, w, h, style, contour) : boxed;
    const inset = !withContour || withContour.overflow ? boxed : withContour;
    return inset.overflow && (w !== width || h !== height)
      ? fitText(metrics(), raw, width, height, style) : inset;
  }

  function expectedChords(region, layout) {
    let frameH, rx, ry, cx, cy, safeW;
    if (layout.frame) {
      frameH = layout.frame.h;
      rx = region.bubble.w / 2;
      ry = region.bubble.h / 2;
      cx = region.bubble.x + region.bubble.w / 2 - (layout.frame.x + layout.frame.w / 2);
      cy = region.bubble.y + region.bubble.h / 2 - (layout.frame.y + layout.frame.h / 2);
      safeW = Math.max(8, layout.frame.w - 4);
    } else {
      const { w } = balloonLayoutBox(region, region.w, region.h);
      safeW = Math.max(8, w - 4);
      const insetX = Math.max(4, Math.round(region.bubble.w * 0.08));
      const insetY = Math.max(4, Math.round(region.bubble.h * 0.08));
      rx = (Math.min(region.w, region.bubble.w) - 2 * insetX) / 2;
      ry = (region.bubble.h - 2 * insetY) / 2;
      cx = region.bubble.x + region.bubble.w / 2 - (region.x + region.w / 2);
      cy = region.bubble.y + region.bubble.h / 2 - (region.y + region.h / 2);
      frameH = region.h;
    }
    const count = layout.lines.length;
    const total = count * layout.lh;
    const start = region.style.valign === "top"
      ? -frameH / 2 + layout.lh / 2
      : region.style.valign === "bottom"
        ? frameH / 2 - total + layout.lh / 2
        : -total / 2 + layout.lh / 2;
    return Array.from({ length: count }, (_, index) => {
      const y = start + index * layout.lh;
      const edge = Math.max(Math.abs(y - cy - layout.lh / 2), Math.abs(y - cy + layout.lh / 2));
      if (edge >= ry) return 0;
      const half = rx * Math.sqrt(1 - (edge / ry) ** 2);
      return Math.min(safeW, Math.max(0, 2 * half - 2 * Math.abs(cx) - 4));
    });
  }

  function validate(region, layoutOverride = null, allowPartial = false) {
    const layout = layoutOverride ?? computeLayout(region, PREFERRED);
    const legacy = legacyLayout(region);
    const expectedText = `${region.style.prefix || ""}${region.text || ""}${region.style.suffix || ""}`;
    if (layout.frame) {
      const full = safeFrame(region), f = layout.frame;
      if (!allowPartial) assert.deepEqual(f, full, "expanded frame is the inset bubble interior");
      else {
        assert.ok(f.x >= full.x && f.y >= full.y && f.x + f.w <= full.x + full.w && f.y + f.h <= full.y + full.h, "expanded frame within inset");
        assert.ok(f.w * f.h > region.w * region.h, "expanded area improves");
        if (JSON.stringify(f) !== JSON.stringify(full)) {
          assert.ok(f.x <= region.x+region.w/2 && f.x+f.w >= region.x+region.w/2 && f.y <= region.y+region.h/2 && f.y+f.h >= region.y+region.h/2, "partial frame retains source center");
          assert.ok(layout.total <= f.h+1e-6, "partial text not vertically clipped");
        }
      }
      assert.ok(legacy.overflow || legacy.size < READABLE,
        "expansion is reserved for text whose legacy fit is small or overflows");
      assert.equal(layout.overflow, undefined, "an expanded layout fits its frame");
      if (!legacy.overflow) {
        assert.ok(layout.size > legacy.size ||
          (layout.size === legacy.size && layout.lines.length < legacy.lines.length),
          "expansion must improve font size or line count");
      }
      assert.ok(layout.size <= PREFERRED);
      assert.ok(layout.total <= layout.frame.h + 1, "expanded lines fit vertically");
      assert.ok(Array.isArray(layout.lineWidths), "expanded text keeps the curved contour");
      const chords = expectedChords(region, layout);
      assert.equal(layout.lineWidths.length, chords.length);
      for (const [index, width] of layout.lineWidths.entries()) {
        assert.ok(Math.abs(width - chords[index]) < 1e-6,
          "expanded contour width matches the bubble-ellipse oracle");
        assert.ok(width <= layout.frame.w - 4 + 1e-9,
          "expanded contour never exceeds the inset frame width");
        assert.ok(metrics().measureText.call({ font: `${layout.size}px sans-serif` },
          layout.lines[index]).width <= width + 0.5, "no line exceeds its expanded contour slice");
      }
      assert.equal(layout.lines.join(" ").replace(/\s+/g, " "), expectedText.replace(/\s+/g, " "));
      return layout;
    }
    assert.deepEqual(layout, legacy, "a layout without expansion keeps the exact previous behavior");
    if (!Array.isArray(layout.lineWidths)) {
      assert.equal(layout.overflow, undefined);
      return layout;
    }
    assert.equal(layout.overflow, undefined, "contour layout fits its frame");
    const chords = expectedChords(region, layout);
    assert.equal(layout.lineWidths.length, chords.length);
    for (const [index, width] of layout.lineWidths.entries()) {
      assert.ok(Math.abs(width - chords[index]) < 1e-6, "line width matches ellipse chord oracle");
      assert.ok(metrics().measureText.call({ font: `${layout.size}px sans-serif` },
        layout.lines[index]).width <= width + 0.5, "no line exceeds its contour slice");
    }
    assert.ok(layout.lineWidths.length < 2 ||
      Math.max(...layout.lineWidths) > Math.min(...layout.lineWidths));
    assert.equal(layout.lines.join(" ").replace(/\s+/g, " "), expectedText.replace(/\s+/g, " "));
    const baseline = legacyLayout(region);
    assert.ok(layout.size <= baseline.size, "contour fitting never increases the required font size");
    return layout;
  }

  let cases = 0;
  const sizes = new Set();
  let expanded = 0;
  for (const [w, h, bw, bh, offset] of [
    [120, 80, 140, 120, 0], [150, 110, 160, 140, 0], [100, 85, 120, 125, 0],
    [120, 80, 140, 116, 4], [128, 84, 150, 124, -3],
  ]) {
    for (const valign of [undefined, "top", "bottom"]) {
      const region = {
        cls: "text_bubble", shape: "rect", x: 20, y: 20, w, h,
        bubble: { x: 10 + offset, y: 10 - offset, w: bw, h: bh },
        text, style: { ...defaultStyle(24), autoFit: true, valign },
      };
      try {
        const layout = validate(region);
        if (layout.frame) expanded++;
        sizes.add(layout.size);
      } catch (error) {
        throw new Error(`${w}x${h} bubble ${bw}x${bh} offset ${offset} valign ${valign}: ${error.message}`);
      }
      cases++;
    }
  }
  for (const overrides of [
    { style: { ...defaultStyle(24), autoFit: true, align: "left" } },
    { style: { ...defaultStyle(24), autoFit: true, align: "right" } },
    { style: { ...defaultStyle(24), autoFit: true, outline: true } },
    { style: { ...defaultStyle(24), autoFit: true, manualStyleKeys: ["size"] } },
    { style: { ...defaultStyle(24), autoFit: true, keep: true } },
    { rot: 8 },
    { shape: "quad" },
    { style: { ...defaultStyle(24), autoFit: false } },
    { bubble: { x: 500, y: 10, w: 140, h: 120 } },
    { translationPosition: { x: 80, y: 60 } },
  ]) {
    const region = {
      cls: "text_bubble", shape: "rect", x: 20, y: 20, w: 120, h: 100,
      bubble: { x: 10, y: 10, w: 140, h: 120 }, text,
      style: { ...defaultStyle(24), autoFit: true }, ...overrides,
    };
    const layout = validate(region);
    assert.equal(Object.hasOwn(layout, "frame"), false,
      "excluded styles, geometry and displaced bubbles keep the existing frame");
    cases++;
  }
  for (const [name, region, expected] of [
    ["tall narrow bubble", {
      cls: "text_bubble", shape: "rect", x: 751, y: 182, w: 78, h: 110,
      bubble: { x: 746, y: 143, w: 84, h: 180 },
      text: "CẬU ĐI VỚI TÔI MỘT LÁT ĐƯỢC KHÔNG?",
      style: { ...defaultStyle(24), autoFit: true },
    }, { size: 18, contour: true, frame: { x: 753, y: 157, w: 70, h: 152 } }],
    ["short top strip", {
      cls: "text_bubble", shape: "rect", x: 1251, y: 106, w: 88, h: 32,
      bubble: { x: 1247, y: 28, w: 91, h: 188 },
      text: "TÊN TEN!!",
      style: { ...defaultStyle(24), autoFit: true },
    }, { size: 24, contour: true, frame: { x: 1254, y: 43, w: 77, h: 158 } }],
  ]) {
    const old = legacyLayout(region);
    assert.ok(old.size < READABLE, `${name} regression starts below the readable ratio`);
    const layout = validate(region);
    assert.ok(layout.frame, `${name} expands into the unused bubble area`);
    assert.equal(layout.size, expected.size, `${name} increases the font size`);
    assert.deepEqual(layout.frame, expected.frame);
    assert.equal(Array.isArray(layout.lineWidths), expected.contour,
      `${name} keeps the expanded bubble-ellipse contour`);
    sizes.add(layout.size);
    expanded++;
    cases++;
  }
  const longLayout = computeLayout({
    cls: "text_bubble", shape: "rect", x: 20, y: 20, w: 120, h: 80,
    bubble: { x: 10, y: 10, w: 140, h: 120 },
    text: "abcdefghij ".repeat(420),
    style: { ...defaultStyle(24), autoFit: true },
  }, 24);
  assert.equal(Object.hasOwn(longLayout, "lineWidths"), false,
    "over-long text bypasses contour enumeration and uses the boxed fitter");
  assert.equal(Object.hasOwn(longLayout, "frame"), false,
    "over-long text is not moved into an expanded frame");
  cases++;
  const controlRegion = {
    cls: "text_bubble", shape: "rect", x: 20, y: 20, w: 120, h: 80,
    bubble: { x: 10, y: 10, w: 140, h: 120 }, text,
    style: { ...defaultStyle(24), autoFit: true },
  };
  const good = validate(controlRegion);
  const overwide = { ...good, lines: good.lines.map((line) => `${line}WWWW`) };
  assert.throws(() => validate(controlRegion, overwide), /no line exceeds/,
    "overwide fabricated lines are rejected by the same validate path");
  const badFrame = { ...good, frame: { ...good.frame, x: good.frame.x + 1 } };
  assert.throws(() => validate(controlRegion, badFrame), /expanded frame is the inset bubble interior/,
    "a frame outside the bubble interior is rejected");
  const readableRegion = {
    cls: "text_bubble", shape: "rect", x: 20, y: 20, w: 240, h: 160,
    bubble: { x: 10, y: 10, w: 260, h: 180 }, text: "Chào cậu.",
    style: { ...defaultStyle(24), autoFit: true },
  };
  assert.equal(Object.hasOwn(validate(readableRegion), "frame"), false,
    "text already at the preferred size never expands");
  cases++;
  // Page reservation oracle: enumerate integer cells independently of the
  // implementation. A partial frame may now improve within remaining space,
  // but may not intersect any source, actual placement or potential frame.
  const strip = {
    id: "a", cls: "text_bubble", shape: "rect", x: 1251, y: 106, w: 88, h: 32,
    bubble: { x: 1247, y: 28, w: 91, h: 188 }, text: "TEN TEN!!",
    style: { ...defaultStyle(24), autoFit: true },
  };
  const singleton = validate(strip);
  const legacy = legacyLayout(strip);
  assert.ok(singleton.frame && singleton.size > legacy.size, "non-vacuous expansion witness");
  function pageFor(regions) { return { width: 1600, height: 400, regions }; }
  const rect = (x, y, w, h) => ({ x, y, w, h });
  const cellConflict = (a, b) => {
    for (let i = a.x; i < a.x + a.w; i++) for (let j = a.y; j < a.y + a.h; j++)
      if (i >= b.x && i < b.x + b.w && j >= b.y && j < b.y + b.h) return true;
    return false;
  };
  let pageWorlds = 0, admitted = 0, blocked = 0, partial = 0;
  function comparePage(implementation, regions, blockers, titles, mustLegacy = false, target = strip) {
    const actual = implementation(target, PREFERRED, pageFor(regions), titles);
    const full = safeFrame(target);
    if (mustLegacy) {
      assert.deepEqual(actual, legacyLayout(target), "unknown or unavailable area keeps legacy layout");
    } else if (!blockers.some(box => cellConflict(full, box))) {
      assert.deepEqual(actual, computeLayout(target, PREFERRED), "clear page retains exact expanded layout");
    } else {
      validate(target, actual, true);
      if (actual.frame) {
        assert.ok(blockers.every(box => !cellConflict(actual.frame, box)),
          "expanded frame never intersects reserved cells");
      }
    }
    return actual;
  }
  for (const x of [1244, 1254, 1264, 1321, 1331, 1341])
  for (const y of [33, 43, 53, 191, 201, 211])
  for (const kind of ["translated", "kept", "untranslated"])
  for (const reverse of [false, true]) {
    const other = { id: "b", cls: "text_free", shape: "rect", x, y, w: 10, h: 10,
      text: kind === "untranslated" ? "" : "hi",
      style: { ...defaultStyle(24), autoFit: true, keep: kind === "kept" } };
    const box = rect(x, y, 10, 10);
    const conflict = cellConflict(safeFrame(strip), box);
    const actual = comparePage(computeLayout, reverse ? [other, strip] : [strip, other], [box]);
    pageWorlds++;
    if (!conflict) admitted++; else if (actual.frame) partial++; else blocked++;
  }
  assert.equal(pageWorlds, 216);
  assert.ok(admitted > 0 && partial > 0, "both full and partial expansion are reachable");

  const shared = { ...strip, id: "b", y: 146, text: "TEN TIN!!" };
  const far = { ...shared, x: shared.x - 300, bubble: { ...shared.bubble, x: shared.bubble.x - 300 } };
  const remote = { id: "remote", cls: "text_free", shape: "rect", x: 20, y: 20, w: 20, h: 20,
    text: "hi", style: { ...defaultStyle(24), autoFit: true } };
  const pinned = { ...remote, translationPosition: { x: 1280, y: 80 } };
  const rotated = { ...remote, w: 70, h: 10, rot: 90, translationPosition: { x: 1280, y: 30 } };
  const title = { fragments: [
    { w: 12, h: 12, placement: { x: 1280, y: 80, scale: 1 } },
    { w: 12, h: 12, placement: { x: 40, y: 40, scale: 1 } },
  ] };
  const freeText = { ...remote, style: { ...remote.style, autoFit: false } };
  const sharedBoxes = [rect(1251, 146, 88, 32), safeFrame(shared)];
  const pinnedBoxes = [rect(20, 20, 20, 20), rect(1270, 70, 20, 20)];
  const rotatedBoxes = [rect(50, -10, 10, 70), rect(1275, 0, 10, 70)];
  const titleBoxes = [rect(20, 20, 20, 20), rect(1274, 74, 12, 12), rect(34, 34, 12, 12)];
  const kept = { ...shared, text: "", style: { ...shared.style, keep: true } };
  const keptBoxes = [rect(1251, 146, 88, 32)];
  // Both possible outer frames remain reservations even if one partial fit wins.
  const a = { ...strip, id: "potential-a", y: 46, bubble: { ...strip.bubble, y: 0 } };
  const b = { ...strip, id: "potential-b", y: 300, bubble: { ...strip.bubble, y: 150 } };
  assert.ok(computeLayout(a, 24).frame && computeLayout(b, 24).frame, "both possible expansions improve alone");
  for (const regions of [[a, b], [b, a]]) {
    comparePage(computeLayout, regions, [rect(b.x,b.y,b.w,b.h), safeFrame(b)], undefined, false, a);
    comparePage(computeLayout, regions, [rect(a.x,a.y,a.w,a.h), safeFrame(a)], undefined, false, b);
  }
  for (const [other, boxes, titles, mustLegacy] of [
    [shared, sharedBoxes, undefined, true], [far, [safeFrame(far)], undefined, false],
    [pinned, pinnedBoxes, undefined, false], [rotated, rotatedBoxes, undefined, false],
    [remote, titleBoxes, new Map([[remote, title]]), false], [freeText, [], undefined, true],
    [remote, [rect(20,20,20,20)], undefined, false],
  ]) for (const regions of [[strip, other], [other, strip]]) {
    comparePage(computeLayout, regions, boxes, titles, mustLegacy);
  }
  assert.deepEqual(computeLayout(strip, 24, pageFor([strip])), singleton);
  assert.deepEqual(computeLayout(shared, 24, pageFor([strip, shared])), legacyLayout(shared));
  assert.ok(computeLayout(far, 24, pageFor([strip, far])).frame);
  const before = JSON.stringify([strip, shared, far]);
  computeLayout(strip, 24, pageFor([strip, shared, far]));
  assert.equal(JSON.stringify([strip, shared, far]), before);

  // Literal improvement and refusal: small kept box at the top edge leaves
  // ample interior; a kept box covering the source center leaves no admitted
  // anchored area. Neither is the user's page or text.
  const edge = { ...remote, x: 1264, y: 43, w: 10, h: 10, text: "", style: {...remote.style,keep:true} };
  const edgeBoxes = [rect(edge.x,edge.y,edge.w,edge.h)];
  const improved = comparePage(computeLayout, [strip, edge], edgeBoxes);
  assert.ok(improved.frame && improved.size > legacy.size, "partial free area must improve readability");
  assert.notDeepEqual(improved.frame, singleton.frame, "not the rejected full frame");
  const offsetRegion={...strip,x:80,y:90,w:60,h:30,bubble:{x:50,y:20,w:100,h:180},text:"READ EACH WORD IN THE BOX"};
  const side={...edge,x:58,y:35,w:20,h:120};
  const sideBoxes=[rect(side.x,side.y,side.w,side.h)];
  const offsetLayout=comparePage(computeLayout,[offsetRegion,side],sideBoxes,undefined,false,offsetRegion);
  assert.ok(offsetLayout.frame&&offsetLayout.size>legacyLayout(offsetRegion).size,"off-center free-area witness");
  assert.notEqual(offsetLayout.frame.x+offsetLayout.frame.w/2,100,"actual ellipse center offset");
  const blockedCenter = {...edge, x:1290,y:118,w:10,h:10};
  assert.deepEqual(computeLayout(strip,24,pageFor([strip,blockedCenter])), legacy);
  for (const overrides of [{translationPosition:{x:1295,y:122}}, {style:{...strip.style,manualStyleKeys:["size"]}},
      {style:{...strip.style,autoFit:false}}, {style:{...strip.style,align:"left"}}]) {
    const manual={...strip,...overrides};
    assert.equal(computeLayout(manual,24,pageFor([manual,edge])).frame, undefined);
  }

  // Independent bounded partition oracle: brute-force all grid rectangles
  // containing the anchor, with direct cell occupancy (not the split logic).
  const inset=rect(0,0,64,64),anchor={x:32,y:32},sourceArea=256;
  const obstacles=[rect(0,0,16,16),rect(0,16,16,32),rect(48,0,16,32),
    rect(16,0,32,16),rect(16,48,32,16),rect(24,24,16,16),
    rect(0,0,64,16),rect(48,16,16,48),rect(0,0,64,64),rect(64,0,16,16)];
  const grid=[0,8,16,24,32,40,48,56,64], brute=[];
  for(const x of grid)for(const y of grid)for(const right of grid)for(const bottom of grid)
    if(x<=32&&y<=32&&right>=32&&bottom>=32&&right-x>=16&&bottom-y>=16&&(right-x)*(bottom-y)>sourceArea)
      brute.push(rect(x,y,right-x,bottom-y));
  const clear=(box,items)=>items.every(other=>!cellConflict(box,other));
  let partitionWorlds=0,possibleWorlds=0,refusedWorlds=0;
  for(const first of obstacles)for(const second of obstacles){
    const items=[first,second];
    const predicted=brute.some(box=>clear(box,items));
    const actual=partialBalloonFrames(inset,anchor,sourceArea,items);
    assert.equal(Boolean(actual.length),predicted,"independent finite free-area existence");
    assert.deepEqual(actual,partialBalloonFrames(inset,anchor,sourceArea,[second,first]),"reservation order");
    for(const box of actual){
      assert.ok(box.x>=0&&box.y>=0&&box.x+box.w<=64&&box.y+box.h<=64);
      assert.ok(box.x<=32&&box.y<=32&&box.x+box.w>=32&&box.y+box.h>=32);
      assert.ok(box.w>=16&&box.h>=16&&box.w*box.h>sourceArea&&clear(box,items));
    }
    partitionWorlds++;if(predicted)possibleWorlds++;else refusedWorlds++;
  }
  assert.ok(possibleWorlds&&refusedWorlds,"both partition outcomes reachable");
  assert.deepEqual(partialBalloonFrames(inset,anchor,sourceArea,[{x:NaN,y:0,w:1,h:1}]),[]);
  assert.deepEqual(partialBalloonFrames(inset,anchor,sourceArea,Array(129).fill(obstacles[0])),[]);

  // Reviewer counterexample: imported finite off-page/oversized bubble. The
  // unplaced inset extends beyond the scaled full reservation of each peer.
  // A partial must never escape that reservation, even if its own clear test
  // passes. The old implementation chose overlapping partial frames here.
  const makeOversized=(id,x)=>({id,cls:"text_bubble",shape:"rect",x,y:40,w:40,h:20,
    bubble:{x:-160,y:0,w:620,h:360},text:"READ EACH WORD IN THE BOX",
    style:{...defaultStyle(24),autoFit:true}});
  const oversizedA=makeOversized("oversized-a",20),oversizedB=makeOversized("oversized-b",230);
  function oversizedWitness(implementation, requireRefusal=true) {
    const previous=uniformMetrics;uniformMetrics=true;
    try {
      const out=[];
      for(const regions of [[oversizedA,oversizedB],[oversizedB,oversizedA]]) {
        const p={width:300,height:300,regions};
        const left=implementation(oversizedA,24,p),right=implementation(oversizedB,24,p);
        if(requireRefusal){
          assert.deepEqual(left,legacyLayout(oversizedA),"scaled full reservation must refuse partial");
          assert.deepEqual(right,legacyLayout(oversizedB),"scaled full reservation must refuse partial");
        }
        out.push([left,right]);
      }
      assert.deepEqual(out[0],out[1],"oversized refusal/order witness");
      return out[0];
    } finally {uniformMetrics=previous;}
  }
  oversizedWitness(computeLayout);
  // Exact IEEE-754 counterexample from independent review of a4fad3b.
  // The raw inset is page-contained, but distinct widths cancel differently.
  const fractional={id:"fractional",cls:"text_bubble",shape:"rect",x:1,y:30,w:8,h:8,
    bubble:{x:-9.9,y:0,w:120,h:150},text:"ABC DEF",style:{...defaultStyle(24),autoFit:true}};
  const obstacle={id:"fractional-keep",cls:"text_free",shape:"rect",x:20.1,y:0,w:100,h:150,
    text:"",style:{...defaultStyle(24),keep:true}};
  function fractionalWitness(implementation, requireRefusal=true){
    const previous=uniformMetrics;uniformMetrics=true;
    try{
      const result=[];
      for(const regions of [[fractional,obstacle],[obstacle,fractional]]){
        const page={width:300,height:300,regions};
        const actual=implementation(fractional,24,page);
        if(requireRefusal) assert.deepEqual(actual,legacyLayout(fractional),"fractional placed escape must refuse");
        result.push(actual);
      }
      assert.deepEqual(result[0],result[1],"fractional refusal/order witness");
      return result[0];
    }finally{uniformMetrics=previous;}
  }
  fractionalWitness(computeLayout);
  // Independent containment oracle over finite integer full frames: only an
  // entirely in-page rectangle can keep both unit scale and raw center.
  // On this integer domain unchanged placement agrees with page containment.
  // Fractional bounds additionally need exact placed-edge admission.
  let placementWorlds=0,placementSafe=0,placementRefused=0;
  for(const w of [40,100,300,520])for(const h of [40,100,300,520])
  for(const x of [-110,-1,0,20,260,300])for(const y of [-110,-1,0,20,260,300]){
    const raw={x,y,w,h,cls:"text_bubble",shape:"rect",rot:0};
    const p=pageTranslationPlacement(raw,{width:300,height:300});
    const unchanged=!!p&&p.scale===1&&p.x===x+w/2&&p.y===y+h/2;
    const inside=x>=0&&y>=0&&x+w<=300&&y+h<=300;
    assert.equal(unchanged,inside,"unchanged placement equivalent to raw page containment");
    placementWorlds++;if(inside)placementSafe++;else placementRefused++;
  }
  assert.ok(placementSafe&&placementRefused,"scaled/clamped and unchanged placements reachable");

  // Mutate actual reservation admission and free-area fallback, not the oracle.
  const renderUrl = new URL("../../src/render.js", import.meta.url);
  const lf = source => source.replaceAll("\r\n", "\n");
  const renderSource = lf(readFileSync(renderUrl, "utf8"));
  const sourceVariants = new Map([["LF", renderSource], ["CRLF", renderSource.replaceAll("\n", "\r\n")]]);
  assert.notEqual(sourceVariants.get("LF"), sourceVariants.get("CRLF"));
  assert.equal(lf(sourceVariants.get("CRLF")), renderSource);
  async function mutant(source, form, old, replacement) {
    const canonical = lf(source);
    assert.equal(canonical.split(old).length, 2, "mutation is non-vacuous and unique");
    const code = canonical.replace(old, replacement).replace(
      /from "(\.\/[^"]+)"/g, (_, specifier) => `from "${new URL(specifier, renderUrl)}"`);
    return await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}#${form}`);
  }
  const potentialTarget = `if (possible && !add(placedFrameBounds(other, possible,
        pageTranslationPlacement(layoutFrameRegion(other, { frame: possible }), page)))) return null;`;
  assert.equal(sourceVariants.get("CRLF").includes(potentialTarget), false,
    "negative control: raw LF-only multiline matching misses CRLF");
  const scaleGuard = `if (!outer || outer.scale !== 1 ||
        outer.x !== frame.x + frame.w / 2 || outer.y !== frame.y + frame.h / 2) return baseline;`;
  const exactGuard = `return finiteFrame(actual) && actual.x >= reserved.x && actual.y >= reserved.y &&
          actual.x + actual.w <= reserved.x + reserved.w && actual.y + actual.h <= reserved.y + reserved.h &&
          expansionClear(region, box, page, reservations);`;
  const mutations = [
    ["return finiteFrame(candidate) && reservations.every(box => !overlaps(candidate, box));",
      "return finiteFrame(candidate);", changed=>comparePage(changed.computeLayout,[strip,shared],sharedBoxes)],
    ["if (!add(regionBounds(other))) return null;", "", changed=>comparePage(changed.computeLayout,[strip,kept],keptBoxes)],
    ["if (!add(placedFrameBounds(other, regionSize(other), pageTranslationPlacement(other, page)))) return null;",
      "", changed=>comparePage(changed.computeLayout,[strip,pinned],pinnedBoxes)],
    ["if (parts.some(part => !add(placedFrameBounds(other, part, part.placement)))) return null;",
      "", changed=>comparePage(changed.computeLayout,[strip,remote],titleBoxes,new Map([[remote,title]]))],
    [potentialTarget,"",changed=>comparePage(changed.computeLayout,[a,b],[rect(b.x,b.y,b.w,b.h),safeFrame(b)],undefined,false,a)],
    ["if (!fullClear && page) {","if (false && page) {",changed=>{
      const v=changed.computeLayout(strip,24,pageFor([strip,edge]));
      assert.ok(v.frame&&v.size>legacy.size,"partial improvement");
    }],
    ["cx: region.bubble.x + region.bubble.w / 2 - (candidateFrame.x + candidateFrame.w / 2),",
      "cx: 0,",changed=>comparePage(changed.computeLayout,[offsetRegion,side],sideBoxes,undefined,false,offsetRegion)],
    [exactGuard,
      "return expansionClear(region, box, page, reservations);",changed=>fractionalWitness(changed.computeLayout)],
    ["if (!overlaps(box, obstacle)) { next.push(box); continue; }",
      "if (true) { next.push(box); continue; }",changed=>{
        assert.ok(changed.partialBalloonFrames(inset,anchor,sourceArea,[obstacles[8]]).length===0,"partition rejects full obstacle");
      }],
  ];
  for(const [form,source] of sourceVariants)for(const [old,replacement,witness] of mutations){
    const changed=await mutant(source,form,old,replacement);
    assert.throws(()=>witness(changed),assert.AssertionError,"mutant must fail an actual contract");
    if(old.startsWith("return finiteFrame(actual) && actual.x")) {
      const candidate=fractionalWitness(changed.computeLayout,false);
      assert.ok(candidate.frame&&candidate.size===9,"fractional mutant actually expands");
      // Independently frozen exact placed edges (not a tolerance/pixel claim).
      const page={width:300,height:300};
      const partialPlacement=pageTranslationPlacement({...fractional,...candidate.frame},page);
      const fullFrame=safeFrame(fractional);
      const fullPlacement=pageTranslationPlacement({...fractional,...fullFrame},page);
      const left=partialPlacement.x-partialPlacement.scale*candidate.frame.w/2;
      const full=fullPlacement.x-fullPlacement.scale*fullFrame.w/2;
      assert.equal(left,0.09999999999999964);
      assert.equal(full,0.10000000000000142);
      assert.ok(left<full,"fractional mutant escapes exact placed reservation");
    }
  }
  // Exact bounds guard independently blocks the old scaled escape. The
  // previous scale-only mutation is now covered by this positive control,
  // and combined removal must still reproduce the original bad behavior.
  for(const [form,source] of sourceVariants){
    const scaleOnly=await mutant(source,form+"-scale-only",scaleGuard,"");
    oversizedWitness(scaleOnly.computeLayout);
    const canonical=lf(source);
    assert.equal(canonical.split(exactGuard).length,2);
    const both=await mutant(canonical.replace(exactGuard,"return expansionClear(region, box, page, reservations);"),
      form+"-both",scaleGuard,"");
    assert.throws(()=>oversizedWitness(both.computeLayout),assert.AssertionError);
    const [left,right]=oversizedWitness(both.computeLayout,false);
    assert.ok(left.frame&&right.frame&&cellConflict(left.frame,right.frame),"guard removal reproduces actual overlapping partials");
    assert.ok(left.size>legacyLayout(oversizedA).size&&right.size>legacyLayout(oversizedB).size,"collision witness has actual expansion");
  }
  console.log(`PASS: ${pageWorlds} reservation worlds (${admitted} full, ${partial} partial, ${blocked} refused); ${partitionWorlds} independent partition worlds (${possibleWorlds} feasible/${refusedWorlds} refused), ${placementWorlds} placement worlds (${placementSafe} unchanged/${placementRefused} refused); ${mutations.length} single-site mutants and one combined guard mutant x LF/CRLF; scale-only defense-in-depth control.`);
  console.log(`PASS: ${cases} balloon layout cases (${expanded} expanded; font sizes ` +
    `${[...sizes].sort((a, b) => a - b).join(", ")} px), legacy parity, frame/contour oracles, ` +
    "readable-size controls and negative controls rejected.");
} finally {
  if (prior) Object.defineProperty(globalThis, "document", prior);
  else delete globalThis.document;
}
