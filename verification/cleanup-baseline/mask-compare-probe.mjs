import { inpaintImage as originalInpaint } from "../../src/inpaint.js";
import { createCorpus } from "./corpus.mjs";
import { lineMask } from "./line-mask.mjs";
import { segmentationMask } from "./segmentation-mask.mjs";
import { measure, wouldPublish } from "./score.mjs";
import { describeSide } from "./line-receipt.mjs";
import {
  canvas, png, rasterShape, read, receipt, same, scoreMask, shapeFromMask,
} from "./flat-probe-helpers.mjs";

const CANDIDATES = [
  {
    id: "line-aware",
    select: ({ f, width, height, box }) => lineMask({ source: f.source, width, height, box }),
  },
  {
    id: "contour-segmentation",
    select: ({ f, width, height, box }) => segmentationMask({ source: f.source, width, height, box }),
  },
];

function summarize(rows) {
  const byCategory = {};
  const addMetrics = (side, metrics, kind) => {
    if (!metrics) return;
    side[kind] ??= { measured: 0 };
    side[kind].measured++;
    for (const [field, value] of Object.entries(metrics)) {
      if (value !== null) side[kind][field] = (side[kind][field] ?? 0) + value;
    }
  };
  for (const row of rows) {
    const category = byCategory[row.category] ??= {
      baseline: { accepted: 0, missed: 0, flagged: 0 },
      strategies: {},
      reasons: {},
    };
    for (const [key, side] of [["baseline", row.baseline], ...Object.entries(row.strategies)]) {
      const bucket = key === "baseline"
        ? category.baseline
        : (category.strategies[key] ??= { accepted: 0, missed: 0, flagged: 0 });
      bucket[side.outcome]++;
      addMetrics(bucket, side.mask, "mask");
      addMetrics(bucket, side.pixels, "pixels");
      if (key !== "baseline" && side.reason) {
        category.reasons[key] ??= {};
        category.reasons[key][side.reason] = (category.reasons[key][side.reason] ?? 0) + 1;
      }
    }
  }
  return byCategory;
}

export async function runMaskComparison(split) {
  if (split !== "dev") throw new Error("mask comparison is development-only");
  const { inpaintImage: instrumentedInpaint } = await import("/src/inpaint-benchmark-variant.js");
  const modelBoundary = new Error("offline benchmark: LaMa required");
  Object.defineProperty(globalThis, "ort", {
    configurable: true,
    get() { throw modelBoundary; },
  });
  const rows = [];
  try {
    for (const f of createCorpus({ split })) {
      const { width, height } = f;
      const src = canvas(width, height);
      src.getContext("2d").putImageData(
        new ImageData(new Uint8ClampedArray(f.source), width, height), 0, 0,
      );
      const regions = f.regions.map(({ x, y, width: w, height: h }) => ({
        x, y, w, h, shape: "rect", rot: 0,
        cls: f.category === "screentone" ? "text_free" : "text_bubble",
        bubble: f.category === "screentone" ? null : { x, y, w, h },
        style: { eraseMode: "text" },
      }));
      const run = async (method, options) => {
        try {
          return await method(src, regions, options);
        } catch (error) {
          if (error !== modelBoundary) throw error;
          return null;
        }
      };
      const original = await run(originalInpaint);
      const plans = [];
      const traced = await run(instrumentedInpaint, {
        flatShape(shape, paper) {
          plans.push({ shape, paper: [...paper] });
          return shape;
        },
      });
      if (JSON.stringify(receipt(original)) !== JSON.stringify(receipt(traced))) {
        throw new Error("Tracing changed the original counters");
      }
      const base = wouldPublish(receipt(original)) ? await png(original.canvas) : null;
      if (base && !same(base, await png(traced.canvas))) {
        throw new Error("Tracing changed original PNG pixels");
      }
      const baselineMask = plans.length === 1 && original?.flat === 1
        ? rasterShape(width, height, plans[0].shape) : null;
      const strategies = {};
      for (const candidate of CANDIDATES) {
        const region = f.regions[0];
        const start = performance.now();
        const selection = f.regions.length === 1
          ? candidate.select({
            f, width, height, box: { x: region.x, y: region.y, width: region.width, height: region.height },
          })
          : { reason: "multi-region-not-supported", mask: null };
        const selectorMs = performance.now() - start;
        let reason = selection.reason;
        let candidatePixels = null;
        let candidateReceipt = null;
        if (selection.mask && !baselineMask) reason = "no-identical-flat-compositor";
        if (selection.mask && baselineMask && base) {
          const shape = shapeFromMask(selection.mask, width, height);
          const applied = rasterShape(width, height, shape);
          if (!same(applied, selection.mask)) {
            throw new Error(`${candidate.id}: candidate shape differs from declared mask`);
          }
          let replacements = 0;
          const patched = await run(instrumentedInpaint, {
            flatShape(_originalShape, paper) {
              replacements++;
              if (!same(paper, plans[0].paper)) {
                throw new Error(`${candidate.id}: flat reconstruction color changed`);
              }
              return shape;
            },
          });
          candidateReceipt = receipt(patched);
          if (replacements !== 1 ||
              JSON.stringify(candidateReceipt) !== JSON.stringify(receipt(original))) {
            throw new Error(`${candidate.id}: candidate modified more than flat shape`);
          }
          candidatePixels = await png(patched.canvas);
          for (let p = 0; p < applied.length; p++) {
            if (!applied[p] && candidatePixels.subarray(p * 4, p * 4 + 4)
              .some((value, index) => value !== f.source[p * 4 + index])) {
              throw new Error(`${candidate.id}: candidate modified a pixel outside its mask`);
            }
          }
        } else if (selection.mask && !reason) {
          reason = "no-published-baseline";
        }
        const metrics = candidatePixels && measure(f, candidatePixels);
        strategies[candidate.id] = {
          ...describeSide(candidateReceipt, metrics, scoreMask(f, selection.mask), reason),
          selectorMs,
        };
      }
      if (!same(read(src), f.source)) throw new Error("input source mutated");
      const baselineMetrics = base && measure(f, base);
      rows.push({
        id: f.id, category: f.category, regionCount: f.regions.length,
        baseline: describeSide(receipt(original), baselineMetrics, scoreMask(f, baselineMask), "model-required"),
        strategies,
      });
    }
  } finally {
    delete globalThis.ort;
  }
  return {
    schema: 2,
    experiment: "flat-mask-comparison-v1",
    split,
    strategies: CANDIDATES.map((candidate) => candidate.id),
    byCategory: summarize(rows),
    rows,
    environment: {
      userAgent: navigator.userAgent,
      sourceBytesPreserved: true,
      model: "NOT RUN",
      wasm: "NOT MEASURED",
      webgpu: "NOT MEASURED",
      peakMemory: "NOT MEASURED",
    },
  };
}
