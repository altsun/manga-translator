# Manga Translator roadmap

Updated 2026-12-20 · Baseline [0.14.39](https://github.com/altsun/manga-translator/tree/bb633703e41cddf96cf7f3da8bbbb453da71f152) · Proposed priorities, no release dates

## Who we build for

A Vietnamese editor translating a long-running series should be able to finish the next chapter faster while preserving the artwork, character voices and corrections made in earlier chapters. The first audience is an individual editor working in a browser.

**Primary measure:** median active editing minutes per 100 dialogue regions through approved export. Record processing wait time separately. Compare matched chapters with similar artwork and dialogue density, alternate which version editors use first, and have a second reader review anonymous exports. A speedup only counts if the reviewer finds no increase in artwork damage, clipped text or incorrect forms of address.

## What could set us apart

The [current feature set](README.md) supports the following hypotheses. No head-to-head quality advantage has been measured.

| Available today | Why it matters | How to test the advantage |
| --- | --- | --- |
| Series profiles, pair and group address rules, arc overrides and glossary warnings | The same “I told you” may be “Em đã bảo anh rồi mà” or “Anh đã bảo em rồi mà”. A change of relationship can alter both pronouns midway through a series. | Compare corrections per 100 independently labelled lines with profiles on and off, including reversed speakers and arc boundaries. |
| Manual overrides, source style matching, Vietnamese fonts and reusable projects | Editors can carry decisions forward and retain control when a page needs another pass. | Count repeated formatting edits and lost overrides after reprocessing, saving and reopening. |
| Browser-local processing, optional Gemini, chapter import from manga-reader and portable .mtproj files | An editor can resume a series without a dedicated inference server. Cloud translation and remote imports have separate data flows. | After assets are cached, block external requests and exercise local import, editing, save, reopen and export. Test reader transfer separately. |

The most durable asset is the editor’s reviewed series knowledge. Keep it portable and under the editor’s control. Browser execution and individual models are available elsewhere.

## P0 — Make cleanup trustworthy

1. **Build a baseline before changing models.** Freeze 100 licensed or synthetic crops across plain balloons, reversed lettering, screentones, adjacent line art and overlapping regions. Reserve 20 unseen cases, four per category. Keep source images, clean references, glyph masks and protected artwork labels independent of candidate output. Use synthetic pairs for exact pixel checks and blind review where a real clean reference is missing.
2. **Compare mask strategies.** Run the current algorithm, line-aware connected components and a segmentation-assisted variant on identical inputs. Hold the inpainting stage fixed. Inspect masks separately from final composites to distinguish missing strokes from reconstruction artifacts.
3. **Route uncertain regions to review.** Show the original crop, proposed mask and result together. Allow retry on a copy or keep-original. Reprocessing must preserve hand edits and unrelated regions.

**Proposed gate:** on labelled, automatically accepted cases, leave at most 0.5% of source glyph pixels per crop visibly unchanged where the clean reference differs. Change zero protected pixels in the lossless composite. Report accepted, flagged and missed cases by category. Require automatic acceptance coverage at least as high as baseline, so flagging everything cannot pass. Reject a change that restores a previously erased glyph when region order is reversed. Record latency and peak memory where measurable for WASM and WebGPU separately.

## P1 — Reduce manual lettering and proofreading

- **Fit text to the balloon contour.** Compare per-line available widths with the current box layout. Protect tails, accents, intentional breaks and alignment. Require zero clipped glyphs on the fixture set, check exported images at native size and report font sizes to catch shrink-to-fit regressions.
- **Review Vietnamese dialogue by exception.** Group suspected address conflicts and glossary violations by character pair and arc. Show the matching rule and allow an explicit exception. Preserve manual corrections across profile changes and project round trips. Require zero overwritten corrections and measure false alarms against an editor-labelled set.
- **Benchmark OCR on difficult crops.** Compare Tesseract.js with PaddleOCR by language and text orientation. Track character error rate, cold download size, memory and processing time. Keep the current default until a candidate reduces correction time on supported devices.

## P2 — Connect reading and editing

- **Reader feedback.** Prototype a versioned text layer with stable chapter, page and region identifiers. Open the corresponding region from a reader correction. Reject stale image revisions and expired transfer links. Keep PNG and ZIP export independent of the reader.
- **Speaker suggestions.** Evaluate panel order and speaker attribution separately from listener inference. Include off-panel speech, narration and groups. Show unknown when uncertain. Compare accuracy and abstention rate with human labels before suggesting address rules.
- **Optional experiments.** Evaluate PDF and CBZ import if chapter preparation dominates editing time. Consider a local language model only after measuring device capacity and translation quality against the existing offline path.

## Engineering references

| Question | Projects to study |
| --- | --- |
| Which pixels belong to lettering? | [manga-image-translator](https://github.com/zyddnys/manga-image-translator), [comic-text-detector](https://github.com/dmMaze/comic-text-detector), [comic-translate](https://github.com/ogkalu2/comic-translate) |
| How should lines fit irregular balloons? | [BallonsTranslator](https://github.com/dmMaze/BallonsTranslator) |
| Which operations fit in a browser? | [ComicTL](https://github.com/kiuyha/ComicTL), [Manju](https://github.com/Vicfou-dev/manju) |
| How can speech and text be linked to the page? | [MAGI](https://github.com/ragavsachdeva/magi), [mokuro](https://github.com/kha-white/mokuro) |

Review code, model and dataset licenses separately before reuse. Keep private pages and credentials out of benchmark artifacts.

## Evidence and decisions

Start with the [P0 cleanup benchmark](verification/cleanup-baseline/README.md). Record the baseline commit, fixture manifest, independent labels, browser and hardware, raw counts by category and failure examples. Include a known-good clean composite and deliberate defects such as a residual stroke, a damaged border and an overwritten manual edit. Verify that each defect fails its intended check. Pair finite invariant checks with real browser exports and human review.

After each experiment, link the evidence here and record **adopt**, **revise** or **defer**. Reorder the next milestone using measured editing time and review errors.

- [Frozen flat line mask, Chrome development and reserve receipts](verification/cleanup-baseline/LINE-MASK.md): advance to read-only real-page validation; **defer** use in the app until real artwork and unchanged fallback are verified.
- [Three-mask flat-fill comparison on development crops](verification/cleanup-baseline/MASK-COMPARE.md): contrast segmentation matches all 64 single-region development masks and all 32 comparable flat composites; **advance** to a fresh reserve and read-only real-page validation, **defer** runtime routing until both are verified.
- [Cleanup review outcomes, safe merge and review flow](verification/cleanup-review/README.md): fallback and skipped regions are marked for review; the modal shows original/mask/result and supports accept, keep-original and retry-on-copy. **Adopt** the review boundary for uncertain synthetic cases; verify against fresh real pages before calling cleanup trustworthy.
- [Difficult-crop OCR benchmark](verification/ocr-benchmark/README.md): Tesseract.js vs dev-only PaddleOCR 3.8 on 12 synthetic en/vi/ja crops (plain, low-contrast, rotated/vertical, small). PaddleOCR improved overall English and Vietnamese mean CER only when rotated cases were included (on the nine horizontal crops Tesseract.js had mean CER 0 vs PaddleOCR 0.0333), and cost ~27× model bytes, 4–6× RSS and much slower crop inference; rotated/vertical remained poor for both. **Defer** runtime adoption; keep Tesseract.js default and validate on editor-labelled real crops before changing it.
- [Reader feedback text layer prototype](verification/reader-feedback/README.md): versioned one-way layer with stable chapter/page/region identifiers, image revision checks, expiring `readerFeedback` links, and editor target selection; stale revisions, expired links, wrong project and missing targets are rejected, and PNG/ZIP export stays independent. **Adopt** for a local prototype; live reader route/signature service and multi-editor sync remain future work.
- [Speaker suggestion prototype](verification/speaker-suggestions/README.md): separate speaker/listener evaluation on 12 synthetic editor-labelled regions with off-panel, narration, group and multi-character abstentions; abstained regions clear turn context. With panel order, speaker answered 6/12 at 1.0 accuracy and listener 1/12 at 1.0; without it speaker answered 8/12 at 0.875. **Defer** applying suggestions to address rules; gather a larger human-labelled set and keep unknown when uncertain.
- [Optional experiments decision record](verification/optional-experiments/README.md): PDF/CBZ import awaits a measured chapter-preparation-time breakdown; local language-model evaluation awaits device capacity and translation-quality measurements against the existing Transformers.js opus-mt offline path. **Defer** both; no new importer/runtime/dependency is introduced.
