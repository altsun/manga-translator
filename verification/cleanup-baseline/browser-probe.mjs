import { inpaintImage } from "../../src/inpaint.js";
import { createCorpus } from "./corpus.mjs";
import { measure, verdict, wouldPublish } from "./score.mjs";

function canvas(width, height) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}
function capture(c) {
  return c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
}
async function lossless(browserCanvas) {
  const blob = await new Promise(resolve => browserCanvas.toBlob(resolve, "image/png"));
  if (!blob?.size || blob.type !== "image/png") throw new Error("could not serialize PNG");
  const bitmap = await createImageBitmap(blob);
  try {
    const decoded = canvas(bitmap.width, bitmap.height);
    decoded.getContext("2d").drawImage(bitmap, 0, 0);
    return capture(decoded);
  } finally {
    bitmap.close();
  }
}
function receipt(result) {
  return {
    processed: result.processed,
    skipped: result.skipped,
    flat: result.flat,
    reconstructed: result.reconstructed ?? 0,
    fallback: result.fallback,
  };
}

function assertOutcomes(result, regions) {
  const outcomes = result.outcomes;
  if (!Array.isArray(outcomes) || outcomes.length !== regions.length) {
    throw new Error("inpaint outcomes do not cover the input regions");
  }
  const allowed = new Set(["ignored", "flat", "texture", "model", "fallback", "skipped"]);
  if (outcomes.some((outcome) => !allowed.has(outcome.status))) {
    throw new Error("inpaint returned an unresolved outcome status");
  }
  const processed = outcomes.filter((outcome) =>
    ["flat", "texture", "model", "fallback"].includes(outcome.status)).length;
  const skipped = outcomes.filter((outcome) => outcome.status === "skipped").length;
  if (processed !== result.processed || skipped !== result.skipped) {
    throw new Error("inpaint outcome counts disagree with aggregate counters");
  }
  if (outcomes.some((outcome) => outcome.status === "fallback" && !outcome.review)) {
    throw new Error("fallback cleanup outcome was not marked for review");
  }
}

async function checkFallbackReviewOutcome() {
  const source = canvas(64, 48);
  const ctx = source.getContext("2d");
  ctx.fillStyle = "rgb(250, 250, 250)";
  ctx.fillRect(0, 0, 64, 48);
  ctx.fillStyle = "rgb(12, 12, 12)";
  ctx.fillRect(0, 0, 2, 48);
  const region = {
    x: 6, y: 6, w: 48, h: 32, shape: "rect", rot: 0, cls: "text_free", bubble: null,
    style: { eraseMode: "text", fill: true, keep: false },
  };
  const result = await inpaintImage(source, [region]);
  assertOutcomes(result, [region]);
  const outcome = result.outcomes[0];
  if (result.processed !== 1 || result.fallback !== 1 || outcome.status !== "fallback" ||
      outcome.review !== true || !outcome.shape || outcome.reason !== "fallback-mask") {
    throw new Error("known fallback soft-mask case did not produce a reviewable outcome");
  }
  region.cleanupReview = { status: "kept", reason: outcome.reason, shape: outcome.shape };
  const kept = await inpaintImage(source, [region]);
  if (kept.processed !== 0 || kept.skipped !== 0 || kept.outcomes[0].status !== "ignored") {
    throw new Error("a kept-original review decision was reprocessed");
  }
}

export async function runBenchmark(split) {
  if (!["dev", "holdout", "all"].includes(split)) throw new TypeError("unknown corpus split");
  const corpus = createCorpus();
  const fixtures = corpus.filter(f => split === "all" || f.split === split);
  await checkFallbackReviewOutcome();
  const modelBoundary = new Error("offline benchmark: LaMa required");
  // A lazy ORT lookup occurs only when the actual app pipeline reaches LaMa.
  // No fake inference output or model bytes may contaminate the quality score.
  Object.defineProperty(globalThis, "ort", {
    configurable: true,
    get() { throw modelBoundary; },
  });
  const rows = [];
  try {
    for (const f of fixtures) {
      const source = canvas(f.width, f.height);
      source.getContext("2d").putImageData(
        new ImageData(new Uint8ClampedArray(f.source), f.width, f.height), 0, 0);
      const regions = f.regions.map(({ x, y, width: w, height: h }) => ({
        x, y, w, h, shape: "rect", rot: 0,
        cls: f.category === "screentone" ? "text_free" : "text_bubble",
        bubble: f.category === "screentone" ? null : { x, y, w, h },
        style: { eraseMode: "text" },
      }));
      const evaluate = async (input) => {
        const start = performance.now();
        let result;
        try {
          result = await inpaintImage(source, input);
        } catch (error) {
          if (error !== modelBoundary) throw error;
          return { pixels: null, result: null, reason: "model-required", pipelineMs: performance.now() - start };
        }
        assertOutcomes(result, input);
        const pipelineMs = performance.now() - start;
        const resultReceipt = receipt(result);
        if (!wouldPublish(resultReceipt)) {
          const reason = resultReceipt.skipped > 0 ? "skipped-region" : "empty-result";
          return { pixels: null, result: resultReceipt, reason, pipelineMs };
        }
        const pngStart = performance.now();
        const pixels = await lossless(result.canvas);
        return { pixels, result: resultReceipt, pipelineMs, pngRoundtripMs: performance.now() - pngStart };
      };
      const forward = await evaluate(regions);
      const reverse = regions.length < 2 ? null : await evaluate([...regions].reverse());
      const metrics = forward.pixels ? measure(f, forward.pixels, reverse?.pixels ?? null) : null;
      const { pixels: _forward, ...forwardReport } = forward;
      const reverseReport = reverse && Object.fromEntries(Object.entries(reverse).filter(([key]) => key !== "pixels"));
      rows.push({
        id: f.id, category: f.category, split: f.split,
        regionCount: regions.length, verdict: verdict(forward.result, metrics),
        metrics, forward: forwardReport, reverse: reverseReport,
      });
    }
  } finally {
    delete globalThis.ort;
  }
  const byCategory = {};
  for (const { category, verdict: outcome, metrics, forward, reverse } of rows) {
    byCategory[category] ??= { accepted: 0, flagged: 0, missed: 0, autoPublished: 0,
      modelRequired: 0, glyph: 0, residual: 0, protected: 0, damage: 0,
      reverseScored: 0, restoredOnReverse: 0, reverseUnavailable: 0 };
    const stats = byCategory[category];
    stats[outcome]++;
    stats.autoPublished += Number(outcome !== "flagged");
    stats.modelRequired += Number(forward.reason === "model-required");
    if (reverse && metrics?.restoredOnReverse == null) stats.reverseUnavailable++;
    if (!metrics) continue;
    for (const key of ["glyph", "residual", "protected", "damage"]) stats[key] += metrics[key];
    if (metrics.restoredOnReverse !== null) {
      stats.reverseScored++;
      stats.restoredOnReverse += metrics.restoredOnReverse;
    }
  }
  return {
    schema: 1, split, byCategory, rows,
    environment: {
      userAgent: navigator.userAgent, logicalProcessors: navigator.hardwareConcurrency ?? null,
      navigatorDeviceMemoryGiB: navigator.deviceMemory ?? null,
      backends: { canvas: "measured", wasm: "NOT RUN", webgpu: "NOT RUN" },
      peakMemory: "NOT MEASURED",
    },
  };
}
