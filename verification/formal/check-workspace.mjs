#!/usr/bin/env node
/**
 * Exhaustive finite-state models for the client-side project/import/image policies.
 * Specifications and implementation mapping are documented in SPEC.md next to this file.
 */
import assert from "node:assert/strict";
import { verifyTableTypography } from "./check-table-typography.mjs";
import { verifyPaperGhostPolicy } from "./check-paper-ghost.mjs";
import { verifyFringeCoveragePolicy } from "./check-fringe-coverage.mjs";
import { verifyAdaptiveInkPolicy } from "./check-adaptive-ink.mjs";
import { verifyInpaintTexturePolicy } from "./check-inpaint-texture.mjs";
import { verifyLineWrappingPolicy } from "./check-line-wrapping.mjs";
import "./check-page-reset.mjs";
import "./check-table-rows.mjs";
import { readFileSync } from "node:fs";
import {
  downsamplePreview,
  previewRasterSize,
  progressivePreviewSizes,
} from "../../src/preview-downsample.js";
import {
  autoUppercaseEnabled,
  effectiveTextTransform,
  isAllUppercase,
} from "../../src/text-case.js";
import { applyTransform, defaultStyle } from "../../src/regions.js";
import {
  chooseCleanup,
  cleanupCrop,
  detectedEraseEligible,
  fallbackEraseShape,
} from "../../src/cleanup-policy.js";
import { inkMaskRuns } from "../../src/ink-mask.js";
import {
  keepOriginalEnabled,
  normalizeKeepOriginal,
  pageAutomationEligible,
  pageMatchesFilter,
  pageRenderPolicy,
  pageStatus,
} from "../../src/page-policy.js";
import {
  inkRowBands,
  MIN_ROW_GAP,
  MIN_SPLIT_HEIGHT,
  rowSplitEligible,
  splitTextDetectionRows,
} from "../../src/detection-rows.js";
import {
  geminiBatches,
  geminiNumericOnly,
  geminiTargets,
  geminiVisualKeys,
  mergeGeminiResults,
  normalizeGeminiKeyedMap,
  parseGeminiEntry,
  translateGeminiTargets,
} from "../../src/gemini-batch.js";
import { buildGeminiParts, buildGeminiPrompt } from "../../src/gemini.js";
import {
  numberTokens,
  preserveTrailingNumber,
  trailingNumber,
} from "../../src/translation-text.js";

const key = (value) => JSON.stringify(value);
const clone = (value) => structuredClone(value);

function explore(initialStates, candidates, transition, check) {
  const queue = clone(initialStates);
  const seen = new Set(queue.map(key));
  const traces = new Map(queue.map((state) => [key(state), []]));
  let transitions = 0;
  for (let head = 0; head < queue.length; head++) {
    const state = queue[head];
    const trace = traces.get(key(state));
    for (const action of candidates(state)) {
      const { next, info } = transition(state, action);
      transitions++;
      try {
        check(state, action, next, info);
      } catch (error) {
        throw new Error(`Invariant failed after ${key(action)}\nTrace: ${key([...trace, action])}`, { cause: error });
      }
      const nextKey = key(next);
      if (!seen.has(nextKey)) {
        seen.add(nextKey);
        queue.push(next);
        traces.set(nextKey, [...trace, action]);
      }
    }
  }
  return { states: seen.size, transitions };
}

/* ---------- 1. Versioned multi-project IndexedDB writes ---------- */

function verifyWorkspaceRevisions() {
  const MAX_REV = 2;
  const initial = {
    db: { p1: { rev: 1, value: "seed" }, p2: null },
    tabs: { A: { p1: null, p2: null }, B: { p1: null, p2: null } },
  };
  const candidates = () => {
    const actions = [];
    for (const tab of ["A", "B"]) {
      for (const project of ["p1", "p2"]) {
        actions.push({ type: "open", tab, project });
        for (const value of ["one", "two"]) actions.push({ type: "save", tab, project, value });
      }
    }
    return actions;
  };
  const transition = (state, action) => {
    const next = clone(state);
    if (action.type === "open") {
      next.tabs[action.tab][action.project] = state.db[action.project]?.rev ?? null;
      return { next, info: { accepted: true, effect: "opened" } };
    }
    const current = state.db[action.project];
    const actualRevision = current?.rev ?? null;
    const expectedRevision = state.tabs[action.tab][action.project];
    if (expectedRevision !== actualRevision) {
      return { next: state, info: { accepted: false, effect: "conflict" } };
    }
    if ((current?.rev ?? 0) >= MAX_REV) {
      return { next: state, info: { accepted: false, effect: "bounded_model_done" } };
    }
    const revision = (current?.rev ?? 0) + 1;
    next.db[action.project] = { rev: revision, value: `${action.tab}:${action.value}` };
    next.tabs[action.tab][action.project] = revision;
    return { next, info: { accepted: true, effect: "saved", revision } };
  };
  const check = (before, action, after, info) => {
    if (!info.accepted) {
      assert.deepEqual(after, before, "rejected/bounded save leaves database and tabs untouched");
      return;
    }
    if (action.type === "open") {
      assert.equal(after.db[action.project]?.rev ?? null, after.tabs[action.tab][action.project]);
      assert.deepEqual(after.db, before.db, "opening is read-only");
      return;
    }
    assert.equal(after.db[action.project].rev, info.revision);
    assert.equal(after.db[action.project].value, `${action.tab}:${action.value}`, "successful write is immediately visible");
    assert.equal(after.tabs[action.tab][action.project], info.revision, "writer advances to committed revision");
    const other = action.project === "p1" ? "p2" : "p1";
    assert.deepEqual(after.db[other], before.db[other], "other project rows are untouched");
    for (const [tab, projects] of Object.entries(after.tabs)) {
      if (tab === action.tab) continue;
      assert.deepEqual(projects, before.tabs[tab], "another tab's expectation cannot be forged by writer");
      if (projects[action.project] === before.db[action.project]?.rev) {
        assert.notEqual(projects[action.project], info.revision,
          "a previously loaded other tab becomes detectably stale after this write");
      }
    }
  };
  return explore([initial], candidates, transition, check);
}

/* ---------- 2. Chapter isolation, partial fills and explicit replacement ---------- */

function verifyChapterIntegrity() {
  const initial = {
    fingerprint: "F1",
    slots: ["pending", "pending", "pending"],
    translations: [false, false, false],
    active: "reader",
    readerWritesVisible: 1,
    manualPages: 0,
  };
  const candidates = () => [
    ...[0, 1, 2].map((index) => ({ type: "fill", index })),
    { type: "fillAllPending" },
    { type: "changedWithoutConfirm" },
    { type: "confirmReplacement", fingerprint: "F2" },
    { type: "manualAdd" },
    { type: "switchReader" },
  ];
  const transition = (state, action) => {
    const next = clone(state);
    if (action.type === "fill") {
      if (state.slots[action.index] !== "pending") return { next: state, info: { effect: "already_filled" } };
      next.slots[action.index] = "filled";
      return { next, info: { effect: "filled", index: action.index } };
    }
    if (action.type === "fillAllPending") {
      for (let i = 0; i < next.slots.length; i++) {
        if (next.slots[i] === "pending") next.slots[i] = "filled";
      }
      return { next, info: { effect: "filled_pending" } };
    }
    if (action.type === "changedWithoutConfirm") return { next: state, info: { effect: "kept" } };
    if (action.type === "confirmReplacement") {
      if (state.fingerprint === "F2") return { next: state, info: { effect: "already_current" } };
      next.fingerprint = action.fingerprint;
      next.slots = ["pending", "pending", "pending"];
      next.translations = [false, false, false];
      return { next, info: { effect: "replaced" } };
    }
    if (action.type === "manualAdd") {
      next.active = "manual";
      next.manualPages++;
      return { next, info: { effect: "manual_added" } };
    }
    return { next: { ...next, active: "reader" }, info: { effect: "switched" } };
  };
  const check = (before, action, after, info) => {
    if (["fill", "fillAllPending", "changedWithoutConfirm"].includes(action.type)) {
      for (let i = 0; i < before.slots.length; i++) {
        if (info.effect === "changed_without_confirm" || info.effect === "kept") continue;
        if (before.slots[i] === "filled" && info.effect !== "replaced") {
          assert.equal(after.slots[i], "filled", "existing page slots are never overwritten by fill");
          assert.equal(after.translations[i], before.translations[i], "existing translation state is preserved");
        }
        if (info.effect === "filled" && i !== info.index) {
          assert.equal(after.slots[i], before.slots[i], "filling one index cannot reorder or fill another");
        }
      }
    }
    if (info.effect === "filled") {
      assert.equal(before.slots[info.index], "pending", "only a pending slot is eligible");
      assert.equal(after.slots[info.index], "filled", "page fills its own stable index");
      assert.equal(after.fingerprint, before.fingerprint);
    }
    if (info.effect === "filled_pending") {
      for (let i = 0; i < before.slots.length; i++) {
        assert.equal(after.slots[i], "filled");
        if (before.slots[i] === "filled") assert.equal(after.translations[i], before.translations[i]);
      }
    }
    if (info.effect === "kept") assert.deepEqual(after, before, "changed snapshot without consent is a no-op");
    if (info.effect === "manual_added") {
      assert.equal(after.active, "manual", "manual input switches away from reader chapter");
      for (let i = 0; i < before.slots.length; i++) {
        assert.equal(after.slots[i], before.slots[i], "manual input cannot mutate reader pages");
        assert.equal(after.translations[i], before.translations[i], "manual input cannot mutate reader translations");
      }
      assert.equal(after.fingerprint, before.fingerprint);
    }
    if (info.effect === "replaced") {
      assert.equal(before.fingerprint !== "F2", true, "explicit replacement required a real fingerprint change");
      assert.deepEqual(after.slots, ["pending", "pending", "pending"], "replacement invalidates old slots");
      assert.deepEqual(after.translations, [false, false, false], "replacement clears old translations");
    }
    assert.ok(after.slots.every((slot) => ["pending", "filled"].includes(slot)), "slot domain invariant");
  };
  // Bound manual pages to 3 to keep the finite model small; property is local.
  return explore(
    [initial],
    (state) => candidates().filter((action) => action.type !== "manualAdd" || state.manualPages < 3),
    transition,
    check,
  );
}

