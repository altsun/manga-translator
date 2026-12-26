import assert from "node:assert/strict";
import test from "node:test";
import { defaultStyle } from "../src/regions.js";
import { computeLayout, layoutFrameRegion, renderPage } from "../src/render.js";

const widths = new Map([["m", 0.9], ["w", 0.85], ["i", 0.3], ["l", 0.35], [" ", 0.28],
  ["\u0301", 0], ["\u0300", 0], ["\u0303", 0], ["\u0323", 0]]);
const measure = {
  font: "",
  measureText(text) {
    const size = Number(this.font.match(/(\d+)px/)[1]);
    return { width: [...text].reduce((sum, char) => sum + (widths.get(char) ?? 0.56), 0) * size };
  },
};

const trace = [];
function context(canvas) {
  let sample;
  return {
    canvas, font: "", measureText: measure.measureText,
    createImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData(pixel) { pixel.data[3] = 255; sample = pixel; },
    getImageData() { return sample ?? { data: new Uint8ClampedArray(4) }; },
    clearRect() { sample = undefined; },
    drawImage() {},
    save() { trace.push(["save"]); }, restore() { trace.push(["restore"]); },
    translate(x, y) { trace.push(["translate", x, y]); }, rotate() {},
    beginPath() {}, rect(x, y, w, h) { trace.push(["rect", x, y, w, h]); },
    clip() { trace.push(["clip"]); }, fillText(line, x, y) { trace.push(["text", line, x, y]); },
    strokeText() {}, fillRect() {}, isContextLost: () => false,
  };
}
const prior = Object.getOwnPropertyDescriptor(globalThis, "document");
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: {
    createElement() {
      const canvas = { width: 0, height: 0 };
      canvas.getContext = () => context(canvas);
      return canvas;
    },
  },
});
test.after(() => {
  if (prior) Object.defineProperty(globalThis, "document", prior);
  else delete globalThis.document;
});

const tallNarrow = {
  cls: "text_bubble", shape: "rect", x: 751, y: 182, w: 78, h: 110,
  bubble: { x: 746, y: 143, w: 84, h: 180 },
  text: "CẬU ĐI VỚI TÔI MỘT LÁT ĐƯỢC KHÔNG?",
  style: { ...defaultStyle(24), autoFit: true },
};
const shortTopStrip = {
  cls: "text_bubble", shape: "rect", x: 1251, y: 106, w: 88, h: 32,
  bubble: { x: 1247, y: 28, w: 91, h: 188 },
  text: "TÊN TEN!!",
  style: { ...defaultStyle(24), autoFit: true },
};

test("a long translation grows into the tall bubble instead of shrinking to 13px", () => {
  const before = JSON.stringify(tallNarrow);
  const layout = computeLayout(tallNarrow, 24);
  assert.equal(JSON.stringify(tallNarrow), before, "layout never mutates the stored region");
  assert.equal(layout.size, 18);
  assert.equal(layout.overflow, undefined);
  assert.deepEqual(layout.frame, { x: 753, y: 157, w: 70, h: 152 });
  assert.deepEqual(layout.lines, ["CẬU ĐI", "VỚI TÔI", "MỘT LÁT", "ĐƯỢC", "KHÔNG?"]);
  assert.equal(layout.lineWidths.length, 5);
  assert.ok(layout.lineWidths.every((width) => width <= layout.frame.w - 4),
    "expanded contour lines still follow the safe curve inside the frame");
});

test("a short strip at the top of a balloon uses the curved contour and reaches the preferred size", () => {
  const before = JSON.stringify(shortTopStrip);
  const layout = computeLayout(shortTopStrip, 24);
  assert.equal(JSON.stringify(shortTopStrip), before);
  assert.equal(layout.size, 24);
  assert.deepEqual(layout.lines, ["TÊN", "TEN!!"]);
  assert.deepEqual(layout.frame, { x: 1254, y: 43, w: 77, h: 158 });
  assert.equal(layout.lineWidths.length, 2);
  assert.ok(layout.lineWidths.every((width) => width > 60 && width < 77));
  assert.equal(layout.overflow, undefined);
});

