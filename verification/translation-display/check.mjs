globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import { withCanvasProbe } from "../canvas-probe-fixture.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitText, defaultStyle, enableCustomTextStyle, makeRegion } from "../../src/regions.js";
import { computeLayout, renderPage } from "../../src/render.js";
import { blendInpaintRegion } from "../../src/inpaint.js";
import { automaticMessage } from "../../src/automation.js";
import { keepOriginalEnabled } from "../../src/page-policy.js";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

const source = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
const code = source.slice(source.indexOf("let autoRunning = false;"),
  source.indexOf("/* ---------------- Hàng đợi tự động nhiều trang"));
assert.match(code, /async function runAuto/);
function runStatus(body, key, outcome, page = {}) {
  const events = [];
  const btnAuto = { disabled: false };
  let processed = 0;
  const run = new Function("activePage", "queueRunning", "state", "automaticMessage", "els",
    "autoProcessPage", "setStatus", "refreshIcons", "busy", "console", "syncPageKeepUI",
    "keepOriginalEnabled", body + "\nreturn runAuto;")(
    () => page, false, { pages: [page] }, automaticMessage, { btnAuto },
    async () => {
      processed++;
      if (!key) return { stage: "translate", status: "key" };
      if (outcome === "error") throw new Error("synthetic");
      if (outcome === "skipped") return { status: "partial", stage: "cleanup", skipped: 2 };
      if (outcome === "cleanup-error") return { status: "failed", stage: "cleanup" };
      return { status: outcome === "success" ? "done" : "empty" };
    },
    (...args) => events.push(args), () => {}, false, { error() {} }, () => {}, keepOriginalEnabled,
  );
  return run().then(() => ({ last: events.at(-1), disabled: btnAuto.disabled, processed }));
}
for (const key of [false, true]) {
  for (const outcome of ["success", "no-regions", "error"]) {
    const { last, disabled } = await runStatus(code, key, outcome);
    assert.equal(Boolean(last[1]), false);
    assert.equal(Boolean(last[2]), key && outcome === "success");
    assert.equal(disabled, false);
  }
}
for (const outcome of ["skipped", "cleanup-error"]) {
  const { last, disabled } = await runStatus(code, true, outcome);
  assert.equal(Boolean(last[1]), false);
  assert.equal(Boolean(last[2]), false);
  assert.equal(disabled, false);
  assert.match(last[0], outcome === "skipped" ? /2 vùng khó tách chữ/ : /chưa xoá được chữ/);
}
{
  const { last, processed, disabled } = await runStatus(code, false, "success", { keepOriginal: true });
  assert.equal(processed, 0, "single-page automation never runs on a kept page");
  assert.equal(Boolean(last[1]), false);
  assert.equal(Boolean(last[2]), false);
  assert.equal(disabled, false);
  assert.match(last[0], /giữ nguyên/);
}
const bad = code.replace("automaticMessage(result), false,", "automaticMessage(result), true,");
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
globalThis.document = { createElement: () => ({ getContext: () => withCanvasProbe(fakeContext()) }) };