/* ---------- 3. Reader import stops on fatal error and never overwrites ---------- */

function verifyImportLoop() {
  const initial = { index: 0, slots: ["pending", "pending", "pending"], stopped: false, fatalAt: null };
  const candidates = (state) => state.stopped || state.index >= 3 ? []
    : ["ok", "nonfatal", "fatal"].map((outcome) => ({ type: "page", outcome }));
  const transition = (state, action) => {
    const next = clone(state);
    const index = state.index;
    if (action.outcome === "ok") next.slots[index] = "filled";
    if (action.outcome === "fatal") {
      next.stopped = true;
      next.fatalAt = index;
    }
    next.index++;
    return { next, info: { index, outcome: action.outcome } };
  };
  const check = (before, action, after, info) => {
    assert.equal(before.stopped, false, "stopped import accepts no later page transition");
    assert.equal(after.index, before.index + 1);
    for (let i = 0; i < before.slots.length; i++) {
      if (before.slots[i] === "filled") assert.equal(after.slots[i], "filled", "a retry never overwrites a saved page");
    }
    if (info.outcome === "ok") assert.equal(after.slots[info.index], "filled");
    if (info.outcome !== "ok") assert.equal(after.slots[info.index], "pending", "failed page stays a visible gap");
    if (info.outcome === "fatal") assert.equal(after.stopped, true, "fatal transfer error stops the batch");
    if (before.fatalAt !== null) assert.equal(after.index, before.index, "no transition may run after a fatal stop");
  };
  return explore([initial], candidates, transition, check);
}

/* ---------- 4. Multi-strategy image fetch: retries and never implicit external proxy ---------- */

function verifyImageRetryPolicy() {
  const strategies = (proxyEnabled) => [
    { id: "local", external: false },
    { id: "direct", external: false },
    ...(proxyEnabled ? [{ id: "weserv-fetch", external: true }, { id: "weserv-img", external: true }] : []),
    { id: "direct-img", external: false },
  ];
  const initialStates = [false, true].map((proxyEnabled) => ({
    proxyEnabled, strategy: 0, attempt: 0, calls: [], done: false, result: null,
  }));
  const candidates = (state) => state.done ? [] : ["success", "retryable", "terminal"].map((outcome) => ({ type: "response", outcome }));
  const transition = (state, action) => {
    const next = clone(state);
    const list = strategies(state.proxyEnabled);
    const current = list[state.strategy];
    next.calls.push({ id: current.id, external: current.external });
    if (action.outcome === "success") {
      next.done = true;
      next.result = "success";
      return { next, info: { current, outcome: action.outcome } };
    }
    if (action.outcome === "retryable" && state.attempt === 0) {
      next.attempt = 1;
      return { next, info: { current, outcome: action.outcome } };
    }
    next.strategy++;
    next.attempt = 0;
    if (next.strategy >= list.length) {
      next.done = true;
      next.result = "failed";
    }
    return { next, info: { current, outcome: action.outcome } };
  };
  const check = (before, action, after, info) => {
    const list = strategies(before.proxyEnabled);
    if (action.outcome !== "success" && action.outcome === "retryable" && before.attempt === 0) {
      assert.equal(after.attempt, 1, "retryable error gets at most one additional attempt");
      assert.equal(after.strategy, before.strategy, "retryable first attempt stays on same strategy");
    }
    if (action.outcome === "terminal" || (action.outcome === "retryable" && before.attempt === 1)) {
      assert.equal(after.strategy, before.strategy + 1, "second retryable or terminal error moves to next strategy");
      assert.equal(after.attempt, 0);
    }
    if (action.outcome === "success") {
      assert.equal(after.done, true, "success stops all further network calls");
      assert.deepEqual(after.calls, before.calls.concat(after.calls.slice(-1)), "exactly the one successful call is added");
    }
    assert.ok(after.calls.length === before.calls.length + 1, "one response corresponds to one call");
    assert.equal(after.calls.at(-1).id, info.current.id);
    if (!before.proxyEnabled) {
      assert.equal(after.calls.at(-1).external, false, "public proxy is never called when disabled");
      assert.equal(after.calls.some((call) => call.external), false, "no prior external proxy call when disabled");
      assert.equal(list.some((item) => item.external), false, "disabled proxy is absent from strategy list");
    }
    if (before.proxyEnabled) {
      assert.equal(after.calls.at(-1).external, info.current.external);
    }
    // Each strategy can receive at most two outcomes before moving on.
    const currentCount = after.calls.filter((call) => call.id === info.current.id).length;
    assert.ok(currentCount <= 2, "a strategy is never attempted more than twice");
    if (after.done) assert.equal(after.result, action.outcome === "success" ? "success" : "failed");
  };
  return explore(initialStates, candidates, transition, check);
}

/* ---------- 5. Preview-only high-quality minification ---------- */

