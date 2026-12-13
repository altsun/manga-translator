import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitText, defaultStyle, makeRegion } from "../../src/regions.js";
import { computeLayout, renderPage } from "../../src/render.js";
import { blendInpaintRegion } from "../../src/inpaint.js";

const source = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
const code = source.slice(source.indexOf("let autoRunning = false;"),
  source.indexOf("/* ---------------- Hàng đợi tự động nhiều trang"));
assert.match(code, /async function runAuto/);
function runStatus(body, key, outcome) {
  const events = [];
  const btnAuto = { disabled: false };
  const run = new Function("activePage", "queueRunning", "state", "providerNeedsKey", "els",
    "autoProcessPage", "setStatus", "refreshIcons", "busy", "console", body + "\nreturn runAuto;")(
    () => ({}), false, { pages: [{}] }, () => !key, { btnAuto },
    async () => {
      if (outcome === "error") throw new Error("synthetic");
      return outcome === "success";
    },
    (...args) => events.push(args), () => {}, false, { error() {} },
  );
  return run().then(() => ({ last: events.at(-1), disabled: btnAuto.disabled }));
}
for (const key of [false, true]) {
  for (const outcome of ["success", "no-regions", "error"]) {
    const { last, disabled } = await runStatus(code, key, outcome);
    assert.equal(Boolean(last[1]), false);
    assert.equal(Boolean(last[2]), key && outcome === "success");
    assert.equal(disabled, false);
  }
}
const bad = code.replace("vùng nào.\", false, ok)", "vùng nào.\", ok)");
assert.notEqual(bad, code);
assert.equal((await runStatus(bad, true, "success")).last[1], true);

let draws = [];
function fakeContext() {
  return {
    font: "700 24px sans-serif",
    measureText(s) { return { width: Array.from(s).length * Number(this.font.match(/([0-9]+)px/)[1]) / 2 }; },
    drawImage() { draws.push("draw"); },
    beginPath() {}, rect() {}, clip() { draws.push("clip"); },
    translate() {}, rotate() {}, save() { draws.push("save"); }, restore() { draws.push("restore"); },
    fillText() { draws.push("text"); },
  };
}
globalThis.document = { createElement: () => ({ getContext: fakeContext }) };

const entries = ["Hi", "Chào cậu", "A MỘTTỪDÀIKHÔNGCÓDẤUCÁCH", "Một\nhai"];
let states = 0;
for (const preferred of [12, 24, 36]) for (const width of [8, 24, 48, 120, 240])
  for (const height of [8, 24, 30, 60, 160]) for (const text of entries) {
    const ctx = fakeContext();
    const style = defaultStyle(preferred);
    const out = fitText(ctx, text, width, height, style);
    assert.ok(out.size >= 7 && out.size <= preferred);
    assert.equal(out.lines.join("").replace(/\s/g, ""), text.replace(/\s/g, ""));
    if (!out.overflow) {
      assert.ok(out.total <= height + 1);
      assert.ok(out.lines.every(line => ctx.measureText(line).width <= Math.max(8, width - 4) + 0.5));
    }
    states++;
  }
const plain = makeRegion({ box: { x: 0, y: 0, w: 200, h: 100 }, text: "Hi", style: defaultStyle(60) });
assert.equal(computeLayout(plain, 24).size, 24);
assert.equal(computeLayout({ ...plain, custom: true }, 24).size, 60);
assert.equal(computeLayout({ ...plain, style: { ...plain.style, autoFit: false } }, 24).size, 60);
assert.equal(fitText(fakeContext(), "x abcdefghijklmnop", 24, 100, defaultStyle(12)).lines[0], "x");
draws = [];
renderPage({ width: 200, height: 100 }, [plain], { skipErase: true, preferredSize: 24 });
assert.deepEqual(draws, ["draw", "save", "clip", "text", "restore"]);
draws = [];
renderPage({ width: 200, height: 100 }, [{ ...plain, style: { ...plain.style, autoFit: false } }], { skipErase: true });
assert.deepEqual(draws, ["draw", "save", "text", "restore"]);
for (const preserve of [false, true]) {
  draws = [];
  blendInpaintRegion(fakeContext(), {}, { x: 0, y: 0 },
    { kind: "rect", x: 3, y: 3, w: 7, h: 7 }, preserve);
  assert.deepEqual(draws, preserve ? ["save", "clip", "draw", "restore"] : ["draw"]);
}
console.log(`${states} layout cases, 6 terminal states, 1 historical spinner mutant, and clipping traces passed.`);
