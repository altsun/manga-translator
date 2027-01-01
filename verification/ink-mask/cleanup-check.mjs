import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext as vmRunWithLocale } from "node:vm";
import { cleanupCrop, chooseCleanup, fallbackEraseShape } from "../../src/cleanup-policy.js";
import { inkMaskRuns } from "../../src/ink-mask.js";
import { keepOriginalEnabled } from "../../src/page-policy.js";
import { pathShape } from "../../src/regions.js";
import { width, height, scene, scenes, score } from "./cleanup-scenes.mjs";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

// Source slices executed here call the UI locale helpers; expose them on the sandbox.
function runInNewContext(code, sandbox) {
  sandbox.uiTextIn = uiTextIn;
  sandbox.uiTextCanonical = uiTextCanonical;
  sandbox.uiTemplate = uiTemplate;
  sandbox.uiTemplateCanonical = uiTemplateCanonical;
  return vmRunWithLocale(code, sandbox);
}


// Exhaust every non-empty 3x3 binary glyph for each labelled scene. Capture
// the actual path, not just the row runs, so translation into page space counts.
function painted(fixture, fullBox = false) {
  const { source, region } = fixture;
  const crop = cleanupCrop(region, width, height);
  const rgba = new Uint8ClampedArray(crop.w * crop.h * 4);
  for (let row = 0; row < crop.h; row++) {
    const start = 4 * ((crop.y + row) * width + crop.x);
    rgba.set(source.subarray(start, start + 4 * crop.w), row * crop.w * 4);
  }
  const runs = inkMaskRuns(rgba, crop.w, crop.h, { focus: crop.focus, inpaintFringe: true });
  const choice = chooseCleanup(fullBox ? null : runs, fallbackEraseShape(region));
  const shape = choice.kind === "runs" ? { kind: "runs", ...crop, runs: choice.runs } : choice.shape;
  const after = source.slice();
  pathShape({
    beginPath() {},
    rect(x, y, w, h) {
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
        // Distinct marker reveals even white-on-white writes.
        after.set([255, 0, 255, 255], 4 * (j * width + i));
      }
    },
  }, shape);
  return score(fixture, after);
}

let cases = 0;
for (const name of scenes) {
  for (let bits = 1; bits < 512; bits++) {
    const glyph = [0, 1, 2].map(y => [0, 1, 2].map(x => bits & (1 << (3 * y + x)) ? "#" : ".").join(""));
    const fixture = scene(name, glyph);
    assert.deepEqual(painted(fixture), { residual: 0, spill: 0 }, name + " glyph " + bits);
    cases++;
  }
  const fixture = scene(name);
  assert.equal(fixture.ink.size, 17);
  assert.deepEqual(painted(fixture), { residual: 0, spill: 0 });
  assert.deepEqual(score(fixture, fixture.source), { residual: 17, spill: 0 });
  assert.ok(painted(fixture, true).spill > 0, "full-box control must overwrite protected pixels");
}
console.log(cases + " bounded glyph masks and three H goldens passed; no-op and full-box controls detected.");