async function verifyPreviewRasterPipeline() {
  const dimensions = [1, 2, 3, 5, 8, 13, 21, 34];
  const scales = [0.01, 0.05, 0.2, 0.5, 0.8, 1, 1.5, 4];
  const dprs = [-1, 0, Number.NaN, 0.75, 1, 1.25, 1.5, 2, 3];
  let states = 0;
  let transitions = 0;

  // Exhaustive finite-domain check of the production sizing decision.
  for (const width of dimensions) for (const height of dimensions)
  for (const scale of scales) for (const devicePixelRatio of dprs) {
    const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
    const ratio = Math.min(1, scale * dpr);
    const expected = {
      width: Math.max(1, Math.round(width * ratio)),
      height: Math.max(1, Math.round(height * ratio)),
    };
    const actual = previewRasterSize(width, height, scale, devicePixelRatio);
    assert.deepEqual(actual, expected, "preview raster size matches the display-pixel specification");
    assert.ok(Number.isSafeInteger(actual.width) && actual.width >= 1 && actual.width <= width);
    assert.ok(Number.isSafeInteger(actual.height) && actual.height >= 1 && actual.height <= height);
    states++;
    transitions++;
  }

  // Directly execute the production halving planner over every source/target pair in the model.
  const planDimensions = [1, 2, 3, 4, 5, 7, 8, 9, 13, 16, 21, 32];
  for (const width of planDimensions) for (const height of planDimensions) {
    for (const targetWidth of planDimensions.filter((value) => value <= width)) {
      for (const targetHeight of planDimensions.filter((value) => value <= height)) {
        const plan = progressivePreviewSizes(width, height, targetWidth, targetHeight);
        assert.deepEqual(plan[0], [width, height], "the fallback starts at the native raster");
        assert.deepEqual(plan.at(-1), [targetWidth, targetHeight], "the fallback ends at the exact preview size");
        if (width === targetWidth && height === targetHeight) {
          assert.equal(plan.length, 1, "native-size previews require no resampling draw");
        }
        for (let index = 1; index < plan.length; index++) {
          const [previousWidth, previousHeight] = plan[index - 1];
          const [nextWidth, nextHeight] = plan[index];
          assert.ok(nextWidth >= targetWidth && nextWidth <= previousWidth);
          assert.ok(nextHeight >= targetHeight && nextHeight <= previousHeight);
          assert.ok(nextWidth < previousWidth || nextHeight < previousHeight, "every step makes progress");
          assert.ok(previousWidth / nextWidth <= 2 && previousHeight / nextHeight <= 2,
            "every fallback step reduces each axis by at most two");
          transitions++;
        }
        states++;
      }
    }
  }

  function fakeDocument(events, drawError = null) {
    return {
      createElement(tag) {
        assert.equal(tag, "canvas");
        const canvas = { width: 0, height: 0 };
        canvas.getContext = (kind) => {
          assert.equal(kind, "2d");
          return {
            canvas,
            imageSmoothingEnabled: false,
            imageSmoothingQuality: "low",
            drawImage(...args) {
              if (drawError) throw new Error(drawError);
              events.push({ type: "draw", args, width: this.canvas.width, height: this.canvas.height,
                smoothing: this.imageSmoothingEnabled, quality: this.imageSmoothingQuality });
              if (args.length === 3 && args[0]?.pixels && args[1] === 0 && args[2] === 0) {
                canvas.pixels = new Uint8ClampedArray(args[0].pixels);
              }
            },
            getImageData(x, y, width, height) {
              assert.equal(x, 0);
              assert.equal(y, 0);
              return { width, height,
                data: canvas.pixels ?? new Uint8ClampedArray(width * height * 4) };
            },
            createImageData(width, height) {
              return { width, height, data: new Uint8ClampedArray(width * height * 4) };
            },
            putImageData(image) {
              events.push({ type: "put", width: image.width, height: image.height });
              canvas.pixels = new Uint8ClampedArray(image.data);
            },
          };
        };
        return canvas;
      },
    };
  }

  function independentBoxFilter(source, targetWidth, targetHeight) {
    const output = new Uint8ClampedArray(targetWidth * targetHeight * 4);
    for (let targetY = 0; targetY < targetHeight; targetY++) {
      const y0 = Math.floor((targetY * source.height) / targetHeight);
      const y1 = Math.min(source.height,
        Math.max(y0 + 1, Math.floor(((targetY + 1) * source.height) / targetHeight)));
      for (let targetX = 0; targetX < targetWidth; targetX++) {
        const x0 = Math.floor((targetX * source.width) / targetWidth);
        const x1 = Math.min(source.width,
          Math.max(x0 + 1, Math.floor(((targetX + 1) * source.width) / targetWidth)));
        let alphaTotal = 0, redTotal = 0, greenTotal = 0, blueTotal = 0, samples = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const offset = (y * source.width + x) * 4;
          const alpha = source.pixels[offset + 3];
          alphaTotal += alpha;
          redTotal += source.pixels[offset] * alpha;
          greenTotal += source.pixels[offset + 1] * alpha;
          blueTotal += source.pixels[offset + 2] * alpha;
          samples++;
        }
        const offset = (targetY * targetWidth + targetX) * 4;
        output[offset] = alphaTotal ? Math.round(redTotal / alphaTotal) : 0;
        output[offset + 1] = alphaTotal ? Math.round(greenTotal / alphaTotal) : 0;
        output[offset + 2] = alphaTotal ? Math.round(blueTotal / alphaTotal) : 0;
        output[offset + 3] = Math.round(alphaTotal / samples);
      }
    }
    return output;
  }

  // Exhaustively compare the production fallback with an independent area-filter oracle.
  for (let width = 1; width <= 5; width++) for (let height = 1; height <= 5; height++) {
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      pixels[offset] = (x * 53 + y * 17) % 256;
      pixels[offset + 1] = (x * 29 + y * 71) % 256;
      pixels[offset + 2] = (x * 83 + y * 11) % 256;
      pixels[offset + 3] = (x + y) % 3 === 0 ? 0 : (30 + x * 37 + y * 19) % 256;
    }
    const source = { width, height, pixels };
    for (let targetWidth = 1; targetWidth <= width; targetWidth++) {
      for (let targetHeight = 1; targetHeight <= height; targetHeight++) {
        const events = [];
        const result = await downsamplePreview(source, targetWidth, targetHeight, {
          createImageBitmapImpl: undefined,
          documentImpl: fakeDocument(events),
        });
        assert.deepEqual([result.width, result.height], [targetWidth, targetHeight]);
        if (targetWidth === width && targetHeight === height) {
          assert.equal(result, source, "native-size fallback returns the source without copying");
          assert.equal(events.length, 0);
          states++;
        } else {
          assert.deepEqual(result.pixels, independentBoxFilter(source, targetWidth, targetHeight),
            "fallback matches the alpha-weighted area filter");
          assert.deepEqual(events.map((event) => event.type), ["draw", "put"]);
          states++;
          transitions += 2;
        }
      }
    }
  }

  // Native-size previews bypass both resampling routes.
  {
    const source = { width: 13, height: 8 };
    let calls = 0;
    const result = await downsamplePreview(source, 13, 8, {
      createImageBitmapImpl: async () => { calls++; throw new Error("unexpected bitmap"); },
      documentImpl: { createElement: () => { calls++; throw new Error("unexpected canvas"); } },
    });
    assert.equal(result, source);
    assert.equal(calls, 0);
    states++;
  }

  // Successful resize follows the verified halving plan and closes every owned bitmap.
  {
    const source = { width: 21, height: 13 };
    const events = [];
    const requests = [];
    const bitmaps = [];
    const result = await downsamplePreview(source, 5, 3, {
      createImageBitmapImpl: async (input, requested) => {
        requests.push({ input, requested });
        const bitmap = { close: () => events.push({ type: "close" }) };
        bitmaps.push(bitmap);
        return bitmap;
      },
      documentImpl: fakeDocument(events),
    });
    const plan = progressivePreviewSizes(21, 13, 5, 3);
    assert.equal(requests.length, plan.length - 1);
    requests.forEach((request, index) => {
      assert.equal(request.input, index === 0 ? source : bitmaps[index - 1]);
      assert.deepEqual(request.requested, {
        resizeWidth: plan[index + 1][0],
        resizeHeight: plan[index + 1][1],
        resizeQuality: "high",
      });
    });
    assert.deepEqual([result.width, result.height], [5, 3]);
    const draws = events.filter((event) => event.type === "draw");
    assert.equal(draws.length, 1);
    assert.deepEqual(draws[0].args, [bitmaps.at(-1), 0, 0, 5, 3]);
    assert.equal(draws[0].smoothing, true);
    assert.equal(draws[0].quality, "high");
    assert.equal(events.filter((event) => event.type === "close").length, bitmaps.length);
    states++;
    transitions += requests.length;
  }

  // Rejected or unavailable bitmap support falls back to the verified area filter.
  for (const outcome of ["rejected", "missing"]) {
    const source = { width: 13, height: 9,
      pixels: new Uint8ClampedArray(13 * 9 * 4).fill(127) };
    const events = [];
    let bitmapCalls = 0;
    const createImageBitmapImpl = outcome === "missing" ? undefined : async () => {
      bitmapCalls++;
      throw new Error("synthetic resize rejection");
    };
    const result = await downsamplePreview(source, 3, 2, {
      createImageBitmapImpl,
      documentImpl: fakeDocument(events),
    });
    assert.deepEqual([result.width, result.height], [3, 2]);
    assert.equal(bitmapCalls, outcome === "rejected" ? 1 : 0);
    assert.deepEqual(events.map((event) => event.type), ["draw", "put"]);
    assert.equal(events[1].width, 3);
    assert.equal(events[1].height, 2);
    states++;
    transitions += 2;
  }

  // A target-canvas draw failure still closes every created bitmap and propagates the error.
  {
    let closed = 0;
    const createImageBitmapImpl = async () => ({ close: () => { closed++; } });
    await assert.rejects(downsamplePreview({ width: 8, height: 5 }, 2, 2, {
      createImageBitmapImpl,
      documentImpl: fakeDocument([], "synthetic draw failure"),
    }), /synthetic draw failure/);
    assert.equal(closed, progressivePreviewSizes(8, 5, 2, 2).length - 1);
    states++;
    transitions++;
  }

  // A mid-plan bitmap rejection closes the previously owned bitmap before box fallback.
  {
    const source = { width: 8, height: 5,
      pixels: new Uint8ClampedArray(8 * 5 * 4).fill(99) };
    const events = [];
    let calls = 0, closed = 0;
    const result = await downsamplePreview(source, 2, 2, {
      createImageBitmapImpl: async () => {
        calls++;
        if (calls === 1) return { close: () => { closed++; } };
        throw new Error("second bitmap rejected");
      },
      documentImpl: fakeDocument(events),
    });
    assert.equal(calls, 2);
    assert.equal(closed, 1);
    assert.deepEqual([result.width, result.height], [2, 2]);
    assert.deepEqual(events.map((event) => event.type), ["draw", "put"]);
    states++;
    transitions += 3;
  }

  return { states, transitions };
}

/* ---------- 6. Automatic all-caps policy ---------- */