const entries = ["Hi", "Chào cậu", "A MỘTTỪDÀIKHÔNGCÓDẤUCÁCH", "Một\nhai"];
let states = 0;
for (const preferred of [12, 24, 36]) for (const width of [8, 24, 48, 120, 240])
  for (const height of [8, 24, 30, 60, 160]) for (const text of entries) {
    const ctx = fakeContext();
    const style = defaultStyle(preferred);
    const out = fitText(ctx, text, width, height, style);
    assert.ok(out.size >= 7 && out.size <= preferred);
    const restored = out.lines.map((line) => line.endsWith("-") ? line.slice(0, -1) : line)
      .join("").replace(/\s/g, "");
    assert.equal(restored, text.replace(/\s/g, ""));
    assert.ok(out.lines.every((line) => !line.includes("-") || line.endsWith("-")));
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
console.log(`${states} layout cases, 8 terminal states, 1 historical spinner mutant, and clipping traces passed.`);

const warningCode = source.slice(source.indexOf("function syncOverflowWarning("),
  source.indexOf("/* ---------------- Overlay interaction"));
function warningFixture(body, projected = false, kept = false) {
  const r = { text: "Hi", style: { autoFit: true }, width: 3, glyphWidth: 1 };
  const field = { value: "Hi", selectionStart: 1, selectionEnd: 1 };
  let message = "";
  let writes = 0;
  const notice = {
    get textContent() { return message; },
    set textContent(value) { message = value; writes++; },
  };
  const pane = {
    querySelector(selector) { return selector === "#fldOverflow" ? notice : field; },
    set innerHTML(_) { throw new Error("Warning must not replace the focused input"); },
  };
  const page = { regions: [r], keepOriginal: kept };
  const sync = new Function("activeRegion", "els", "activePage", "keepOriginalEnabled",
    "globalTextStyle", "tableTitleLayouts", "computeLayout", body + "\nreturn syncOverflowWarning;")(
    () => r, { fields: pane }, () => page, keepOriginalEnabled, () => ({ size: 24 }),
    () => projected ? new Map([[r, { layout: { overflow: false } }]]) : new Map(),
    (item) => ({ overflow: item.text.length * item.glyphWidth > item.width }),
  );
  return { r, sync, field, pane, notice, writes: () => writes };
}
let warningStates = 0;
for (const text of ["", "Hi", "Too long"]) for (const width of [1, 3, 20])
  for (const glyphWidth of [1, 2]) for (const autoFit of [false, true]) {
    const w = warningFixture(warningCode);
    // Drive edits both ways so regressions that fail to clear the notice are visible.
    for (const value of ["Too long", text, ""]) {
      Object.assign(w.r, { text: value, width, glyphWidth });
      w.r.style.autoFit = autoFit;
      w.sync();
      const expected = !!value && autoFit && value.length * glyphWidth > width;
      assert.equal(Boolean(w.notice.textContent), expected);
      assert.equal(w.pane.querySelector("#fldText"), w.field);
      assert.equal(w.field.selectionStart, 1);
      const writes = w.writes();
      w.sync();
      assert.equal(w.writes(), writes);
      warningStates++;
    }
  }
for (const projected of [true, false]) for (const kept of [true, false]) {
  const fixture = warningFixture(warningCode, projected, kept);
  fixture.r.text = "Long title";
  fixture.sync();
  assert.equal(Boolean(fixture.notice.textContent), !projected && !kept,
    "the warning follows the effective projected title frame");
}
const stale = warningFixture(warningCode.replace('if (notice.textContent !== message)', 'if (message)'));
stale.r.text = "Too long";
stale.sync();
assert.ok(stale.notice.textContent);
stale.r.text = "";
stale.sync();
assert.ok(stale.notice.textContent, "Negative control demonstrates the stale notice");

const overlay = source.slice(source.indexOf("function renderOverlay("), source.indexOf("function syncOverflowWarning("));
assert.match(overlay, /syncOverflowWarning\(activeRegion\(\), titles\);/);
for (const [start, end] of [['on("#fldText"', 'on("#fldSource"'], ['const refresh = debounce', '/* ----------------']]) {
  const startIndex = source.indexOf(start);
  assert.ok(startIndex >= 0);
  assert.match(source.slice(startIndex, source.indexOf(end, startIndex + start.length)), /renderOverlay\(\)/);
}
assert.match(source, /<textarea id="fldText" aria-describedby="fldOverflow"/);
console.log(`${warningStates} overflow-notice transitions, wiring checks, and one stale-notice mutant passed.`);

let promotions = 0;
for (const local of [7, 18, 86]) for (const shared of [12, 24, 36, undefined]) {
  for (const autoFit of [false, true]) for (const custom of [false, true]) {
    const r = makeRegion({ box: { x: 0, y: 0, w: 200, h: 100 }, text: "Hi", style: { ...defaultStyle(local), size: local, autoFit } });
    r.custom = custom;
    const expected = !custom && autoFit && shared !== undefined ? shared : local;
    const before = computeLayout(r, shared);
    enableCustomTextStyle(r, shared);
    r.style.color = "#884422";
    const after = computeLayout(r, shared);
    assert.equal(r.style.size, expected);
    assert.deepEqual(after, before);
    assert.equal(r.custom, true);
    promotions++;
  }
}
const uncopied = { ...plain, custom: true, style: { ...plain.style, size: 86 } };
assert.notEqual(computeLayout(uncopied, 24).size, computeLayout(plain, 24).size);
assert.equal((source.match(/enableCustomTextStyle\(\w+, globalTextStyle\(\)\.size\)/g) || []).length, 3);
console.log(`${promotions} custom-style transitions and one stale-cap mutant passed.`);

// Finite oracle: a non-hyphenated word is indivisible at every width. When a
// hyphenated compound is wider than the box, its only allowed break is after
// an existing hyphen; each half may overflow rather than being cut between letters.
const fixedMetrics = { ...defaultStyle(12), autoFit: false };
const glyphs = ["a", "Đ"];
function assertHyphenBoundary(wrap, left, dash, right, safeWidth) {
  const compound = left + dash + right;
  const out = wrap(compound, safeWidth).lines;
  assert.deepEqual(out, [left + dash, right]);
}
const bound = (text, width) => fitText(fakeContext(), text, width + 4, 200, fixedMetrics);
let hyphenStates = 0;
let intactNextLineStates = 0;
for (const l of glyphs) for (const r of glyphs) for (const dash of ["-", "‐"]) {
  for (let leftCount = 1; leftCount <= 6; leftCount++) for (let rightCount = 1; rightCount <= 6; rightCount++) {
    const left = l.repeat(leftCount);
    const right = r.repeat(rightCount);
    const compound = left + dash + right;
    for (const cells of [compound.length, compound.length + 1]) {
      assert.deepEqual(bound(`x ${compound}`, cells * 6).lines, ["x", compound]);
      intactNextLineStates++;
    }
    for (let cells = 1; cells <= 13; cells++) {
      const whole = left + dash + right;
      const out = bound(whole, cells * 6).lines;
      if (whole.length <= cells) assert.deepEqual(out, [whole]);
      else {
        assertHyphenBoundary(bound, left, dash, right, cells * 6);
        assert.ok(out.every((line) => !line.startsWith(dash)));
      }
      hyphenStates++;
    }
  }
}
assert.throws(() => assertHyphenBoundary((text, width) => {
  const cells = width / 6;
  const lines = [];
  for (let i = 0; i < text.length; i += cells) lines.push(text.slice(i, i + cells));
  return { lines };
}, "cream", "-", "pie.", 48), { name: "AssertionError" });

const wrappingSource = readFileSync(new URL("../../src/regions.js", import.meta.url), "utf8");
const wrapCode = wrappingSource.slice(wrappingSource.indexOf("const COMPOUND_BREAK"), wrappingSource.indexOf("// Tôn trọng ký tự"))
  .replaceAll("\r\n", "\n");
const intactGuard = [
  "    if (fits(tok)) {",
  "      const destination = line ? lines.length + 1 : lines.length;",
  "      if (ctx.measureText(tok).width <= widthAt(destination)) {",
  "        place(tok);",
  "        continue;",
  "      }",
  "    }",
  "",
].join(String.fromCharCode(10));
const mutant = wrapCode.replace(intactGuard, "");
assert.notEqual(mutant, wrapCode);
const mutantWrap = new Function(mutant.replaceAll("export function ", "function ")
  .replaceAll("export const ", "const ") + "\nreturn wrapText;")();
const badCtx = fakeContext();
badCtx.font = "700 12px sans-serif";
assert.notDeepEqual(mutantWrap(badCtx, ["Bánh", " ", "cream-pie."], 66), ["Bánh", "cream-pie."]);

// Fixed-size layout always keeps every non-hyphenated token intact. Auto-fit
// may insert a line-final hyphen only after shrinking would cross the readable
// ratio; short tokens remain whole and the original characters are restored.
const properNames = ["YATSUHASHI", "YATSUHASHI.", "Nguyễn", "MIYAKO!", "O'Neil"];
let wholeNameStates = 0;
for (const name of properNames) for (const cells of [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20]) {
  assert.deepEqual(bound(name, cells * 6).lines, [name]);
  wholeNameStates++;
}
const screenshotPhrases = [
  "TÔI LÀ YATSUHASHI MIYAKO",
  "VẬY THÌ, ĐẠI DIỆN LỚP 2 SẼ LÀ YATSUHASHI.",
];
let phraseStates = 0;
for (const preferred of [12, 18, 24]) for (const width of [40, 48, 56, 64, 72, 88])
  for (const height of [64, 120]) for (const phrase of screenshotPhrases) {
    const ctx = fakeContext();
    const out = fitText(ctx, phrase, width, height, defaultStyle(preferred));
    const restored = out.lines.map((line) => line.endsWith("-") ? line.slice(0, -1) : line)
      .join("").replace(/\s+/g, "");
    assert.equal(restored, phrase.replace(/\s+/g, ""));
    assert.ok(out.lines.every((line) => !line.includes("-") || line.endsWith("-")));
    const inserted = out.lines.some((line) => line.endsWith("-"));
    if (inserted) {
      const safeW = Math.max(8, width - 4);
      const longTokens = phrase.split(/\s+/).filter((token) => [...token].length >= 8);
      assert.ok(longTokens.some((token) => ctx.measureText(token).width > safeW),
        "a hyphen was inserted even though every long token fits whole");
    }
    for (const token of phrase.split(/\s+/)) {
      if ([...token].length < 8) {
        assert.ok(out.lines.some((line) => line.split(/\s+/).includes(token)),
          `short token was broken across lines: ${token}`);
      } else if (!out.lines.some((line) => line.split(/\s+/).includes(token))) {
        assert.ok(inserted, `long token disappeared without a hyphenated boundary: ${token}`);
      }
    }
    if (!out.overflow) {
      const safeW = Math.max(8, width - 4);
      assert.ok(out.lines.every((line) => ctx.measureText(line).width <= safeW + 0.5));
    }
    phraseStates++;
  }

const drawnLines = [];
globalThis.document = { createElement: () => ({ getContext: () => withCanvasProbe({
  ...fakeContext(), fillText(text) { drawnLines.push(text); },
}) }) };
const hyphenated = makeRegion({
  box: { x: 0, y: 0, w: 52, h: 64 }, text: "Bánh cream-pie.", style: fixedMetrics,
});
assert.deepEqual(computeLayout(hyphenated, 12).lines, ["Bánh", "cream-", "pie."]);
renderPage({ width: 100, height: 80 }, [hyphenated], { skipErase: true, preferredSize: 12 });
assert.deepEqual(drawnLines, ["Bánh", "cream-", "pie."]);
console.log(`${hyphenStates} hyphen layout cases, ${intactNextLineStates} intact next-line cases, ` +
  `${wholeNameStates} fixed-size whole-name cases, ${phraseStates} auto-fit phrase cases, ` +
  "two negative controls, and preview/canvas parity passed.");
