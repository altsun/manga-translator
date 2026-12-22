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
  const text = "Tiếng Việt có dấu: câu thoại vừa theo bong bóng.";

  function expectedChords(region, layout) {
    const { w } = balloonLayoutBox(region, region.w, region.h);
    const safeW = Math.max(8, w - 4);
    const insetX = Math.max(4, Math.round(region.bubble.w * 0.08));
    const insetY = Math.max(4, Math.round(region.bubble.h * 0.08));
    const rx = (Math.min(region.w, region.bubble.w) - 2 * insetX) / 2;
    const ry = (region.bubble.h - 2 * insetY) / 2;
    const cx = region.bubble.x + region.bubble.w / 2 - (region.x + region.w / 2);
    const cy = region.bubble.y + region.bubble.h / 2 - (region.y + region.h / 2);
    const count = layout.lines.length;
    const total = count * layout.lh;
    const frameH = region.h;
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
    const layout = layoutOverride ?? computeLayout(region, 24);
    if (!Array.isArray(layout.lineWidths)) {
      const inset = balloonLayoutBox(region, region.w, region.h);
      assert.deepEqual(layout, fitText(metrics(), text, inset.w, inset.h, region.style),
        "an infeasible contour falls back to the existing box layout");
      assert.equal(layout.overflow, undefined);
      return { ...layout, fallback: true };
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
    assert.equal(layout.lines.join(" ").replace(/\s+/g, " "), text.replace(/\s+/g, " "));
    const baseline = fitText(metrics(), text,
      balloonLayoutBox(region, region.w, region.h).w,
      balloonLayoutBox(region, region.w, region.h).h, region.style);
    assert.ok(layout.size <= baseline.size, "contour fitting never increases the required font size");
    return layout;
  }

  let cases = 0;
  const sizes = new Set();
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
        sizes.add(validate(region).size);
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
    { rot: 8 },
    { shape: "quad" },
    { style: { ...defaultStyle(24), autoFit: false } },
  ]) {
    const region = {
      cls: "text_bubble", shape: "rect", x: 20, y: 20, w: 120, h: 100,
      bubble: { x: 10, y: 10, w: 140, h: 120 }, text,
      style: { ...defaultStyle(24), autoFit: true }, ...overrides,
    };
    const layout = computeLayout(region, 24);
    assert.equal(Object.hasOwn(layout, "lineWidths"), false,
      "excluded styles keep the existing box layout");
    const inset = balloonLayoutBox(region, region.w, region.h);
    if (region.style.autoFit !== false) {
      assert.deepEqual(layout, fitText(metrics(), text, inset.w, inset.h, region.style));
    }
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
  cases++;
  const controlRegion = {
    cls: "text_bubble", shape: "rect", x: 20, y: 20, w: 120, h: 80,
    bubble: { x: 10, y: 10, w: 140, h: 120 }, text,
    style: { ...defaultStyle(24), autoFit: true },
  };
  const good = validate(controlRegion);
  const overwide = { ...good, lines: good.lines.map((line) => `${line}WWWW`) };
  assert.throws(() => validate(controlRegion, overwide), /no line exceeds its contour slice/,
    "overwide fabricated lines are rejected by the same validate path");
  console.log(`PASS: ${cases} balloon contour/admission cases; font sizes ${[...sizes].sort((a, b) => a - b).join(", ")} px; no clipped glyphs in synthetic glyph metrics; negative control rejected.`);
} finally {
  if (prior) Object.defineProperty(globalThis, "document", prior);
  else delete globalThis.document;
}