function verifyUppercasePolicy() {
  const alphabet = [
    { text: "A", cased: true, upper: true },
    { text: "Ạ", cased: true, upper: true },
    { text: "a", cased: true, upper: false },
    { text: "ạ", cased: true, upper: false },
    { text: "ß", cased: true, upper: false },
    { text: "ǅ", cased: true, upper: false },
    { text: "日", cased: false, upper: false },
    { text: "1", cased: false, upper: false },
    { text: " ", cased: false, upper: false },
    { text: "!", cased: false, upper: false },
  ];
  const samples = [];
  function generate(prefix, symbols, depth) {
    samples.push({ text: prefix, symbols });
    if (depth === 3) return;
    for (const item of alphabet) generate(prefix + item.text, [...symbols, item], depth + 1);
  }
  generate("", [], 0);

  const transforms = ["none", "uppercase", "lowercase", "capitalize"];
  const translated = "Mình đã sẵn sàng 123!";
  const expectedTransform = (transform) => transform === "uppercase"
    ? translated.toUpperCase()
    : transform === "lowercase" ? translated.toLowerCase()
      : transform === "capitalize" ? translated.replace(/(^|\s)(\S)/g, (m, sp, ch) => sp + ch.toUpperCase())
        : translated;
  let states = 0;
  let transitions = 0;
  for (const sample of samples) {
    const allUpper = sample.symbols.some((item) => item.cased) &&
      sample.symbols.every((item) => !item.cased || item.upper);
    assert.equal(isAllUppercase(sample.text), allUpper,
      "only cased letters vote and any lowercase cased letter disables all-caps");
    for (const automatic of [false, true]) for (const manual of transforms) {
      const style = { ...defaultStyle(24), autoUppercase: automatic, textTransform: manual };
      const expected = automatic ? (allUpper ? "uppercase" : "none") : manual;
      const actual = effectiveTextTransform(style, sample.text);
      assert.equal(actual, expected, "automatic mode derives from source; manual mode preserves selection");
      assert.equal(applyTransform(translated, actual), expectedTransform(expected),
        "the translated string is uppercased only when effective transform is uppercase");
      assert.equal(style.textTransform, manual, "resolving a transform never mutates stored style");
      states++;
      transitions++;
    }
  }
  for (const [legacy, expected] of [
    [undefined, true], [{}, true], [{ textTransform: "none" }, true],
    [{ textTransform: "uppercase" }, false], [{ textTransform: "lowercase" }, false],
    [{ autoUppercase: false, textTransform: "none" }, false],
    [{ autoUppercase: true, textTransform: "lowercase" }, true],
  ]) assert.equal(autoUppercaseEnabled(legacy), expected);

  // Negative control: treating uncased/empty strings as all-caps violates the spec.
  const invalid = samples.find((sample) => !sample.symbols.some((item) => item.cased));
  assert.throws(() => assert.equal(true, isAllUppercase(invalid.text)));

  const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
  const render = readFileSync(new URL("../../src/render.js", import.meta.url), "utf8");
  const regions = readFileSync(new URL("../../src/regions.js", import.meta.url), "utf8");
  assert.match(regions, /autoUppercase: true/);
  assert.match(render, /const textTransform = regionTextTransform\(region\)/);
  assert.match(main, /id="gAutoUppercase"/);
  assert.match(main, /id="fldUppercase"/);
  assert.match(main, /r\.style\.autoUppercase = false;\s*r\.style\.textTransform = e\.target\.checked \? "uppercase" : "none"/);
  return { states, transitions };
}

/* ---------- 7. Detected-text cleanup context and fallback ---------- */

function verifyCleanupPolicy() {
  let states = 0;
  let transitions = 0;
  for (const width of [6, 12, 24]) for (const height of [6, 12, 24]) {
    for (const x of [-4, 0, 3, 9, 20]) for (const y of [-4, 0, 3, 9, 20]) {
      for (const w of [1, 4, 9]) for (const h of [1, 4, 9]) {
        for (const context of [1, 6]) {
          const r = { x, y, w, h };
          const actual = cleanupCrop(r, width, height, context);
          const fx0 = Math.max(0, Math.floor(x));
          const fy0 = Math.max(0, Math.floor(y));
          const fx1 = Math.min(width, Math.ceil(x + w));
          const fy1 = Math.min(height, Math.ceil(y + h));
          if (fx1 <= fx0 || fy1 <= fy0) {
            assert.equal(actual, null, "an off-page region has no analysis crop");
          } else {
            assert.ok(actual, "a visible region always has an analysis crop");
            assert.ok(actual.x >= 0 && actual.y >= 0);
            assert.ok(actual.x + actual.w <= width && actual.y + actual.h <= height,
              "analysis crop is clamped to the page");
            assert.ok(actual.x <= fx0 && actual.y <= fy0 &&
              actual.x + actual.w >= fx1 && actual.y + actual.h >= fy1,
            "analysis crop contains the full original region plus clamped context");
            assert.deepEqual(actual.focus, {
              x: fx0 - actual.x, y: fy0 - actual.y,
              w: fx1 - fx0, h: fy1 - fy0,
            }, "focus identifies the original region in crop coordinates");
            assert.ok(actual.focus.x >= 0 && actual.focus.y >= 0 &&
              actual.focus.x + actual.focus.w <= actual.w &&
              actual.focus.y + actual.focus.h <= actual.h);
          }
          states++;
          transitions++;
        }
      }
    }
  }

  for (const cls of ["text_bubble", "text_free", "manual"]) {
    for (const eraseMode of ["text", "bubble", "none"]) {
      for (const keep of [false, true]) for (const fill of [false, true]) {
        for (const text of ["", "Translated"]) {
          for (const requireText of [false, true]) {
            const r = {
              cls, shape: "rect", rot: 0, x: 4, y: 6, w: 14, h: 10, text,
              style: { eraseMode, keep, fill },
            };
            const expected = cls !== "manual" && eraseMode === "text" &&
              !keep && fill && (!requireText || !!text);
            const hasFallback = cls !== "manual" && eraseMode === "text" && !keep && fill;
            assert.equal(detectedEraseEligible(r, { requireText }), expected);
            assert.equal(fallbackEraseShape(r) !== null, hasFallback,
              "every eligible detected text region has a geometric fallback");
            states++;
            transitions++;
          }
        }
      }
    }
  }

  const fallback = { kind: "rect", x: 1, y: 2, w: 8, h: 7, rot: 0 };
  const runsOptions = [undefined, null, [], [[2, 2, 1]], [[0, 1, 2], [4, 3, 1]]];
  for (const runs of runsOptions) for (const suppliedFallback of [null, fallback]) {
    const choice = chooseCleanup(runs, suppliedFallback);
    if (runs?.length) {
      assert.equal(choice.kind, "runs");
      assert.equal(choice.runs, runs);
    } else if (suppliedFallback) {
      assert.deepEqual(choice, { kind: "fallback", shape: suppliedFallback });
    } else {
      assert.deepEqual(choice, { kind: "none" });
    }
    states++;
    transitions++;
  }
  // Negative control: the former null-mask skip loses lettering when no sparse mask exists.
  const oldSkip = (runs, geometric) => runs?.length ? { kind: "runs", runs }
    : geometric ? { kind: "none" } : { kind: "none" };
  assert.throws(() => assert.equal(oldSkip(null, fallback).kind, "fallback"));

  const inpaint = readFileSync(new URL("../../src/inpaint.js", import.meta.url), "utf8");
  const detected = readFileSync(new URL("../../src/detected-fill.js", import.meta.url), "utf8");
  assert.match(inpaint, /chooseCleanup\(runs, fallbackShape\)/);
  assert.match(inpaint, /cleanupCrop\(r, W, H\)/);
  assert.match(inpaint, /focus: cropBox\.focus/);
  assert.match(detected, /chooseCleanup\(runs, fallback\)/);
  assert.doesNotMatch(inpaint, /if \(!runs\) \{\s*skipped\+\+;\s*continue;\s*\}/,
    "an unavailable sparse mask must not silently skip an active region");
  return { states, transitions };
}

/* ---------- 8. Focus-bounded sparse ink selection ---------- */

function verifyFocusInkPolicy() {
  const width = 12;
  const height = 9;
  let states = 0;
  let transitions = 0;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
    const at = (y * width + x) * 4;
    pixels.fill(0, at, at + 3);
    for (const fx of [0, 2, 5, 8, 10]) for (const fw of [1, 3, 6])
      for (const fy of [0, 2, 4, 6]) for (const fh of [1, 2, 4]) {
        const focus = { x: fx, y: fy, w: fw, h: fh };
        const x1 = Math.min(width, fx + fw);
        const y1 = Math.min(height, fy + fh);
        const admitted = x >= fx && x < x1 && y >= fy && y < y1;
        const runs = inkMaskRuns(pixels, width, height, { focus });
        if (!admitted) {
          assert.equal(runs, null, "context-only dark pixels outside the focus are never selected");
        } else {
          const selected = new Set();
          for (const [rx, ry, length] of runs) {
            for (let dx = 0; dx < length; dx++) selected.add(`${rx + dx},${ry}`);
          }
          const expected = new Set([
            [x, y], [x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1],
          ].filter(([px, py]) =>
            px >= 1 && px < width - 1 && py >= 1 && py < height - 1)
            .map(([px, py]) => `${px},${py}`));
          assert.deepEqual(selected, expected, "an in-focus interior component keeps exactly its one-pixel halo");
        }
        states++;
        transitions++;
      }
  }
  // Negative control: omitted focus is the full crop, so an interior pixel is selected.
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  pixels.fill(0, (4 * width + 5) * 4, (4 * width + 5) * 4 + 3);
  const fullCrop = inkMaskRuns(pixels, width, height);
  const outsideFocus = inkMaskRuns(pixels, width, height, { focus: { x: 0, y: 0, w: 2, h: 2 } });
  assert.ok(fullCrop);
  assert.equal(outsideFocus, null);
  assert.notDeepEqual(outsideFocus, fullCrop);
  return { states, transitions };
}

/* ---------- 9. Per-page keep-original policy ---------- */

