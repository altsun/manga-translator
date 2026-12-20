# P0 cleanup baseline

[Open the PNG examples and expected images](samples/README.md) for a quick visual check. The executable corpus remains the source of truth.

The [three-mask flat-fill comparison](MASK-COMPARE.md) adds a development-only
contrast-segmentation selector beside the current baseline and line-aware pilot,
with mask labels scored separately from comparable composites.

This benchmark records a baseline before a mask or model change. It does not change cleanup routing or the editor. The source algorithm is Manga Translator 0.14.39, commit `e4285854720b5d1eb296dbb5b49e388cf81435df`; the benchmark commit changes the version metadata per repository policy, but not the cleanup implementation.

## Corpus and protocol

The generator freezes 100 distinct synthetic RGBA crops across plain balloons, reversed lettering, screentone, adjacent art and overlapping region boxes. Each class has 16 development and four reserved cases. Clean artwork and protected-pixel labels are constructed before bitmap glyph stamps are applied on a separate layer. The benchmark does not use private pages, copyrighted fixtures, project archives, credentials or remote models. Use development cases for tuning. Lock the candidate and settings before looking at holdout results. The reserved split is public and reproducible, not blind or representative of real chapter distributions.

`npm run verify:cleanup-baseline` runs the finite fixture and scoring verifiers with no browser or dependencies. The scorer's oracle reconstructs the expected counts from independent symbolic labels; the corpus checker independently scans the RGBA delta, checks label and box relations, and anchors a known glyph by hand. Counts are exact; rounding cannot turn more than 0.5% residual into a pass. Positive controls are complemented by corrupted labels, damaged artwork, surviving ink, directional order restoration and a partial run. These checks are exhaustive *within their stated finite domains*, not a proof of cleanup quality in arbitrary manga.

The stock public CI runner uses its installed Chrome and ChromeDriver without adding a dependency:
```sh
node verification/cleanup-baseline/chromedriver.mjs --split all > baseline.json
```
The runner serves only this benchmark and application JavaScript through a loopback fixture
server, uses a separate denying loopback proxy, and aborts on unexpected fixture requests
or content-security violations. The exact-head CI log retains the per-crop JSON.
Use the optional Playwright runner for a local real browser already installed on the machine:

```sh
python3 verification/cleanup-baseline/browser.py --chromium /path/to/chrome --split all > baseline.json
```

The real browser probe feeds the app's `inpaintImage` through a genuine Canvas, then serializes and decodes the resulting PNG losslessly before measuring it. It uses annotated region boxes, not OCR. It reports accepted, flagged and missed counts and raw per-crop pixel results. “Flagged” means this benchmark could not publish a complete automatic Canvas result, including cases routed to LaMa; it is not a claim that the existing editor presents a review queue. “Missed” means the app would publish a Canvas output that violates the measured residual/protected-pixel condition. Reverse test results, including missing results, are reported separately; reversing the two boxes and restoring a glyph must block a future candidate. Use the gate per crop, not one average that hides damaged regions. No new cleanup strategy passes merely because this benchmark ran.

## Limits and next decision

Lossless byte equality is deliberately exact on the labelled synthetic set. It does not model perceptual similarity: a nearly identical dark glyph can differ from the original bytes, so the separate glyph-not-clean count and human review remain relevant. No end-to-end UI, project archive editing/restore, ordering of an entire chapter, real-art blind review, WASM/WebGPU inference or peak-memory measurement is established here. Timings are browser and hardware dependent and do not enforce a performance threshold.

Once the baseline is captured, compare mask strategies with the reconstruction stage fixed. Keep per-class acceptance coverage at least at baseline so flagging every region cannot pass; refuse protected-pixel changes and order-dependent restoration. Use licensed real-art review and stratified human evaluation before asserting production quality or changing defaults. Keep project files untouched.