test("readable text and ineligible regions keep the legacy layout and frame", () => {
  const readable = {
    cls: "text_bubble", shape: "rect", x: 20, y: 20, w: 240, h: 160,
    bubble: { x: 10, y: 10, w: 260, h: 180 }, text: "Chào cậu.",
    style: { ...defaultStyle(24), autoFit: true },
  };
  assert.equal(computeLayout(readable, 24).size, 24);
  assert.equal(Object.hasOwn(computeLayout(readable, 24), "frame"), false);
  for (const overrides of [
    { style: { ...defaultStyle(24), autoFit: false } },
    { style: { ...defaultStyle(24), autoFit: true, keep: true } },
    { style: { ...defaultStyle(24), autoFit: true, outline: true } },
    { style: { ...defaultStyle(24), autoFit: true, manualStyleKeys: ["size"] } },
    { style: { ...defaultStyle(24), autoFit: true, align: "left" } },
    { translationPosition: { x: 1295, y: 122 } },
    { bubble: { x: 1500, y: 28, w: 91, h: 188 } },
  ]) {
    const region = { ...shortTopStrip, ...overrides };
    const layout = computeLayout(region, 24);
    assert.equal(Object.hasOwn(layout, "frame"), false);
    assert.equal(layout.overflow, undefined);
  }
});

test("the frame is a display-only projection of the stored region", () => {
  const layout = computeLayout(tallNarrow, 24);
  const framed = layoutFrameRegion(tallNarrow, layout);
  assert.deepEqual({ x: framed.x, y: framed.y, w: framed.w, h: framed.h }, layout.frame);
  assert.deepEqual({ x: tallNarrow.x, y: tallNarrow.y, w: tallNarrow.w, h: tallNarrow.h },
    { x: 751, y: 182, w: 78, h: 110 });
  assert.equal(layoutFrameRegion(tallNarrow, {}), tallNarrow);
});

test("render clips and centres text on the expanded frame, not the source box", () => {
  trace.length = 0;
  const page = { width: 1600, height: 400 };
  renderPage(page, [shortTopStrip], { skipErase: true, preferredSize: 24 });
  assert.ok(trace.some((entry) => entry[0] === "translate" &&
    entry[1] === 1292.5 && entry[2] === 122), "translated text is centred in the bubble");
  assert.ok(trace.some((entry) => entry[0] === "rect" &&
    entry[1] === -38.5 && entry[2] === -79 && entry[3] === 77 && entry[4] === 158),
    "auto-fit clipping uses the expanded frame");
  assert.deepEqual(trace.filter((entry) => entry[0] === "text").map((entry) => entry[1]),
    ["TÊN", "TEN!!"]);

  trace.length = 0;
  renderPage(page, [tallNarrow], { skipErase: true, preferredSize: 24 });
  assert.ok(trace.some((entry) => entry[0] === "translate" &&
    entry[1] === 788 && entry[2] === 233));
  assert.ok(trace.some((entry) => entry[0] === "rect" &&
    entry[1] === -35 && entry[2] === -76 && entry[3] === 70 && entry[4] === 152));
  const drawn = trace.filter((entry) => entry[0] === "text");
  assert.equal(drawn.length, 5);
  assert.ok(drawn.every((entry) => entry[2] === 0), "centred lines stay on the frame centre axis");
  assert.ok(drawn.every((entry) => Math.abs(entry[3]) + 18 * 1.2 / 2 <= 152 / 2 + 0.01),
    "every line stays inside the expanded frame height");
});


test("actual Canvas entrypoint preserves separate source clips for shared detected bubble", () => {
  const a = { ...shortTopStrip, id: "shared-a" };
  const b = { ...a, id: "shared-b", y: 146, text: "TÊN TIN!!" };
  const before = JSON.stringify([a, b]);
  const page = { width: 1600, height: 400 };
  for (const regions of [[a, b], [b, a]]) {
    trace.length = 0;
    renderPage(page, regions, { skipErase: true, preferredSize: 24 });
    assert.deepEqual(trace.filter(e => e[0] === "translate"),
      regions.map(r => ["translate", 1295, r.y + 16]));
    assert.deepEqual(trace.filter(e => e[0] === "rect"),
      [["rect", -44, -16, 88, 32], ["rect", -44, -16, 88, 32]]);
    assert.equal(computeLayout(a, 24, { ...page, regions }).size, 13);
    assert.equal(computeLayout(b, 24, { ...page, regions }).size, 10);
  }
  assert.equal(JSON.stringify([a, b]), before);
});

test("disjoint balloons both retain expansion at the actual Canvas entrypoint", () => {
  const a = { ...shortTopStrip, id: "disjoint-a" };
  const b = { ...a, id: "disjoint-b", x: a.x - 300,
    bubble: { ...a.bubble, x: a.bubble.x - 300 } };
  trace.length = 0;
  renderPage({ width: 1600, height: 400 }, [a, b], { skipErase: true, preferredSize: 24 });
  assert.deepEqual(trace.filter(e => e[0] === "translate"),
    [["translate", 1292.5, 122], ["translate", 992.5, 122]]);
  assert.deepEqual(trace.filter(e => e[0] === "rect"),
    [["rect", -38.5, -79, 77, 158], ["rect", -38.5, -79, 77, 158]]);
});
