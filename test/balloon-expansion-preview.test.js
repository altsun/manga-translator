import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { defaultStyle, pageTranslationPlacement, regionAngleDeg, regionSize } from "../src/regions.js";
import { computeLayout, layoutFrameRegion } from "../src/render.js";
import { keepOriginalEnabled } from "../src/page-policy.js";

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
  const node = translatedPreview(shortTopStrip, 1, page);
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
  const node = translatedPreview(tallNarrow, 0.5, page);
  assert.equal(node.args.w, 70);
  assert.equal(node.args.h, 152);
  assert.deepEqual(node.args.placement, { x: 788, y: 233, scale: 1 });
  const left = (node.args.placement.x - node.args.w / 2) * 0.5;
  const top = (node.args.placement.y - node.args.h / 2) * 0.5;
  assert.deepEqual([left, top], [node.args.layout.frame.x * 0.5, node.args.layout.frame.y * 0.5]);
});

test("a locally pinned translation keeps its stored frame and placement", () => {
  const pinned = { ...shortTopStrip, translationPosition: { x: 800, y: 200 } };
  const node = translatedPreview(pinned, 1, page);
  assert.equal(Object.hasOwn(node.args.layout, "frame"), false);
  assert.equal(node.args.w, 88);
  assert.equal(node.args.h, 32);
  assert.deepEqual(node.args.placement, { x: 800, y: 200, scale: 1 });
});
