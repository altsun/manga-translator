import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { canvasToBlob } from "../src/util.js";
import { brushCommitSource } from "../src/brush-surface.js";
import { uiText, uiTemplate, uiTextIn, uiTextCanonical, uiTemplateCanonical } from "../src/ui-locale.js";

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const handler = main.match(/^async function applyBrush\(\) \{[\s\S]*?^\}/m)?.[0];
assert.ok(handler, "missing applyBrush handler");
const outcomes = ["null", "empty", "jpeg", "throw", "no-mask", "model-error", "png"];

async function checkTrace(initial, trace, source = handler, detachOnEncode = false) {
  const original = new Blob(["original"]);
  const mask = { strokes: [{ size: 3, pts: [[2, 4]] }] };
  const snapshot = structuredClone(mask);
  const page = { id: "p", imageBlob: original, cleanBlob: initial, brushMask: mask };
  const images = trace.map((_, i) => new Blob([String(i)], { type: "image/png" }));
  const effects = [], bases = [];
  let status, step;
  const env = {
    uiText,
    uiTextIn,
    uiTemplate,

    uiTextCanonical,

    uiTemplateCanonical,
    state: { pages: [page] }, projectOpen: { active: false },
    activePage: () => page, keepOriginalEnabled: () => false, busy: false,
    setBusy: v => { env.busy = v; },
    setStatus: (msg, spinner, ok) => {
      status = { msg, spinner };
      if (ok) effects.push("success");
    },
    console: { error() {} },
    getCleanImage: async p => ({ img: p.cleanBlob }),
    getPageImage: async p => ({ img: p.imageBlob }),
    strokesToCanvas: p => p.brushMask,
    inpaintRaster: async (base, strokes) => {
      bases.push([base, strokes]);
      const mode = trace[step];
      if (mode === "model-error") throw new Error("model failed");
      if (mode === "no-mask") return null;
      return {
        toBlob(receive, type) {
          if (mode === "throw") throw new Error("encoder failed");
          const answers = {
            null: null, empty: new Blob([], { type }),
            jpeg: new Blob(["jpeg"], { type: "image/jpeg" }), png: images[step],
          };
          queueMicrotask(() => {
            if (detachOnEncode) env.state = { pages: [{ ...page }] };
            receive(answers[mode]);
          });
        },
      };
    },
    brushCommitSource,
    canvasToBlob,
    dropCleanImage: id => effects.push("drop:" + id),
    renderBrush: () => effects.push("brush"),
    renderResult: () => effects.push("result"),
    renderPages: () => effects.push("pages"),
    schedulePersist: () => effects.push("save"),
  };
  const apply = runInNewContext(`"use strict";\n${source}\napplyBrush`, env);
  // One stroke set, no new input. The first usable PNG is the unique commit point.
  const first = detachOnEncode ? -1 : trace.indexOf("png");
  for (step = 0; step < trace.length; step++) {
    await apply();
    const committed = first >= 0 && step >= first;
    assert.equal(page.cleanBlob, committed ? images[first] : initial, "raster identity");
    assert.equal(page.brushMask, committed ? null : mask, "stroke ownership");
    assert.deepEqual(mask, snapshot);
    assert.equal(env.busy, false);
    assert.ok(!status.spinner);
    assert.deepEqual(effects, committed ? ["drop:p", "brush", "result", "pages", "save", "success"] : [],
      "commit effects");
    assert.equal(bases.length, committed ? first + 1 : step + 1);
    assert.equal(bases.at(-1)[0], initial ?? original);
    assert.equal(bases.at(-1)[1], mask);
    if (!committed && trace[step] !== "no-mask") assert.match(status.msg, /^Lỗi xoá cọ:/);
  }
}

const prior = new Blob(["prior"], { type: "image/png" });
test("brush: a failed PNG must leave the previous raster and strokes available for retry", async () => {
  await checkTrace(prior, ["null", "png"]);
  await checkTrace(prior, [...Array(500).fill("throw"), "png"]);
});

test("brush: bounded refinement of the single-commit model for every three-attempt history", async () => {
  for (const initial of [prior, null]) {
    for (const a of outcomes) for (const b of outcomes) for (const c of outcomes) {
      await checkTrace(initial, [a, b, c]);
    }
  }
});

test("brush: the checker rejects a discarded raster and spurious persistence on failure", async () => {
  for (const [statement, message] of [
    ["page.cleanBlob = null;", "raster identity"],
    ["schedulePersist();", "commit effects"],
  ]) {
    const mutant = handler.replace("console.error(err);", statement);
    assert.notEqual(mutant, handler);
    await assert.rejects(checkTrace(prior, ["null"], mutant),
      err => err.code === "ERR_ASSERTION" && err.message.includes(message));
  }
});

test("brush: a late PNG cannot publish after replacing its project, even with a reused page ID", async () => {
  await checkTrace(prior, ["png"], handler, true);
  const mutant = handler.replace(
    /      if \(!canPublish\(\)\) throw new Error\([^\r\n]+\);\r?\n(?=      page\.cleanBlob)/,
    "",
  );
  assert.notEqual(mutant, handler);
  await assert.rejects(checkTrace(prior, ["png"], mutant, true),
    err => err.code === "ERR_ASSERTION" && err.message.includes("raster identity"));
});
