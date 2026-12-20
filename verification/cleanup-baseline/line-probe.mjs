import { inpaintImage as originalInpaint } from '../../src/inpaint.js';
import { createCorpus } from './corpus.mjs';
import { lineMask } from './line-mask.mjs';
import { measure, wouldPublish } from './score.mjs';
import { describeSide } from './line-receipt.mjs';
import {
  canvas, png, rasterShape, read, receipt, same, scoreMask, shapeFromMask,
} from './flat-probe-helpers.mjs';

function summarize(rows) {
  const byCategory = {};
  for (const row of rows) {
    const c = byCategory[row.category] ??= {
      baseline: { accepted: 0, missed: 0, flagged: 0 },
      candidate: { accepted: 0, missed: 0, flagged: 0 }, reasons: {},
    };
    for (const key of ['baseline', 'candidate']) {
      c[key][row[key].outcome]++;
      for (const [type, metric] of [['mask', row[key].mask], ['pixels', row[key].pixels]]) {
        if (!metric) continue;
        c[key][type] ??= { measured: 0 };
        c[key][type].measured++;
        for (const [field, value] of Object.entries(metric)) {
          if (value !== null) c[key][type][field] = (c[key][type][field] ?? 0) + value;
        }
      }
    }
    if (row.reason) c.reasons[row.reason] = (c.reasons[row.reason] ?? 0) + 1;
  }
  return byCategory;
}

export async function runLineBenchmark(split) {
  if (!['dev', 'holdout'].includes(split)) throw new Error('compare one named split at a time');
  const { inpaintImage: instrumentedInpaint } = await import('/src/inpaint-benchmark-variant.js');
  const modelBoundary = new Error('offline benchmark: LaMa required');
  Object.defineProperty(globalThis, 'ort', { configurable: true, get() { throw modelBoundary; } });
  const rows = [];

  try {
    for (const f of createCorpus({ split })) {
      const { width, height } = f;
      const src = canvas(width, height);
      src.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(f.source), width, height), 0, 0);
      const regions = f.regions.map(({ x, y, width: w, height: h }) => ({
        x, y, w, h, shape: 'rect', rot: 0, cls: f.category === 'screentone' ? 'text_free' : 'text_bubble',
        bubble: f.category === 'screentone' ? null : { x, y, w, h }, style: { eraseMode: 'text' },
      }));
      const run = async (method, options) => {
        try { return await method(src, regions, options); }
        catch (error) { if (error !== modelBoundary) throw error; return null; }
      };
      const original = await run(originalInpaint);
      const plans = [];
      const traced = await run(instrumentedInpaint, { flatShape(shape, paper) {
        plans.push({ shape, paper: [...paper] });
        return shape;
      } });
      if (JSON.stringify(receipt(original)) !== JSON.stringify(receipt(traced))) {
        throw new Error('Tracing changed the original counters');
      }
      const base = wouldPublish(receipt(original)) ? await png(original.canvas) : null;
      if (base && !same(base, await png(traced.canvas))) throw new Error('Tracing changed original PNG pixels');
      const baselineMask = plans.length === 1 && original?.flat === 1
        ? rasterShape(width, height, plans[0].shape) : null;
      const start = performance.now();
      const selection = f.regions.length === 1
        ? lineMask({ source: f.source, width, height, box: f.regions[0] })
        : { reason: 'multi-region-not-supported', mask: null };
      const selectorMs = performance.now() - start;
      let reason = selection.reason, candidate = null, candidateReceipt = null;
      if (selection.mask && !baselineMask) reason = 'no-identical-flat-compositor';
      if (selection.mask && baselineMask && base) {
        const shape = shapeFromMask(selection.mask, width, height);
        const applied = rasterShape(width, height, shape);
        if (!same(applied, selection.mask)) throw new Error('candidate shape differs from declared mask');
        let replacements = 0;
        const patched = await run(instrumentedInpaint, { flatShape(_originalShape, paper) {
          replacements++;
          if (!same(paper, plans[0].paper)) throw new Error('flat reconstruction color changed');
          return shape;
        } });
        candidateReceipt = receipt(patched);
        if (replacements !== 1 || JSON.stringify(candidateReceipt) !== JSON.stringify(receipt(original))) {
          throw new Error('candidate modified more than flat shape');
        }
        candidate = await png(patched.canvas);
        for (let p = 0; p < applied.length; p++) if (!applied[p] &&
            candidate.subarray(p * 4, p * 4 + 4).some((v, i) => v !== f.source[p * 4 + i])) {
          throw new Error('candidate modified a pixel outside its mask');
        }
      } else if (selection.mask && !reason) {
        reason = 'no-published-baseline';
      }
      if (!same(read(src), f.source)) throw new Error('input source mutated');
      const baseMetrics = base && measure(f, base), candidateMetrics = candidate && measure(f, candidate);
      rows.push({ id: f.id, category: f.category, regionCount: f.regions.length, selectorMs, reason,
        baseline: describeSide(receipt(original), baseMetrics, scoreMask(f, baselineMask), 'model-required'),
        candidate: describeSide(candidateReceipt, candidateMetrics, scoreMask(f, selection.mask), reason),
      });
    }
  } finally {
    delete globalThis.ort;
  }
  return { schema: 1, experiment: 'flat-line-mask-v1', split, byCategory: summarize(rows), rows,
    environment: { userAgent: navigator.userAgent, sourceBytesPreserved: true, model: 'NOT RUN', peakMemory: 'NOT MEASURED' } };
}