// Run the production handler against isolated page/PNG fixtures. Enumerate
// the Cartesian product of permissions, translation state and late events.
const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
const handler = main.slice(main.indexOf("async function runInpaint("), main.indexOf("function undoInpaint("));
const png = () => new Blob(["fixture"], { type: "image/png" });
const flags = [false, true];
const faults = ["none", "edited", "replaced", "kept", "obsolete", "opening", "mixed", "project", "deleted", "pending", "no-target", "move", "toggle", "untranslated", "null", "empty", "jpeg", "throws", "decode"];
let schedules = 0, accepted = 0;
async function check(source, automatic, prior, agrees, translated, fault) {
  const old = prior ? png() : null, candidate = png(), newer = png();
  const brush = { strokes: [{ size: 16, pts: [[44, 12], [47, 14]] }] };
  const page = { cleanBlob: old, brushMask: brush, imageBlob: png(), regions: [
    { style: {}, text: translated ? "OK" : " " }, { style: { keep: true }, text: "" },
  ] };
  let prompts = 0, work = 0, saves = 0, encodes = 0, current = true;
  const env = {
    page, automatic, canPublish: () => current, projectOpen: { active: false }, state: { pages: [page] }, busy: false, bgMode: true, performance, keepOriginalEnabled,
    setBusy: value => { env.busy = value; }, setStatus() {}, console: { error() {} },
    confirm() { prompts++; return agrees; },
    getPageImage() {
      if (fault === "decode") throw Error("decode failed");
      return { img: {} };
    },
    inpaintImage() {
      work++;
      return { processed: fault === "no-target" ? 0 : 1, skipped: fault === "mixed" ? 1 : 0 };
    },
    async canvasToBlob() {
      encodes++;
      if (fault === "obsolete") current = false;
      if (fault === "opening") env.projectOpen.active = true;
      if (fault === "edited") page.cleanBlob = newer;
      if (fault === "replaced") page.imageBlob = png();
      if (fault === "kept") page.keepOriginal = true;
      if (fault === "project") env.state = { pages: [page] };
      if (fault === "deleted") env.state.pages = [];
      if (fault === "pending") page.pending = true;
      if (fault === "move") page.regions[0].x = 7;
      if (fault === "toggle") page.regions[0].style.keep = true;
      if (fault === "untranslated") page.regions[0].text = "";
      if (fault === "throws") throw Error("encoder failed");
      if (fault === "null") return null;
      if (fault === "empty") return new Blob([], { type: "image/png" });
      if (fault === "jpeg") return new Blob(["jpeg"], { type: "image/jpeg" });
      return candidate;
    },
    dropCleanImage() {}, schedulePersist() { saves++; },
  };
  const result = await runInNewContext(source + "\nrunInpaint(page, { automatic, canPublish })", env);
  const allowed = automatic ? !prior && translated : !prior || agrees;
  const publish = allowed && (fault === "none" || (!automatic && ["untranslated", "mixed", "obsolete"].includes(fault)));
  const expected = publish ? candidate : allowed && fault === "edited" ? newer : old;
  assert.equal(page.cleanBlob, expected, "cleanup must preserve protected raster");
  assert.equal(prompts, Number(!automatic && prior), "confirm only explicit replacement");
  assert.equal(work, Number(allowed && fault !== "decode"));
  assert.equal(saves, Number(publish));
  assert.equal(env.busy, false);
  if (fault === "mixed" && allowed) {
    assert.equal(result.processed, 1);
    assert.equal(result.skipped, 1);
    assert.equal(encodes, Number(!automatic), "auto must not encode partial results");
  } else if (fault === "no-target" && allowed) {
    assert.equal(result.processed, 0);
    assert.equal(result.skipped, 0);
  } else assert.equal(result?.processed === 1, publish);
  if (allowed && (["decode", "null", "empty", "jpeg", "throws"].includes(fault) ||
      (automatic && fault === "mixed"))) {
    fault = "none";
    const retry = await runInNewContext(source + "\nrunInpaint(page, { automatic, canPublish })", env);
    assert.equal(retry.processed, 1, "retry after transient failure");
    assert.equal(page.cleanBlob, candidate);
    assert.equal(env.busy, false);
  }
  assert.strictEqual(page.brushMask, brush, "first-pass cleanup retains unapplied brush strokes");
  assert.equal(JSON.stringify(page.brushMask), '{"strokes":[{"size":16,"pts":[[44,12],[47,14]]}]}',
    "first-pass cleanup never mutates queued brush coordinates");
  return publish;
}
for (const automatic of flags) for (const prior of flags) for (const agrees of flags)
  for (const translated of flags) for (const fault of faults) {
    if (await check(handler, automatic, prior, agrees, translated, fault)) accepted++;
    schedules++;
  }
assert.ok(accepted > 0 && accepted < schedules);
await assert.rejects(check(handler.replace("cleanBlob && !confirm", "false && !confirm"),
  false, true, false, true, "none"), /cleanup must preserve protected raster/);
await assert.rejects(check(handler.replace("page.cleanBlob === cleanBlob", "true"),
  true, false, false, true, "edited"), /cleanup must preserve protected raster/);
await assert.rejects(check(handler.replace("startMask === maskKey()", "true"),
  true, false, false, true, "move"), /cleanup must preserve protected raster/);
await assert.rejects(check(handler.replace("state.pages.includes(page)", "true"),
  true, false, false, true, "deleted"), /cleanup must preserve protected raster/);
await assert.rejects(check(handler.replace("automatic && skipped > 0", "false"),
  true, false, false, true, "mixed"), /cleanup must preserve protected raster/);
await assert.rejects(check(handler.replace("!projectOpen.active", "true"),
  true, false, false, true, "opening"), /cleanup must preserve protected raster/);
await assert.rejects(check(handler.replace("!autoCurrent || autoCurrent()", "true"),
  true, false, false, true, "obsolete"), /cleanup must preserve protected raster/);
console.log(schedules + " cleanup schedules passed (" + accepted + " publishes); seven publication mutants rejected.");