function verifyPageKeepPolicy() {
  const normalizeDomain = [undefined, null, false, true, "true", 1, {}, []];
  for (const value of normalizeDomain) {
    assert.equal(normalizeKeepOriginal(value), value === true,
      "only the literal boolean true opts a page into keep-original");
    assert.equal(normalizeKeepOriginal(normalizeKeepOriginal(value)), normalizeKeepOriginal(value),
      "persistence normalization is idempotent for every bounded raw value");
  }

  const projectPage = (page, index) => ({
    id: `p${index + 1}`,
    pending: false,
    keepOriginal: page.keep,
    cleanBlob: page.clean ? {} : null,
    regions: page.work ? [{ id: `r${index + 1}`, text: "Translated", style: {} }] : [],
  });

  const assertStateInvariants = (state) => {
    for (let index = 0; index < state.pages.length; index++) {
      const stored = state.pages[index];
      const page = projectPage(stored, index);
      assert.equal(typeof stored.keep, "boolean");
      assert.equal(keepOriginalEnabled(page), stored.keep);
      assert.equal(pageAutomationEligible(page), !stored.keep);
      assert.equal(pageStatus(page), stored.keep ? "kept" : stored.work ? "done" : "empty");
      const policy = pageRenderPolicy(page);
      if (stored.keep) {
        assert.equal(policy.keepOriginal, true);
        assert.equal(policy.source, "original", "kept page ignores any clean layer");
        assert.deepEqual(policy.regions, [], "kept page ignores translated regions");
        assert.equal(policy.skipErase, false, "kept page never reuses cleaned text regions");
        assert.equal(policy.showTranslation, false, "kept page hides translation overlays");
      } else {
        assert.equal(policy.keepOriginal, false);
        assert.equal(policy.source, stored.clean ? "clean" : "original");
        assert.equal(policy.regions.length, stored.work);
        assert.equal(policy.skipErase, stored.clean);
        assert.equal(policy.showTranslation, true);
      }
    }
  };

  // Seed every bounded per-page state (keep × clean layer × saved work) so
  // every legal two-page combination is checked, not only one monotone path.
  const pageStates = [];
  for (const keep of [false, true]) for (const clean of [false, true])
    for (const work of [0, 1]) pageStates.push({ keep, clean, work });
  const filters = [null, "", "empty", "none", "partial", "done", "kept", "ai"];
  for (const stored of pageStates) {
    const page = projectPage(stored, 0);
    const status = pageStatus(page);
    for (const filter of filters) {
      const expected = filter === "ai" ? !stored.keep && stored.clean : !filter || status === filter;
      assert.equal(pageMatchesFilter(page, filter), expected,
        "page-list filtering follows kept status and hides kept pages from the AI filter");
      if (stored.keep) {
        assert.equal(pageMatchesFilter(page, filter), !filter || filter === "kept",
          "a kept page is visible only in the unfiltered or keep-original list");
      }
    }
    assert.equal(pageMatchesFilter({ ...page, pending: true }, null), false,
      "pending placeholders never pass the page-list filter");
  }
  const initialStates = pageStates.flatMap((first) =>
    pageStates.map((second) => ({ pages: [{ ...first }, { ...second }] })));
  const candidates = () => [
    { type: "toggle", index: 0 },
    { type: "toggle", index: 1 },
    { type: "auto", index: 0 },
    { type: "auto", index: 1 },
    { type: "autoAll" },
    { type: "preview", index: 0 },
    { type: "preview", index: 1 },
    { type: "export", index: 0 },
    { type: "export", index: 1 },
  ];
  const transition = (state, action) => {
    const next = clone(state);
    if (action.type === "toggle") {
      next.pages[action.index].keep = !state.pages[action.index].keep;
      return { next, info: { kind: "toggle", index: action.index } };
    }
    if (action.type === "auto" || action.type === "autoAll") {
      const indices = action.type === "auto" ? [action.index] : [0, 1];
      const mutated = [];
      for (const index of indices) {
        const page = projectPage(state.pages[index], index);
        if (!pageAutomationEligible(page)) continue;
        if (!next.pages[index].clean || !next.pages[index].work) mutated.push(index);
        next.pages[index].clean = true;
        next.pages[index].work = 1;
      }
      return { next, info: { kind: action.type, indices, mutated } };
    }
    const index = action.index;
    return {
      next,
      info: {
        kind: action.type,
        index,
        policy: pageRenderPolicy(projectPage(state.pages[index], index)),
      },
    };
  };
  const check = (before, action, after, info) => {
    assertStateInvariants(after);
    if (info.kind === "toggle") {
      const index = info.index;
      assert.equal(after.pages[index].keep, !before.pages[index].keep);
      assert.equal(after.pages[index].clean, before.pages[index].clean,
        "toggling keep-original never discards the saved clean layer");
      assert.equal(after.pages[index].work, before.pages[index].work,
        "toggling keep-original never discards saved translations");
      for (let other = 0; other < after.pages.length; other++) {
        if (other !== index) assert.deepEqual(after.pages[other], before.pages[other],
          "toggling one page never changes another page");
      }
      return;
    }
    if (info.kind === "auto" || info.kind === "autoAll") {
      for (let index = 0; index < before.pages.length; index++) {
        if (before.pages[index].keep) {
          assert.deepEqual(after.pages[index], before.pages[index],
            "single and batch automation never mutate a kept page");
        }
      }
      for (const index of info.mutated) {
        assert.equal(before.pages[index].keep, false, "kept pages are never selected for automation");
      }
      return;
    }
    assert.deepEqual(after, before, "preview/export policy resolution is read-only");
    const policy = info.policy;
    if (before.pages[info.index].keep) {
      assert.equal(policy.keepOriginal, true);
      assert.equal(policy.source, "original", `${info.kind} of a kept page uses the original image`);
      assert.deepEqual(policy.regions, [], `${info.kind} of a kept page ignores regions`);
      assert.equal(policy.skipErase, false);
      assert.equal(policy.showTranslation, false);
    } else {
      assert.equal(policy.keepOriginal, false);
      assert.equal(policy.source, before.pages[info.index].clean ? "clean" : "original");
      assert.equal(policy.regions.length, before.pages[info.index].work);
      assert.equal(policy.skipErase, before.pages[info.index].clean);
      assert.equal(policy.showTranslation, true);
    }
  };
  const result = explore(initialStates, candidates, transition, check);

  // Negative controls: non-boolean legacy values must stay off, and an export
  // policy that ignores the page flag must violate the kept-page invariant.
  assert.throws(() => assert.equal(normalizeKeepOriginal("true"), true));
  const kept = projectPage({ keep: true, clean: true, work: 1 }, 0);
  const ignoringKeep = pageRenderPolicy({ ...kept, keepOriginal: false });
  assert.equal(ignoringKeep.source, "clean");
  assert.throws(() => assert.equal(ignoringKeep.source, "original"));

  // Wiring assertions tie the executable model to the production call sites.
  const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
  const project = readFileSync(new URL("../../src/project.js", import.meta.url), "utf8");
  const workspaceModel = readFileSync(new URL("../../src/workspace-model.js", import.meta.url), "utf8");
  assert.ok((main.match(/pageRenderPolicy\(page\)/g) || []).length >= 3,
    "compare preview, PNG export and filename policy must share pageRenderPolicy");
  assert.equal((main.match(/const render = pageRenderPolicy\(page\)/g) || []).length, 2,
    "compare preview and PNG export must both resolve the shared render policy");
  assert.equal(
    (main.match(/const img = keepOriginal \? \(await getPageImage\(page\)\)\.img : await workingImage\(page\)/g) || []).length,
    2,
    "compare preview and PNG export must bypass the clean layer for a kept page",
  );
  const automation = readFileSync(new URL("../../src/automation.js", import.meta.url), "utf8");
  assert.match(main, /state\.pages\.filter\(needsAutomation\)/);
  assert.match(automation, /return pageAutomationEligible\(page\) &&/);
  assert.match(main, /return processAutomaticPage\(page,/);
  assert.match(automation, /if \(keepOriginalEnabled\(page\)\) return \{ status: "kept" \};/);
  assert.match(main, /pageMatchesFilter\(page, filter\)/);
  assert.match(main, /const showResultOnOrig = !!page && !state\.display\.compare && !keepOriginalEnabled\(page\)/);
  assert.match(main, /page\.keepOriginal = !keepOriginalEnabled\(page\)/);
  assert.match(main, /pageRenderPolicy\(page\)\.keepOriginal \? "original" : "translated"/);
  assert.match(project, /normalizeKeepOriginal\(page\.keepOriginal\)/);
  assert.match(project, /p\.keepOriginal = normalizeKeepOriginal\(p\.keepOriginal\)/);
  assert.match(project, /keepOriginal: normalizeKeepOriginal\(p\.keepOriginal\)/);
  assert.match(workspaceModel, /normalizeKeepOriginal\(page\.keepOriginal\)/);
  return result;
}

/* ---------- 10. Multi-row text_free detection splitting ---------- */

async function verifyDetectionRowsPolicy() {
  const W = 5;
  const H = 12;
  const makePixels = (width, height, dark = true) => {
    const rgba = new Uint8ClampedArray(width * height * 4);
    const background = dark ? 255 : 20;
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = rgba[i + 1] = rgba[i + 2] = background;
      rgba[i + 3] = 255;
    }
    return rgba;
  };
  const paint = (rgba, width, x, y, w, h, dark = true) => {
    const ink = dark ? 0 : 255;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      const at = (yy * width + xx) * 4;
      rgba[at] = rgba[at + 1] = rgba[at + 2] = ink;
    }
  };

  // Exhaust every row occupancy pattern in a 5x12 crop, for both polarities.
  let projectionStates = 0;
  for (const dark of [true, false]) {
    for (let mask = 0; mask < (1 << H); mask++) {
      const occupied = Array.from({ length: H }, (_, y) => (mask & (1 << y)) ? 1 : 0)
        .reduce((sum, value) => sum + value, 0);
      if (occupied > Math.floor((H - 1) / 2)) continue;
      const rgba = makePixels(W, H, dark);
      for (let y = 0; y < H; y++) if (mask & (1 << y)) paint(rgba, W, 0, y, W, 1, dark);
      const raw = [];
      for (let y = 0; y < H; y++) {
        if (!(mask & (1 << y))) continue;
        let end = y + 1;
        while (end < H && (mask & (1 << end))) end++;
        raw.push({ y, h: end - y });
        y = end - 1;
      }
      const merged = [];
      for (const run of raw) {
        const previous = merged.at(-1);
        if (previous && run.y - (previous.y + previous.h) <= 3) {
          previous.h = run.y + run.h - previous.y;
        } else {
          merged.push({ ...run });
        }
      }
      const expected = merged.filter((run) => run.h >= 3 && run.h * W >= Math.max(4, Math.floor(W * 0.02)))
        .map((run) => {
          let occupiedRows = 0;
          for (let y = run.y; y < run.y + run.h; y++) if (mask & (1 << y)) occupiedRows++;
          return { y: run.y, h: run.h, pixels: occupiedRows * W };
        });
      const actual = inkRowBands(rgba, W, H);
      assert.deepEqual(actual.map(({ x, y, w, h, pixels }) => ({ x, y, w, h, pixels })),
        expected.map(({ y, h, pixels }) => ({ x: 0, y, w: W, h, pixels })),
        "row projection equals the independently defined merged/filtered ink-band oracle");
      projectionStates++;
    }
  }
  const diacritic = makePixels(8, 12);
  paint(diacritic, 8, 1, 1, 3, 1); // detached accent
  paint(diacritic, 8, 1, 3, 6, 4); // base glyph, one empty row between
  assert.deepEqual(inkRowBands(diacritic, 8, 12).map(({ y, h }) => [y, h]), [[1, 6]],
    "a detached accent is merged into its glyph band before counting rows");
  const separated = [
    { x: 0, y: 1, w: 6, h: 1 },
    { x: 0, y: 3, w: 6, h: 4 },
    { x: 0, y: 9, w: 6, h: 4 },
  ];
  const noDiacriticMerge = separated.slice(0, 2).map((b) => ({ ...b }));
  noDiacriticMerge[0].h = 1;
  assert.throws(() => assert.deepEqual(noDiacriticMerge, [{ x: 0, y: 1, w: 6, h: 6 }]));

  // Exhaust a bounded abstract band domain against the explicit separation rule.
  const heights = [4, 8, 13, 16];
  const gaps = [4, 7, 9, 12, 15, 18, 24];
  let decisionStates = 0;
  const enumerate = (count, prefixH = [], prefixG = []) => {
    if (prefixH.length === count) {
      const bands = [];
      let y = 2;
      for (let i = 0; i < count; i++) {
        bands.push({ x: 2, y, w: 10, h: prefixH[i], pixels: prefixH[i] * 6 });
        y += prefixH[i] + (prefixG[i] ?? 0);
      }
      const cropHeight = Math.max(MIN_SPLIT_HEIGHT, y + 2);
      const sortedHeights = [...prefixH].sort((a, b) => a - b);
      const medianHeight = sortedHeights[Math.floor(sortedHeights.length / 2)];
      const threshold = Math.max(MIN_ROW_GAP, Math.ceil(medianHeight * 0.9));
      const strong = prefixG.filter((gap) => gap >= threshold).length;
      const expected = count >= 3 && strong >= Math.ceil(prefixG.length * 0.75);
      assert.equal(rowSplitEligible(bands, 20, cropHeight), expected,
        "row splitting requires at least three strongly separated horizontal bands");
      decisionStates++;
      return;
    }
    for (const h of heights) {
      if (prefixH.length === 0) enumerate(count, [...prefixH, h], prefixG);
      else for (const gap of gaps) enumerate(count, [...prefixH, h], [...prefixG, gap]);
    }
  };
  for (const count of [1, 2, 3, 4]) enumerate(count);
  const proseBands = [
    { x: 0, y: 2, w: 10, h: 8 },
    { x: 0, y: 16, w: 10, h: 8 },
    { x: 0, y: 30, w: 10, h: 8 },
  ];
  assert.equal(rowSplitEligible(proseBands, 20, 60), false);
  const ignoreGapMutant = () => true;
  assert.throws(() => assert.equal(ignoreGapMutant(proseBands, 20, 60), false),
    "a mutant that splits normally spaced lines violates the specification");

  // Verify coordinates, ordering and ownership over varied rows and offsets.
  let splitStates = 0;
  const pageW = 40;
  const pageH = 100;
  for (const count of [3, 4]) {
    const rowHeights = count === 3 ? [5, 8, 10] : [5, 6, 6, 8];
    const rowGaps = count === 3 ? [9, 12, 16] : [8, 10, 11];
    const tuples = (length, domain, prefix = []) => {
      if (prefix.length === length) return [prefix];
      return domain.flatMap((value) => tuples(length, domain, [...prefix, value]));
    };
    for (const hs of tuples(count, rowHeights)) for (const gs of tuples(count - 1, rowGaps)) {
      for (let inkShift = 0; inkShift <= 2; inkShift++) {
        const rgba = makePixels(pageW, pageH);
        const cropW = 13;
        const cropH = 72;
        const bands = [];
        let localY = 3;
        for (let i = 0; i < count; i++) {
          paint(rgba, pageW, 6 + inkShift, 4 + localY, 10 - inkShift, hs[i]);
          bands.push({ x: 1 + inkShift, y: localY, w: 10 - inkShift, h: hs[i] });
          localY += hs[i] + (gs[i] ?? 0);
        }
        const det = { cls: "text_free", x: 5, y: 4, w: cropW, h: cropH, score: 0.77 };
        const before = structuredClone(det);
        const read = (x, y, w, h) => {
          const out = new Uint8ClampedArray(w * h * 4);
          for (let row = 0; row < h; row++) {
            const start = ((y + row) * pageW + x) * 4;
            out.set(rgba.subarray(start, start + w * 4), row * w * 4);
          }
          return out;
        };
        const split = splitTextDetectionRows([det], pageW, pageH, read);
        assert.deepEqual(det, before, "detection input is never mutated");
        assert.equal(split.length, count,
          `expected ${count} row splits for ${JSON.stringify({ hs, gs, inkShift })}`);
        for (let i = 0; i < count; i++) {
          const box = split[i];
          const expectedX = det.x + bands[i].x;
          const expectedY = det.y + bands[i].y;
          assert.deepEqual([box.x, box.y, box.w, box.h],
            [expectedX, expectedY, bands[i].w, hs[i]],
            "each output follows one projected ink row in page coordinates");
          assert.equal(box.cls, det.cls);
          assert.equal(box.score, det.score);
          assert.ok(box.x >= det.x && box.y >= det.y &&
            box.x + box.w <= det.x + det.w && box.y + box.h <= det.y + det.h);
          if (i) assert.ok(box.y >= split[i - 1].y + split[i - 1].h,
            "split row rectangles are disjoint");
        }
        const bubble = splitTextDetectionRows([{ ...det, cls: "text_bubble" }], pageW, pageH, read);
        assert.equal(bubble.length, 1, "dialogue bubbles are never split into rows");
        splitStates++;
      }
    }
  }

  let failedReads = 0;
  const unreadable = { cls: "text_free", x: 2, y: 2, w: 20, h: 70 };
  assert.deepEqual(splitTextDetectionRows([unreadable], 100, 100, () => {
    failedReads++;
    throw new Error("synthetic unreadable crop");
  }), [unreadable]);
  assert.equal(failedReads, 1);
  const oversized = { cls: "text_free", x: 0, y: 0, w: 600, h: 600 };
  assert.deepEqual(splitTextDetectionRows([oversized], 600, 600, () => {
    throw new Error("oversized crop must not be read");
  }), [oversized]);
  assert.throws(() => assert.deepEqual(rowSplitEligible(
    [{ x: 0, y: 4, w: 5, h: 5 }, { x: 0, y: 8, w: 5, h: 5 }, { x: 0, y: 20, w: 5, h: 5 }],
    10, 60,
  ), true), "overlapping bands are rejected");

  const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
  assert.match(main, /import \{ splitImageTextDetectionRows \} from "\.\/detection-rows\.js";/);
  assert.match(main,
    /const splitDets = splitImageTextDetectionRows\(img, dets\);\s*const regions = buildRegions\(splitDets\);/,
    "the detection pipeline must split before building regions");
  return {
    states: projectionStates + decisionStates + splitStates,
    transitions: projectionStates + decisionStates + splitStates,
    projectionStates,
    decisionStates,
    splitStates,
  };
}

