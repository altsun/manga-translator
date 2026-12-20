# Cleanup review outcomes and safe merge core

This is the foundation for P0 review routing. It does not change when the
editor publishes cleanup or how a reviewer accepts a candidate yet. It makes
uncertain regions explicit and provides the pixel-level primitive that keeps
unrelated artwork and protected manual edits intact.

`inpaintImage` now returns an `outcomes` array aligned with its input regions.
Each entry is a new plain record, never a region reference:

- `status`: `ignored`, `flat`, `texture`, `model`, `fallback`, or `skipped`.
- `review`: true when the pipeline used its geometric fallback after sparse
  mask analysis failed or skipped an eligible detected-text region.
- `reason`: `fallback-mask`, `legacy-conflict`, `no-supported-mask`,
  `invalid-window`, `empty-model-mask`, or `composite-failed` when applicable.
- `shape`: the applied or proposed mask shape for non-texture outcomes.

The aggregate counters are unchanged. `browser-probe.mjs` now checks on every
baseline run that outcome statuses resolve, match `processed` and `skipped`,
and mark synthetic geometric fallback as reviewable. No model is loaded for
that synthetic case: an opaque boundary artwork component is rejected by the
sparse mask, then a plain majority background fills the fallback box.

`mergeCleanupReviewPixels(base, candidate, mask, protect)` returns a fresh
`Uint8ClampedArray`. Only complete RGBA pixels where `mask` is truthy and
`protect` is falsy come from `candidate`; every other pixel and the input
arrays stay untouched. `test/cleanup-review.test.js` checks all 256 mask x
protect states on four pixels, alpha/RGBA completeness, input immutability,
and closed failures for partial pixels or mismatched dimensions.

Reproduce:

```sh
node --test test/cleanup-review.test.js
node verification/cleanup-baseline/chromedriver.mjs --split dev
```

The browser runner needs an installed matching Chrome/ChromeDriver, as described
in the cleanup baseline README. This is not yet a user-visible review queue,
not a real-art quality result, and not a claim about LaMa output.
