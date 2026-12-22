import assert from "node:assert/strict";
import test from "node:test";
import { defaultStyle, fitText } from "../src/regions.js";
import { balloonLayoutBox } from "../src/reconstruct-cleanup.js";

const metrics = () => ({
  font: "",
  measureText(text) {
    return { width: [...text].length * Number(this.font.match(/(\d+)px/)[1]) / 2 };
  },
});

const prior = Object.getOwnPropertyDescriptor(globalThis, "document");
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: { createElement: () => ({ getContext: metrics }) },
});
const { computeLayout } = await import("../src/render.js");

function tearDown() {
  if (prior) Object.defineProperty(globalThis, "document", prior);
  else delete globalThis.document;
}
test.after(tearDown);

function balloon(overrides = {}) {
  return {
    cls: "text_bubble", shape: "rect", x: 20, y: 20, w: 120, h: 100,
    bubble: { x: 10, y: 10, w: 140, h: 120 },
    text: "A long piece of dialogue wraps to the curved balloon edge",
    style: { ...defaultStyle(24), autoFit: true },
    ...overrides,
  };
}

test("balloon contour narrows edge lines while keeping center lines broader", () => {
  const out = computeLayout(balloon(), 24);
  assert.equal(out.overflow, undefined);
  assert.ok(out.lineWidths.length >= 3);
  const middle = out.lineWidths[Math.floor(out.lineWidths.length / 2)];
  assert.ok(out.lineWidths[0] < middle, "top line follows the narrower ellipse chord");
  assert.ok(out.lineWidths.at(-1) < middle, "bottom line follows the narrower ellipse chord");
  for (const [index, line] of out.lines.entries()) {
    assert.ok(metrics().measureText.call({
      font: `${out.size}px sans-serif`,
    }, line).width <= out.lineWidths[index] + 0.5);
  }
  assert.equal(out.lines.join(" ").replace(/\s+/g, " "),
    balloon().text.replace(/\s+/g, " "));
});

test("non-eligible bubbles keep the existing rectangular layout", () => {
  for (const overrides of [
    { style: { ...defaultStyle(24), autoFit: true, align: "left" } },
    { style: { ...defaultStyle(24), autoFit: true, outline: true } },
    { rot: 5 },
    { bubble: { x: 10, y: 10, w: 140 } },
  ]) {
    const region = balloon(overrides);
    const width = region.w, height = region.h;
    const inset = balloonLayoutBox(region, width, height);
    const expected = fitText(metrics(), region.text, inset.w, inset.h, region.style);
    assert.deepEqual(computeLayout(region, 24), expected);
    assert.equal(Object.hasOwn(computeLayout(region, 24), "lineWidths"), false);
  }
});

test("manual font size, breaks and fixed-size text are preserved", () => {
  const region = balloon({
    text: "First line\nSecond line",
    style: { ...defaultStyle(21), autoFit: false },
  });
  const out = computeLayout(region, 24);
  assert.equal(out.size, 21);
  assert.deepEqual(out.lines, ["First line", "Second line"]);
  assert.equal(Object.hasOwn(out, "lineWidths"), false);
});
