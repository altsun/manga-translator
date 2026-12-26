import assert from "node:assert/strict";
import { defaultStyle, fitText } from "../../src/regions.js";
import { balloonLayoutBox } from "../../src/reconstruct-cleanup.js";

const widths = new Map([["m", 0.9], ["w", 0.85], ["i", 0.3], ["l", 0.35], [" ", 0.28],
  ["\u0301", 0], ["\u0300", 0], ["\u0303", 0], ["\u0323", 0]]);
const metrics = () => ({
  font: "",
  measureText(text) {
    const size = Number(this.font.match(/(\d+)px/)[1]);
    const width = [...text].reduce((sum, char) => sum + (widths.get(char) ?? 0.56), 0) * size;
    return { width };
  },
});
const prior = Object.getOwnPropertyDescriptor(globalThis, "document");
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: { createElement: () => ({ getContext: metrics }) },
});
try {
  const { computeLayout } = await import("../../src/render.js");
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
      cx = 0;
      cy = 0;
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

  function validate(region, layoutOverride = null) {
    const layout = layoutOverride ?? computeLayout(region, PREFERRED);
    const legacy = legacyLayout(region);
    const expectedText = `${region.style.prefix || ""}${region.text || ""}${region.style.suffix || ""}`;
    if (layout.frame) {
      assert.deepEqual(layout.frame, safeFrame(region), "expanded frame is the inset bubble interior");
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
  console.log(`PASS: ${cases} balloon layout cases (${expanded} expanded; font sizes ` +
    `${[...sizes].sort((a, b) => a - b).join(", ")} px), legacy parity, frame/contour oracles, ` +
    "readable-size controls and negative controls rejected.");
} finally {
  if (prior) Object.defineProperty(globalThis, "document", prior);
  else delete globalThis.document;
}