/* ---------- 11. Gemini batching, gap detection and bounded completion ---------- */

async function verifyGeminiCompletionPolicy() {
  let batchingStates = 0;
  for (let n = 0; n <= 6; n++) for (let size = 1; size <= 4; size++) {
    const targets = Array.from({ length: n }, (_, i) => ({ id: `t${i}` }));
    const batches = geminiBatches(targets, size);
    assert.deepEqual(batches.flat(), targets, "batching preserves every target exactly once in order");
    assert.ok(batches.every((batch) => batch.length > 0 && batch.length <= size));
    assert.equal(batches.length, Math.ceil(n / size));
    batchingStates++;
  }

  // Opaque crop keys must survive omission without falling back to ordinals.
  let keyedStates = 0;
  for (let n = 1; n <= 4; n++) {
    const keys = geminiVisualKeys(n);
    assert.deepEqual(keys, Array.from({ length: n }, (_, index) => `K${index + 1}`));
    assert.equal(new Set(keys).size, n);
    const mapCount = 4 ** n;
    for (let encoded = 0; encoded < mapCount; encoded++) {
      let value = encoded;
      const raw = {};
      for (let index = 0; index < n; index++) {
        const form = value % 4;
        value = Math.floor(value / 4);
        if (form === 1) raw[keys[index]] = `đúng-${index}`;
        else if (form === 2) raw[String(index + 1)] = `thứ-tự-${index}`;
        else if (form === 3) raw[keys[(index + 1) % n]] = `lệch-${index}`;
      }
      const expected = {};
      for (let index = 0; index < n; index++) {
        if (Object.hasOwn(raw, keys[index])) expected[String(index + 1)] = raw[keys[index]];
      }
      assert.deepEqual(normalizeGeminiKeyedMap(raw, keys), expected,
        "only exact opaque keys have meaning; ordinal and shifted keys never alias");
      keyedStates++;
    }
  }
  assert.deepEqual(geminiVisualKeys(0), []);
  assert.deepEqual(normalizeGeminiKeyedMap({ K1: "x" }, ["K1", "K2"]), { 1: "x" });
  assert.throws(() => assert.deepEqual(
    normalizeGeminiKeyedMap({ "1": "ordinal" }, ["K1"]), { 1: "ordinal" },
  ), "an ordinal response cannot substitute for an opaque crop key");

  // Every numbered key text part must sit immediately before its own crop.
  let requestStates = 0;
  for (let count = 1; count <= 4; count++) {
    const keys = geminiVisualKeys(count);
    const prompt = buildGeminiPrompt({ count, targetLang: "Vietnamese", cropped: true, keys });
    assert.match(prompt, new RegExp(`exactly ${count} separate cropped images`));
    for (const key of keys) assert.ok(prompt.includes(`"${key}"`));
    assert.match(prompt, /full-page context must never supply text or a number for any result/);
    assert.match(prompt, /never copy or guess a number from the full-page context, a page margin, or another crop/);
    assert.match(prompt, /masked full-page context image with all text regions and page margins whited out/);
    assert.match(prompt, /return skip=true instead of guessing a number/);
    assert.throws(() => assert.match(
      prompt.replace(/full-page context must never supply text or a number for any result/, ""),
      /full-page context must never supply text or a number for any result/,
    ), "a prompt allowing page-context text bleed must be rejected");
    const images = keys.map((key, index) => ({
      key,
      dataUrl: `data:image/png;base64,payload${index}`,
    }));
    const parts = buildGeminiParts({ prompt, images });
    assert.equal(parts.length, 1 + count * 2);
    assert.equal(parts[0].text, prompt);
    for (let index = 0; index < count; index++) {
      const label = parts[1 + index * 2];
      const inline = parts[2 + index * 2];
      assert.ok(label.text.includes(`REGION KEY ${keys[index]}`));
      assert.equal(inline.inline_data.data, `payload${index}`);
      assert.equal(inline.inline_data.mime_type, "image/png");
    }
    const swapped = [...parts];
    swapped[2] = parts[4];
    swapped[4] = parts[2];
    assert.throws(() => {
      for (let index = 0; index < count; index++) {
        assert.equal(swapped[2 + index * 2].inline_data.data, `payload${index}`);
      }
    }, "swapping adjacent crop parts must be rejected");
    requestStates++;
  }

  // Exhaust eligibility combinations including duplicate IDs and existing work.
  let eligibilityStates = 0;
  for (let first = 0; first < 4; first++) for (let second = 0; second < 4; second++) {
    const make = (state, id) => ({
      id,
      text: state === 1 ? "already done" : "",
      style: { keep: state === 2 },
    });
    const regions = [make(first, "a"), make(second, "b")];
    const expected = regions.filter((r) => !r.style.keep && !r.text.trim()).map((r) => r.id);
    assert.deepEqual(geminiTargets(regions).map((r) => r.id), expected);
    eligibilityStates++;
  }
  assert.deepEqual(geminiTargets([{ id: "a" }, { id: "a" }, { id: "b" }]).map((r) => r.id), ["a", "b"]);
  const protectedRegion = { id: "x", text: "existing", style: {} };
  const protectedMerge = mergeGeminiResults([protectedRegion], { 1: { src: "new", vi: "overwrite" } });
  assert.deepEqual(protectedMerge, { updates: [], missing: [] });

  // Exhaust every entry shape for three local JSON keys.
  const entryForms = [
    () => undefined,
    () => "Bản dịch",
    () => ({ src: " Nguồn ", vi: " Bản dịch " }),
    () => ({ src: "Nguồn", vi: "   " }),
    () => ({ src: "Nguồn", vi: "" }),
    () => ({ src: "008", vi: "008" }),
    () => ({ src: "", vi: "", skip: true }),
  ];
  let mergeStates = 0;
  for (let a = 0; a < entryForms.length; a++) for (let b = 0; b < entryForms.length; b++)
    for (let c = 0; c < entryForms.length; c++) {
      const forms = [a, b, c];
      const targets = [0, 1, 2].map((i) => ({ id: `t${i}`, text: "", style: {} }));
      const map = { 0: { vi: "wrong index" }, 4: { vi: "wrap-around" } };
      for (let i = 0; i < 3; i++) {
        const entry = entryForms[forms[i]]();
        if (entry !== undefined) map[String(i + 1)] = entry;
      }
      const merged = mergeGeminiResults(targets, map);
      const expectedApplied = forms.flatMap((form, index) =>
        [1, 2, 5, 6].includes(form) ? [index] : []);
      assert.deepEqual(merged.updates.map((update) => update.index), expectedApplied,
        "only nonblank entries at the exact local key are applied");
      assert.deepEqual(merged.missing.map((target) => Number(target.id.slice(1))),
        forms.map((form, index) => [1, 2, 5, 6].includes(form) ? -1 : index).filter((index) => index >= 0),
        "blank, missing and malformed entries remain in the retry set");
      assert.equal(merged.updates.length + merged.missing.length, 3);
      for (const update of merged.updates) {
        assert.equal(update.text, update.text.trim());
        assert.equal(update.source, update.source.trim());
        const form = forms[update.index];
        assert.equal(!!update.preserveOriginal, form === 5 || form === 6,
          "numeric and explicit skip entries must preserve the original pixels");
      }
      mergeStates++;
    }
  assert.throws(() => assert.equal(
    mergeGeminiResults([{ id: "x", text: "", style: {} }], { 1: { vi: " " } }).missing.length, 0,
  ), "a blank Gemini entry cannot be treated as completed");
  const numericMerge = mergeGeminiResults(
    [{ id: "sfx", text: "", style: {} }],
    { 1: { src: "008", vi: "008" } },
  );
  assert.equal(numericMerge.updates[0].preserveOriginal, true,
    "numeric-only output must be converted to keep-original, never painted as text");
  assert.throws(() => assert.equal(numericMerge.updates[0].preserveOriginal, false),
    "painting numeric-only Gemini output must be rejected");

  // Exhaust representative source rows and translation outcomes against an
  // independent standalone-token oracle. A trailing page number is restored
  // exactly once when omitted, and non-tabular text is only trimmed.
  let numericStates = 0;
  const noNumberSources = ["Dialogue", "[Title]", "abc7x", "7x", "x7y", "   "];
  const noNumberTranslations = ["Bản dịch", "  Bản dịch  ", "Bản dịch 69", "", "   "];
  for (const source of noNumberSources) {
    assert.equal(trailingNumber(source), null);
    for (const translation of noNumberTranslations) {
      assert.equal(preserveTrailingNumber(source, translation), translation.trim(),
        "text without a trailing standalone number is not augmented");
      assert.equal(preserveTrailingNumber(source, translation),
        preserveTrailingNumber(source, preserveTrailingNumber(source, translation)));
      numericStates++;
    }
  }
  const pagePrefixes = ["", "Chapter 7 ", "[Title] ", "abc "];
  const pages = ["0", "1", "7", "69", "101"];
  for (const prefix of pagePrefixes) for (const page of pages)
    for (const whitespace of ["", " ", "  \t"]) {
      const source = `${prefix}${page}${whitespace}`;
      assert.equal(trailingNumber(source), page);
      const translations = [
        "Bản dịch",
        "  Bản dịch  ",
        `Bản dịch ${page}`,
        `Bản dịch (${page})`,
        `Bản dịch ${`1${page}`}`,
        "",
        "   ",
      ];
      for (const translation of translations) {
        const trimmed = translation.trim();
        const tokenPattern = new RegExp(`(^|\\D)${page}(?=\\D|$)`);
        const expected = !trimmed ? "" : tokenPattern.test(trimmed)
          ? trimmed : `${trimmed} ${page}`;
        const actual = preserveTrailingNumber(source, translation);
        assert.equal(actual, expected,
          "only an omitted trailing standalone number is appended");
        if (trimmed) assert.match(actual, tokenPattern,
          "the preserved translation always contains the exact source page token");
        assert.equal(preserveTrailingNumber(source, actual), actual,
          "page-number preservation is idempotent");
        assert.deepEqual(numberTokens(translation), translation.match(/\d+/g) || []);
        numericStates++;
      }
    }
  const chapterSevenSource = "Chapter 7 [Miyakanojou-san Has a Poor Sense of Personal Space] 69";
  const chapterSevenTranslation = "Chương 7 [Miyakanojou-san không biết giữ khoảng cách]";
  assert.deepEqual(parseGeminiEntry({
    src: chapterSevenSource,
    vi: chapterSevenTranslation,
  }), {
    source: chapterSevenSource,
    text: `${chapterSevenTranslation} 69`,
  }, "the production Gemini parser restores the omitted page number");
  assert.equal(parseGeminiEntry({
    src: chapterSevenSource,
    vi: `${chapterSevenTranslation} 69`,
  }).text, `${chapterSevenTranslation} 69`, "an existing page number is not duplicated");
  assert.throws(() => assert.equal(
    parseGeminiEntry({ src: chapterSevenSource, vi: chapterSevenTranslation }).text,
    chapterSevenTranslation,
  ), "a response that drops the Chapter 7 page number cannot pass unchanged");
  for (const [entry, expected] of [
    [{ src: "008", vi: "008" }, { source: "008", text: "", preserveOriginal: true }],
    ["008", { source: "", text: "", preserveOriginal: true }],
    [{ src: "", vi: "", skip: true }, { source: "", text: "", preserveOriginal: true }],
  ]) {
    assert.deepEqual(parseGeminiEntry(entry), expected,
      "numeric echoes and explicit skips preserve original artwork");
    numericStates++;
  }
  for (const [value, expected] of [
    ["008", true], [" ００８! ", true], ["8 tuổi", false], ["...", false], ["Bản dịch 69", false],
  ]) {
    assert.equal(geminiNumericOnly(value), expected);
    numericStates++;
  }

  // Execute the actual orchestrator over exhaustive bounded response schedules.
  const validOutcome = (code) => code === 1 || code === 2 || code === 4;
  const runFull = async (n, batchSize, maxPasses, digits) => {
    const targets = Array.from({ length: n }, (_, i) => ({
      id: `t${i}`, source: "", text: "", style: {},
    }));
    const called = [];
    const applied = [];
    const outcome = await translateGeminiTargets({
      targets,
      batchSize,
      maxPasses,
      runBatch: async (batch, meta) => {
        called.push({ pass: meta.pass, ids: batch.map((target) => target.id) });
        const keys = geminiVisualKeys(batch.length);
        const raw = {};
        batch.forEach((target, index) => {
          const code = digits[(meta.pass - 1) * n + Number(target.id.slice(1))];
          if (code === 1) raw[keys[index]] = `Bản ${target.id}`;
          if (code === 2) raw[keys[index]] = { src: `Gốc ${target.id}`, vi: `Bản ${target.id}` };
          if (code === 3) raw[keys[index]] = { vi: "   " };
          if (code === 4) raw[keys[index]] = { src: "008", vi: "008" };
        });
        return { map: normalizeGeminiKeyedMap(raw, keys) };
      },
      applyUpdates: (updates) => {
        for (const update of updates) {
          assert.equal(update.target.text, "", "prior translation must not be overwritten");
          assert.ok(!applied.includes(update.target.id), "each target may be applied once");
          if (update.preserveOriginal) {
            update.target.style.keep = true;
            assert.equal(update.target.text, "", "numeric output must not paint over the source");
          } else {
            update.target.text = update.text;
          }
          applied.push(update.target.id);
        }
      },
    });
    let pending = targets.slice();
    let done = new Set();
    const expectedApplied = [];
    const expectedCalls = [];
    for (let pass = 1; pass <= maxPasses && pending.length; pass++) {
      const before = done.size;
      const next = [];
      for (const batch of geminiBatches(pending, batchSize)) {
        expectedCalls.push({ pass, ids: batch.map((target) => target.id) });
        for (const target of batch) {
          if (validOutcome(digits[(pass - 1) * n + Number(target.id.slice(1))])) {
            done.add(target.id);
            expectedApplied.push(target.id);
          } else next.push(target);
        }
      }
      pending = next;
      if (done.size === before) break;
    }
    assert.deepEqual(called, expectedCalls,
      "retry requests contain only still-missing regions, once per pass, in stable order");
    assert.deepEqual(applied, expectedApplied);
    assert.equal(outcome.translated, done.size);
    assert.deepEqual(outcome.remaining.map((target) => target.id), pending.map((target) => target.id));
    assert.equal(outcome.calls, expectedCalls.length);
    for (const target of targets) {
      if (done.has(target.id)) {
        assert.ok(target.style.keep === true || target.text.length > 0,
          "a completed target is either translated or explicitly kept");
      }
    }
    return { called: called.length, applied: applied.length };
  };
  let scheduleStates = 0;
  for (const [n, batchSize, maxPasses] of [[3, 2, 2], [2, 1, 3]]) {
    const scheduleCount = 5 ** (n * maxPasses);
    for (let schedule = 0; schedule < scheduleCount; schedule++) {
      let value = schedule;
      const digits = [];
      for (let i = 0; i < n * maxPasses; i++) {
        digits.push(value % 5);
        value = Math.floor(value / 5);
      }
      await runFull(n, batchSize, maxPasses, digits);
      scheduleStates++;
    }
  }

  const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
  const geminiSource = readFileSync(new URL("../../src/gemini.js", import.meta.url), "utf8");
  assert.match(main, /import \{\s*geminiTargets,\s*geminiVisualKeys,\s*normalizeGeminiKeyedMap,\s*translateGeminiTargets,\s*\} from "\.\/gemini-batch\.js";/);
  assert.match(main, /const targets = geminiTargets\(page\.regions\)\.filter\(r => !matches\.has\(r\)\);/);
  assert.match(main, /async function buildGeminiCropImages\(page, targets, keys\)/);
  assert.match(main, /await translateGeminiTargets\(\{/);
  assert.match(main, /runBatch: async \(batch\) =>/);
  assert.match(main, /const keys = geminiVisualKeys\(batch\.length\);/);
  assert.match(main, /const images = await buildGeminiCropImages\(page, batch, keys\);/);
  assert.match(main,
    /images: images\.map\(\(dataUrl, index\) => \(\{ key: keys\[index\], dataUrl \}\)\),\s*keys,/);
  assert.match(main, /map: normalizeGeminiKeyedMap\(result\?\.map, keys\)/,
    "Gemini keys must be normalized only from this batch's opaque keys");
  assert.doesNotMatch(main, /function buildNumberedImage/,
    "the overlapping full-page number overlay must not remain");
  assert.doesNotMatch(main, /buildNumberedImage\(/);
  assert.doesNotMatch(main, /const entry = map\[String\(i \+ 1\)\]/,
    "the old one-shot map application must not remain");
  assert.match(geminiSource, /export function buildGeminiPrompt/);
  assert.match(geminiSource, /export function buildGeminiParts/);
  assert.match(geminiSource, /export function geminiContextMaskRects/);
  assert.match(geminiSource, /Return exactly \$\{count\} entries/);
  assert.match(geminiSource,
    /Preserve every standalone number printed below the purple header in its own crop/);
  assert.match(geminiSource,
    /never copy or guess a number from the full-page context, a page margin, or another crop/);
  assert.match(geminiSource, /return skip=true instead of guessing a number/);
  assert.match(main, /geminiContextMaskRects/);
  assert.match(main,
    /for \(const mask of geminiContextMaskRects\(page\.regions, W, H, scale\)\) \{\s*ctx\.fillRect\(/);
  assert.match(main,
    /if \(update\.preserveOriginal\) \{\s*if \(!r\.style\) r\.style = \{\};\s*r\.style\.keep = true;\s*r\.text = "";/);
  assert.match(main,
    /import \{ preserveTrailingNumber \} from "\.\/translation-text\.js";/);
  assert.match(main,
    /const t = typeof out\[i\] === "string" \? preserveTrailingNumber\(r\.source, out\[i\]\) : "";/);
  const auditedStates = batchingStates + keyedStates + requestStates + eligibilityStates +
    mergeStates + numericStates + scheduleStates;
  return {
    states: auditedStates,
    transitions: auditedStates,
    batchingStates,
    keyedStates,
    requestStates,
    eligibilityStates,
    mergeStates,
    numericStates,
    scheduleStates,
  };
}

const results = {
  workspaceRevisions: verifyWorkspaceRevisions(),
  chapterIntegrity: verifyChapterIntegrity(),
  importLoop: verifyImportLoop(),
  imageRetryPolicy: verifyImageRetryPolicy(),
  previewRasterPipeline: await verifyPreviewRasterPipeline(),
  uppercasePolicy: verifyUppercasePolicy(),
  lineWrappingPolicy: verifyLineWrappingPolicy(),
  cleanupPolicy: verifyCleanupPolicy(),
  focusInkPolicy: verifyFocusInkPolicy(),
  fringeCoveragePolicy: verifyFringeCoveragePolicy(),
  adaptiveInkPolicy: verifyAdaptiveInkPolicy(),
  inpaintTexturePolicy: verifyInpaintTexturePolicy(),
  pageKeepPolicy: verifyPageKeepPolicy(),
  detectionRowsPolicy: await verifyDetectionRowsPolicy(),
  tableTypography: await verifyTableTypography(),
  paperGhostPolicy: verifyPaperGhostPolicy(),
  geminiCompletionPolicy: await verifyGeminiCompletionPolicy(),
};
console.log(JSON.stringify({
  model: "translator-workspace",
  method: "exhaustive finite-state exploration and bounded invariant verification",
  results,
  verdict: "PASS",
}, null, 2));
