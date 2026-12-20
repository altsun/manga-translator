import { inpaintImage as originalInpaint } from '../../src/inpaint.js';
import { pathShape } from '../../src/regions.js';
import { createCorpus } from './corpus.mjs';
import { lineMask } from './line-mask.mjs';
import { measure, verdict, wouldPublish } from './score.mjs';

function canvas(width, height) {
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  return out;
}
const read = c => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

async function png(c) {
  const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png'));
  if (blob?.type !== 'image/png') throw new Error('PNG unavailable');
  const bitmap = await createImageBitmap(blob);
  try {
    const decoded = canvas(bitmap.width, bitmap.height);
    decoded.getContext('2d').drawImage(bitmap, 0, 0);
    return read(decoded);
  } finally {
    bitmap.close();
  }
}

function rasterShape(width, height, shape) {
  const target = canvas(width, height);
  const ctx = target.getContext('2d');
  pathShape(ctx, shape);
  ctx.fill();
  const bytes = read(target);
  return Uint8Array.from({ length: width * height }, (_, p) => Number(bytes[4 * p + 3] !== 0));
}

function shapeFromMask(mask, w, h) {
  const runs = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w;) {
    if (!mask[y * w + x]) {
      x++;
      continue;
    }
    const start = x++;
    while (x < w && mask[y * w + x]) x++;
    runs.push([start, y, x - start]);
  }
  return { kind: 'runs', x: 0, y: 0, w, h, runs };
}

function scoreMask(f, mask) {
  if (!mask) return null;
  let selected = 0, selectedProtected = 0, untouchedGlyph = 0;
  for (let p = 0; p < mask.length; p++) {
    selected += mask[p];
    selectedProtected += Number(mask[p] && f.protectedMask[p]);
    untouchedGlyph += Number(!mask[p] && f.glyphMask[p]);
  }
  return { selected, selectedProtected, untouchedGlyph };
}

const receipt = r => r && {
  processed: r.processed, skipped: r.skipped, flat: r.flat,
  reconstructed: r.reconstructed ?? 0, fallback: r.fallback,
};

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
        baseline: { mask: scoreMask(f, baselineMask), pixels: baseMetrics, outcome: verdict(receipt(original), baseMetrics) },
        candidate: { mask: scoreMask(f, selection.mask), pixels: candidateMetrics, outcome: verdict(candidateReceipt, candidateMetrics) },
      });
    }
  } finally {
    delete globalThis.ort;
  }
  return { schema: 1, experiment: 'flat-line-mask-v1', split, byCategory: summarize(rows), rows,
    environment: { userAgent: navigator.userAgent, sourceBytesPreserved: true, model: 'NOT RUN', peakMemory: 'NOT MEASURED' } };
}
