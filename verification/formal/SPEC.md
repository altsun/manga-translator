# Formal verification: client workspace, cleanup and text-case policies

This directory contains executable finite-state models for the stateful behavior changed by the
multi-chapter project, `manga-reader` transfer work, automatic uppercase policy, detected-text
cleanup fallback, multi-row detection splitting, Gemini completion retries and the per-page
keep-original policy, adaptive light-on-dark cleanup, source lettering color/outline/italic
matching, together with automatic flat-paper repair of stale page-number residue
in saved clean layers. The models are deliberately smaller than
production state spaces, but preserve every safety-relevant transition. They are checked by an
exhaustive transition explorer written in plain Node.js (no external solver).

Project-wide typography precedence (manual > source-detected > project default
> app default) is specified in `project-style.md` and checked independently by
`check-project-style.mjs`.

## Reproduce

```powershell
node --version
npm run verify:formal
```

The checker prints JSON with state/transition counts and `"verdict": "PASS"`. A violated invariant
throws with the shortest action trace that reaches it.

## Explicit specification and implementation mapping

| Model (`check-workspace.mjs`) | Code under verification | Required safety properties |
| --- | --- | --- |
| `workspaceRevisions` | `src/workspace.js` `writeProject`, revision check and per-project transaction | A save commits only if the tab's expected revision equals the current revision; a rejected stale write changes neither project rows nor tab expectations; a committed value is visible immediately; the writer advances its revision; saving one project never mutates another project; a stale other tab remains detectably stale. |
| `chapterIntegrity` | `src/workspace-model.js` chapter/page transitions and `src/transfer-import.js` replacement gate | A page can fill only its own pending slot; existing page slots and translation state are never overwritten by normal fill/bulk-fill; changed source snapshots are a no-op without explicit confirmation; an explicit replacement invalidates all old slots and translations; manual input switches to a manual chapter and cannot mutate reader pages, translations or fingerprint. |
| `importLoop` | `src/transfer-import.js` `importReaderChapter`/`importReaderChapters` | Successful pages are persisted and never overwritten on retry; failed pages remain visible gaps; a fatal transfer/quota error stops all later page transitions; no transition is enabled after a fatal stop. |
| `imageRetryPolicy` | `src/image-fetch.js`, `fetchImageBlob`, `fetchDirect`, `imgToBlob` in `src/main.js` | A retryable first failure gets exactly one retry on the same strategy; terminal errors or a failed retry move to the next strategy; a strategy gets at most two calls; success terminates the loop; when the public proxy switch is off, `images.weserv.nl` is absent from the strategy list and no external proxy call can occur. |
| `previewRasterPipeline` | `src/preview-downsample.js`; `previewRasterSize`, `downsamplePreview`, and the compare renderer in `src/main.js` | Preview dimensions follow `min(1, scale × DPR)`, are positive, and never upscale beyond the native page. Native-size previews do no resampling. Minified previews request successive high-quality bitmap halvings following a monotone plan that reduces each axis by at most 2× per step and ends at the exact target; every owned bitmap is closed. Rejected/unavailable bitmap resizing falls back to an alpha-weighted area filter whose output is checked against an independent oracle over every source/target pair in a bounded pixel domain. Export continues to use the native-resolution renderer. |
| `uppercasePolicy` | `src/text-case.js`; `regionTextTransform` in `src/regions.js`, `computeLayout` in `src/render.js`, and the uppercase controls in `src/main.js` | Only cased letters vote: at least one uppercase cased letter and no lowercase cased letter selects uppercase; digits, punctuation and uncased scripts neither enable nor disable it. Automatic mode resolves to uppercase exactly for all-caps sources and normal otherwise; manual mode preserves the selected transform; resolving a transform never mutates stored style; uppercase applies to the complete prefixed/suffixed translation. |
| `lineWrappingPolicy` | `src/regions.js` `wrapText`/`fitText`, shared by `computeLayout` in `src/render.js` and the preview/export drawing paths | Ordinary and fixed-size wrapping keep every non-whitespace, non-hyphenated token indivisible; existing hyphens are their only soft break points. During auto-fit, sizes at or above 80% of the original cap are accepted only with intact tokens. If none fits, sizes down to the minimum may use one automatically inserted line-final `-` for a token of at least eight graphemes without an existing hyphen, with at least three graphemes on both sides. If the whole letter core parses as romanized Japanese mora (Hepburn plus common Nihon-shiki aliases, macron/combining-mark normalized), only cumulative mora boundaries are eligible; otherwise the boundary nearest equal measured widths and then nearest the midpoint is chosen. A recognized Japanese name never falls back to a non-mora cut merely to use a larger font. Removing line-final inserted hyphens recovers every input character; short words, numbers, fixed-size text and tokens with existing hyphens receive no inserted hyphen. If no layout fits, minimum-size layout is returned with `overflow: true`. |
| `cleanupPolicy` | `src/cleanup-policy.js`, `src/detected-fill.js`, `src/inpaint.js`, and `src/render.js` | Analysis context is clamped to the page, contains the full visible detected region and reports a nonnegative focus rectangle in crop coordinates. Every eligible detected text region has a bounded geometric fallback. A nonempty sparse run list wins; a missing/empty mask or unreadable sample selects the fallback instead of `none`; disabled/kept/untranslated preview regions never paint. The production paths never return to the old silent `!runs` skip. |
| `focusInkPolicy` | `src/ink-mask.js` focus-bounded component selection | For every bounded interior dark component and focus rectangle, a component entirely outside focus is rejected; an admitted in-focus component yields exactly its in-crop one-pixel halo; omitting focus covers the full crop. |
| `fringeCoveragePolicy` | `src/ink-mask.js` neutral fringe, `src/flat-paper.js`, and `src/paper-ghost.js` | For every opaque neutral tone from 0–255 at the second cardinal step from admitted ink, tones ≤175 remain admitted ink, tones 176–244 enter only the inpaint fringe, and tones ≥245 (paper) never enter from fringe expansion. The boundary is exhaustive over gray, translucent and colored variants; translucent or chroma-spread pixels cannot enter as fringe. On a verified flat-paper crop, connected antialias pixels throughout 226–244 belong to the paint runs and the observed paper tone is selected. Saved clean-layer residue at the same outer fringe is repaired while unrelated marks remain byte-identical. |
| `adaptiveInkPolicy` | `src/ink-mask.js` light-lettering route, outlined-dark route and `src/inpaint.js` production call | On dark cropped artwork, bright glyph interiors inside the focus—including valid single-pixel i-dots—are selected, their square dilation covers the specified 2-pixel preview reach or 4-pixel LaMa outline reach, and the full light mask stays below 48% of the crop; border-connected bright artwork and oversized bright cores are rejected; the legacy dark-on-light path keeps priority and byte-identical runs. Under `adaptivePolarity`, a crop rejected by the paper-brightness gate retries the same bounded dark-component selection with the gate relaxed and keeps the wider of the dark/light candidates; when the admitted dark ink carries a near-white inner ring (layer 2 at least 80% near-white) that falls by at least 25 percentage points by rings 5–6, a square dilation of at most four pixels capped at 60% of the crop covers the white halo too. The non-adaptive path and plain-paper tight masks stay byte-identical. The production inpaint call must pass `adaptivePolarity: true`; removing it is rejected by the wiring mutant. |
| `inpaintTexturePolicy` | `src/inpaint-texture.js` and sparse-run compositing in `src/inpaint.js` | Crop-relative runs project exactly into the clamped native window. Feather alpha is 255 inside the mask, fades linearly over the configured 1–2 pixel outer ring, and is zero beyond it. Compositing copies modeled pixels exactly inside the mask, accumulated pixels byte-identically outside the feather, and exact weighted blends on the ring. Grain restoration uses only clean high-pass residuals sampled at least one pixel beyond the guarded halo, never the masked/guard pixels or their 3×3 neighborhoods; delivered grain is zero-mean, clamped to `maxResidual`, leaves non-mask bytes identical, and is identically zero on uniform backgrounds. Production wiring must project runs, restore native grain, composite on the accumulated page with `feather: 1`, write the pixels back, and bypass the exact rectangle clip for sparse runs. |
| `pageKeepPolicy` | `src/page-policy.js`; keep-original branches in `src/main.js`, `src/project.js` and `src/workspace-model.js` | Toggling keep-original changes only that page's flag and preserves saved clean layers, translations and all other pages. Kept pages are ineligible for single and batch automation, appear only in the unfiltered or keep-original page lists (never the AI filter), and both preview and PNG export select the original image with no regions, no erase skip and no translation overlays even when a clean layer exists. Normal pages retain the clean-layer/translation pipeline. Legacy/malformed values normalize to false idempotently. |
| `brushSurfacePolicy` | `src/brush-surface.js`; `toImageCoords`, brush preview/pointer/commit helpers in `src/main.js`; result stage markup in `index.html`; translated guide pointer rule in `src/style.css` | Brush strokes may start on either the original or translated pane. Each pointer is mapped from the pressed pane's own stage rectangle into page coordinates; moves stay in that pane, and both previews share the page-coordinate stroke list. The translated brush preview appears only while brush mode and compare are active; the original preview remains available in single-pane mode. Applying the brush selects the saved clean layer or original page raster, never the translated preview. |
| `detectionRowsPolicy` | `src/detection-rows.js`; `splitImageTextDetectionRows` in the `src/main.js` detection pipeline | Only tall standalone `text_free` detections whose pixels contain at least three strongly separated horizontal ink bands are split. Detached accents are merged into their glyph band; normal line spacing, speech bubbles, invalid/over-budget/unreadable crops and existing detection input are preserved. Repeated, overlapping row and cell hypotheses are reconciled before NMS as described below. When at least three complete rows establish a recurring three-or-more-column matrix, a row whose single box spans adjacent inferred column gutters is split only at real whitespace of at least `max(11px, 0.5 × ink-band height)` nearest each inferred boundary. Missing cells are never invented, ink is never cut, and every emitted row stays inside its source detection, owns exactly one projected ink band without overlapping a neighbor, and retains class and score; no input object is mutated. |
| `tableTypography` | `src/table-title-layout.js` and shared render/preview paths | For bounded, horizontal contents with repeated Chapter / Title / Page columns, recover eligible partial rows, infer only a supported source edge, and select the largest safe one-line font shared by all feasible automatic cells of each column. Independent oracle enumerates ink and clipping-frame positions inside fixture-defined row slots instead of reusing the fitter. Explicit overrides, unsupported pages, and project geometry remain unchanged. Non-vacuity: increasing-number fixture with variable-width columns and missing/bad OCR labels plus eligible and unfit text. Also checks an archived title+page region with independent glyph slots for both projected fragments: the terminal page token must be separated from words in both strings, match in source and translation, and lie between neighboring page numbers; source OCR may carry a damaged closing delimiter before whitespace or trailing punctuation, and the padded box may extend up to 1.25 median row heights past the rail. Explicit left alignment joins only a geometrically left column; right and mismatched alignment keep the legacy path. The original strings and single region persist unchanged, and the whole row falls back for uncertain numbers, manual placement, a moved obstruction, or an unfit fragment. Rejects forced center, independent sizing, ignored obstacles and overrides, disabled planner, omitted partial-row recovery, unconstrained numeric inference, attached word digits, an intact-delimiter requirement, rejection of an OCR trailing mark, a tighter rail bound, mismatched explicit alignment and dropped-suffix mutations. Limits: synthetic scalable font and finite geometry only, not arbitrary OCR, app state, or font engines; native Chromium is checked separately. |
| `paperGhostPolicy` | `src/paper-ghost.js`, `src/flat-brush-policy.js`, and the saved-clean-layer path in `src/render.js` | Only eligible detected rectangular page-number labels, or legacy title+page cells ending in the same number in source and translation, may enter automatic residue repair. The source glyph footprint, its four-neighbor halo and the bounded two-step neutral antialias fringe below 245 bound every candidate write. On the saved clean layer, every selected pixel must be opaque and neutral, and its external 8-neighborhood must be opaque uniform near-white paper; then only selected dark pixels become the observed paper tone. Textured, colored, translucent, empty-source or unreadable crops fail closed without mutating either raster. Repair executes after Keep restoration and before translated typesetting, and never mutates stored source/clean rasters. |
| `geminiCompletionPolicy` | `src/gemini-batch.js`, `src/translation-text.js`, `src/gemini.js`, and the Gemini plus offline translation paths in `src/main.js` | Targets are unique, non-kept and untranslated regions. Requests contain every pending target once in stable order and at most the configured batch size. Every crop image follows a text part naming its exact opaque `K` key, and the crop header repeats that key; JSON keys are normalized only from those exact keys, never from ordinals, visible crop numbers or shifted positions. Numeric preservation is explicitly scoped to numbers printed inside the same crop; the optional full-page context white-outs every detected region and all outer page margins, and may never supply text or a number to any result. Missing, malformed, blank or renamed responses remain missing and never alias or overwrite existing work. Numeric-only and explicit skip responses never become painted text: they convert the target to keep-original, preserve its source pixels and enter neither translation memory nor font matching. If a source row ends in a standalone integer page number and the returned translation omits that exact numeric token, the token is appended once; existing tokens and non-tabular text are unchanged. Each pass retries only still-missing targets, stops when a pass makes no progress or after the bounded pass limit, and reports completion only when the remaining set is empty. Manual translation writes each successful batch. Automatic translation stages batches and publishes accepted results only while the page and its inputs remain current; accepted manual batches survive a later request failure. |

### Fork repository metadata

`verification/formal/check-fork-metadata.mjs` specifies that the canonical app-owned repository URL is
exactly `https://github.com/altsun/manga-translator`. The `#appVersion` anchor in `index.html` must
be present once, use that URL, open in a new tab, and retain `noopener` and `noreferrer`. Every
tracked product file outside `verification/` and `test/` must contain no upstream repository slug,
and every GitHub `manga-translator` repository URL found there must equal the canonical fork URL.
`package.json` and `src/version.js` must also expose the same SemVer value. The URL predicate is
exhaustively checked over 120 nearby scheme, host, owner, repository-name, and suffix variants;
the production surfaces are then audited directly. Negative cases reject HTTP, lookalike hosts,
the upstream owner, alternate repository names, `.git` and trailing-slash forms, and the checker
requires at least one observed canonical link so the audit cannot pass vacuously.

The chapter model uses three slots and bounded manual additions, the revision model uses two
projects/two tabs with revision bounded at two, and the import model uses one chapter of three
pages. The preview model exhaustively enumerates 8 × 8 native dimensions × 8 scales × 9 DPR values
for sizing, 12 × 12 × bounded-target pairs for the production halving planner, and every
source/target pair up to 5 × 5 pixels against an independent alpha-weighted box-filter oracle.
The uppercase model enumerates every string of length 0–3 over a ten-class Unicode alphabet
(uppercase/lowercase Latin and Vietnamese, `ß`, titlecase, uncased CJK, digit, space, punctuation)
against all automatic/manual transform states: 8,888 states. The line-wrapping model exhaustively
checks 42,588 two-token atomic word/prefix/width combinations, 16,200 hyphenated compounds,
26,572 direct automatic-hyphen layouts, 98,112 hybrid auto-fit name/width/height/preferred-size
states, 24,480 direct Japanese-mora layouts, 24,576 Japanese hybrid auto-fit states, and 72
screenshot-phrase layouts against independent token-preservation, balanced-split and sizing
oracles. Japanese states are all 2–5 mora strings over two four-mora alphabets for direct wrapping
and all four-mora strings for auto-fit, with their expected cumulative boundaries supplied
independently to the oracle. Three mutants (two character-splitting and one shrink-only) are
rejected.
The cleanup model enumerates 4,050
bounded page/region/context geometries plus 144 eligibility states and 10 mask/fallback choices:
4,204 states. The focus model exhaustively checks 70 interior component positions × 180 focus
rectangles = 12,600 states. The fringe model exhausts all 256 tones × 3 opacity/chroma variants =
768 states at the outer cardinal step, 19 flat-paper continuity states over tones 226–244 and
19 saved-ghost continuity states over the same band = 806 states, with two negative controls
rejecting the old 225 cutoff and an unbounded expansion into paper at 245. The adaptive-ink model
exhausts 3 background tones × 3 fill x positions × 3 y positions × 3 widths × 3 heights ×
4 outline widths × 2 reaches = 1,944 light-on-dark states, plus border-artwork, oversized-core,
dark-on-light priority and production-wiring negative controls. The inpaint-texture model exhausts
1,920 run-to-window projections, 1,536 feather-alpha states, 1,536 feathered composites
(18,294 partial-blend witnesses), and 1,023 grain states (6816 bounded nonzero deltas), including
all 511 nonempty 3×3 mask subsets for contamination isolation, plus 4,050 two-tile schedules
with 2,344 stale-source witnesses. Seven negative controls include the old production wiring. The page keep-original
model enumerates every two-page combination of
keep flag × clean layer present/absent × saved translation work present/absent = 64 states and
9 actions per state (576 transitions), with negative controls for non-boolean legacy values and a
render policy that ignores the flag; it also exhaustively checks all 8 page states × 8 list
filters. Negative controls also assert that uncased sources are not all-caps, that context outside
focus is excluded, and that the former `!runs` skip cannot satisfy the fallback invariant.

The detection-row model exhaustively checks both polarities of every background-majority
row-occupancy pattern in a 5×12 crop (3,172 states), 91,060 abstract band/gap decisions and
21,465 page-coordinate split cases. Its matrix companion checks 408 states over two title widths,
two ink polarities, four row positions with separate, title+page, chapter+title or full-row
merged boxes, three detector paddings and both input orders; 288 witnesses exercise a split row.
Negative controls reject skipping gap separation, failing to merge detached accents, splitting
a speech bubble, overlapping output rows, reading oversized crops, omitting a matrix split,
clipping a cell and spilling across baselines. The Gemini completion model exhaustively checks 28 batch plans, 340 opaque-key
normalization maps, 4 crop-part association cases, 16 target eligibility states, 343 local JSON
entry-shape combinations, 458 numeric preservation/guard cases and 31,250 bounded response
schedules for the actual orchestrator: three targets in size-two batches over two passes, plus
two targets in size-one batches over three passes. Response outcomes include string/object
success, numeric-only keep-original, explicit skip, blank and omission; negative controls reject blank-as-success, ordinal fallback,
adjacent crop swapping, shifted-key application, overwriting applied work and dropping the
Chapter 7 page number. The paper-ghost model exhausts all 511 nonempty subsets of a 3×3
source-glyph domain on a 9×7 crop across ghost-present, already-clean, colored, translucent and
textured-paper variants: 2,555 states. The independent oracle derives the four-neighbor source
halo and external 8-neighbor paper ring from the labelled glyph set, then specifies the exact
repaired raster or fail-closed null result. An unrelated dark mark outside the glyph footprint
must remain byte-identical.

The translation-profile checker (`check-translation-profile.mjs`, detailed in
`translation-profile.md`) exhaustively verifies 2,797 states: idempotent normalization, address
rule precedence over all 64 subsets of six representative rules, chapter-phase overlap,
locked/soft glossary and address validation without rewriting, 2^7 profile-change impact
worlds with manual-edit protection, manual chapter-note precedence, locked/preferred prompt
partitioning, optional masked whole-page context/crop association and exhaustive 144-state
context-mask coverage over page dimensions, scales and region subsets. Five negative controls reject tier-blind selection, manual invalidation,
warning-driven rewriting and unmasked margin/region bleed.

The export-review checker (`check-export-review.mjs`) directly executes the two production
review-gate helpers extracted from `src/main.js`. It exhausts 480 page/region selection states
and 960 confirmation outcomes over proceed/cancel decisions, pending and keep-original pages,
kept regions, blank text, already accepted regions, warning/stale flags and malformed keep
values. A multi-region witness verifies one confirmation covers every and only pending region
without changing excluded state, and static call-order checks verify both PNG and ZIP handlers
confirm before encoding or downloading. Five behavior mutants and one missing-wiring mutant are
rejected.

## Tool and result

- Tool: plain Node.js executable model checker `verification/formal/check-workspace.mjs`.
- Method: exhaustive breadth-first exploration of the explicit transition relation for stateful
  policies, plus direct bounded exhaustive invariant checking of production preview sizing,
  row-projection/splitting, Gemini batching/orchestration and export profile-review gating.
- Fork metadata checker: `verification/formal/check-fork-metadata.mjs` runs first in
  `npm run verify:formal`; it reports PASS for 120 URL-policy states, the tracked product-surface
  audit, the exact `#appVersion` link, and synchronized version sources.
- Source-style checker: `verification/source-style/check.mjs` is also part of
  `npm run verify:formal`; it reports PASS for 2,278 states covering fill/outline color,
  outline width, italic shear, manual-lock protection, archive normalization and wiring.
- Project-style checker: `verification/formal/check-project-style.mjs` is part of
  `npm run verify:formal`; it reports PASS for 9,440 states covering exhaustive four-layer
  precedence, project-default reconciliation, source/font detection ownership, legacy migration
  and editor wiring, with 6 rejected negative-control mutants.
- Checked properties: the rows in the table above; the current run reports PASS for
  `brushSurfacePolicy` (6 surface-admission states, 3,840 pane-to-page coordinate states, 24 visibility
  states, 4 commit-target states, 7 production wiring bindings and 9 rejected mutants),
  `uppercasePolicy` (8,888 states), `lineWrappingPolicy` (232,600 states and 3 rejected mutants),
  `cleanupPolicy` (4,204 states), `focusInkPolicy`
  (12,600 states), `fringeCoveragePolicy` (806 states, 2 rejected mutants),
  `adaptiveInkPolicy` (1,944 states, 1,458 outline witnesses, 4 negative controls), `pageKeepPolicy`
  (64 states, 576 transitions), `detectionRowsPolicy`
  (115,697 states plus 2,048 table-ownership and 408 matrix-normalization states),
  `tableTypography` (3,240 states, 1,620 merged-row states and 16 negative controls),
  `paperGhostPolicy` (2,555 states and 3 rejected mutant controls),
  `geminiCompletionPolicy` (32,439 states),
  `translationProfilePolicy` (2,797 states, 5 rejected mutants, including 144 context-mask states),
  and `exportReviewPolicy` (480 selection states, 960 confirmation outcomes, one bulk witness,
  two handler-order checks and six rejected mutants).
- Native inpaint texture checker: `inpaintTexturePolicy` reports PASS for 6,015 states,
  18,294 partial-blend witnesses, 6,816 bounded grain deltas, 6 production wiring bindings and
  5 negative controls.
- Run command: `npm run verify:formal`.

## Assumptions and limits

- IndexedDB is assumed to provide atomic read-write transactions, transactional rollback/abort,
  and the snapshot isolation behavior used by `writeProject`. The model checks the algorithm's
  revision protocol, not Chromium's storage engine.
- A random 128-bit revision collision is assumed not to occur; crypto randomness quality itself
  is outside the finite model.
- `structuredClone`/Blob durability, browser memory limits and DOM rendering are outside these
  models. They are exercised by unit tests and the Chromium smoke checks, which are not substitutes
  for the proofs above.
- `createImageBitmap`, Canvas2D drawing, and browser presentation are environmental raster
  operations. The preview model proves dimension, route, quality-argument, halving-plan,
  monotonicity, bitmap-close, and area-filter arithmetic properties; native browser pixel output
  and GPU behavior remain outside the model and are checked separately in Chromium.
- Network CORS behavior and the external `images.weserv.nl` availability are environmental; the
  model proves only that the policy never selects it while disabled and bounds retry behavior.
- Unicode case mapping is checked over the finite representative alphabet above with an
  independent cased/uppercase oracle, not over a full Unicode conformance corpus. Font glyph
  availability and browser `toUpperCase()` implementation remain environmental.
- Line wrapping is checked over a finite representative alphabet and deterministic half-em
  metrics. CJK code points are individual tokens by construction. Non-hyphenated words stay
  indivisible down to the fixed 80% readable-size ratio and may then receive one balanced
  mechanical hyphen at a grapheme-letter boundary. A romanized Japanese-looking letter run is
  restricted to boundaries in the fixed Hepburn/Nihon-shiki-derived mora inventory; the model does
  not claim full Japanese orthography, name-specific readings, rendaku/long-vowel linguistic
  analysis, the same behavior for Thai or other unspaced scripts, arbitrary Unicode line-break
  classes, real browser font metrics or rasterization quality. An unparsable or nonstandard
  romanization uses the generic balanced-letter rule. Auto-fit proves only its bounded size search,
  split eligibility and overflow result, not that the chosen breakpoint or optical size is
  aesthetically ideal.
- Cleanup verification proves geometry, eligibility and routing properties. It does not recognize
  glyphs or prove that LaMa restores artistic detail; the bounded fallback guarantees removal of
  the original text box, while browser pixels, texture appearance and ONNX inference quality remain
  outside the finite model and are covered only by unit/synthetic checks.
- Fringe coverage remains bounded to opaque neutral pixels within two cardinal steps of admitted
  ink and below the paper threshold 245. The model proves that the 226–244 band is no longer
  omitted and that verified flat-paper and saved-ghost routes consume it; it does not prove
  arbitrary JPEG ringing, multi-step blur, colored antialias or neural reconstruction quality.
  The adaptive ink model separately proves bright-component selection and bounded dilation for
  light lettering on dark crops; it does not recognize glyphs, detect outlines wider than the
  configured reach, or prove LaMa texture reconstruction quality. Native grain restoration copies
  measured high-frequency residuals from clean neighboring background, so it preserves texture
  statistics and prevents the mask-shaped smooth halo, but it cannot recover the exact original
  random grain or structures hidden fully beneath glyphs. LaMa's low-frequency color/detail bias
  remains a model limitation; feathered compositing only hides the seam.
- The page keep-original model verifies the shared policy, automation eligibility and production
  call-site wiring. IndexedDB/archive field round-trips and chapter-bar control geometry are outside
  this finite-state model and are exercised by unit tests and `verify:controls`.
- The export-review model treats the browser `confirm` answer and `schedulePersist` callback as
  environmental inputs. It proves selection, cancellation, per-region acceptance, single-pass
  persistence and handler call order over its finite domain; native dialog rendering, IndexedDB
  commit timing and actual encoder completion remain outside the model.
- Row splitting presumes a standalone horizontal-text crop has a mostly uniform background and
  sparse ink, at most 262,144 pixels per read and at most 200 projected rows per crop. The model proves projection,
  separation, coordinate containment and non-mutation over its finite domains; it does not prove
  detector recall for a row the detector never found, text semantics, real anti-aliased font
  metrics or GPU/Canvas rasterization.
- Matrix normalization presumes at least three complete horizontal `text_free` rows with at least
  three aligned, horizontally disjoint cells and positive column gutters. A candidate row must
  cover all inferred slots in order, and a merged box is split only at an internal zero-run of at
  least `max(11px, 0.5 × height)`; no cell is synthesized for a missing column. The finite model
  proves coverage, non-overlap and non-mutation for its bounded geometries; detector recall,
  arbitrary column counts, rotated tables, non-uniform backgrounds and OCR semantics remain
  outside the model and are covered only by unit/synthetic browser checks where applicable.
- Table typography assumes a bounded, horizontal contents table with three recognizable columns
  and at least three seed rows. The oracle proves shared maximal sizes, source-edge placement and
  non-collision over its synthetic glyph model. The merged-row model assumes a separated 1–5 digit
  terminal page token, matching source/translation number, monotone neighbors and a padded box
  within `max(6, 1.25 × median row height)` of the page rail; OCR character recognition, stored
  manual overrides, arbitrary page geometry, real font metrics and Canvas rasterization remain
  outside the finite model and are checked separately in Chromium.
- Gemini completion proves request-part order, masked page-context coverage, crop-scoped number
  instructions, opaque-key ownership, no-overwrite, numeric-only keep-original in every response
  schedule, bounded retry,
  deterministic preservation of a trailing ASCII integer page number when Gemini returns a
  `src` field, and honest partial/complete reporting assuming at least one valid entry is returned
  by a pass while progress continues. Network/quota failures, real multimodal image comprehension,
  OCR of the generated crop headers, model semantic accuracy, API JSON reliability beyond the
  modeled entry shapes and response timing remain external; the loop makes at most four passes.
  A string-only Gemini entry has no source string from which to recover an omitted page number;
  trailing non-ASCII numerals, Roman numerals and numbers inside prose are not rewritten.
- Paper-ghost repair is a bounded decoded-pixel result on a verified near-white uniform clean
  crop. It recovers the original glyph footprint through the existing conservative ink mask and
  changes only dark neutral pixels inside that footprint. It does not prove that a textured or
  artistic background is safe to flatten, recognize a page number semantically, or repair ink
  outside the source footprint; those cases fail closed. Native Chromium checks the Canvas
  preview and confirms both stored rasters remain unchanged.
- Transfer protocol cryptography and server-side authorization are modeled separately in the
  `manga-reader` repository at `verification/formal/check-transfer.mjs`.
- The brush-surface model proves the finite policy and production wiring described above. It does
  not execute browser pointer capture, Canvas2D rasterization, the LaMa network or pixel quality.
  The Chromium smoke check exercises real pointer events on the translated pane, while the brush
  commit model (`test/brush-commit.test.js`) separately checks raster ownership across encode
  outcomes.
- The fork metadata check proves exact repository URLs in the tracked product text and parsed
  `#appVersion` anchor. It does not query GitHub, verify server-side redirects, or prove how a
  browser renders external links; reachability remains an external network property.


## Table-row ownership (L3: OCR, cleanup and exported geometry)

Run `node verification/formal/check-table-rows.mjs` (also included in
`npm run verify:formal`) and `node --test test/detection-rows.test.js`.

- **Property.** When the detector proposes a table block or complete rows
  alongside competing cells on three aligned lines, each modeled ink rectangle
  has one complete translation owner. No empty target, second baseline,
  overlapping padded output or source mutation is allowed. An independently
  detected edge label separated by a clear gutter keeps its own target. In a
  recurring matrix, one row with a box spanning two or more inferred columns
  is split at real whitespace so each modeled cell again has one owner.
- **Method and independent oracle.** The checker draws three known rectangles
  on each of three baselines, then generates hypotheses independently of
  their expected ownership. It executes production `splitTextDetectionRows`,
  `buildRegions` and `geminiTargets`. The oracle uses the original rectangles
  and declared edge labels, not the projection, matching or suppression rules.
  Bounds: a 140×96 canvas, two polarities × two recurring edge choices ×
  one block or three rows × two score orderings × forward/reverse input ×
  four independent title/opposite-edge presence choices on each row. A second
  180×140 matrix model covers two title widths, two polarities, no merged row
  or one merged row at four positions, separate/chapter+title/title+page/full
  row patterns, three paddings and both input orders.
- **Result.** PASS: all 2,048 ownership combinations and 408 matrix states.
  Ownership witnesses include 256 with all columns separate and 256 with one
  adjacent pair grouped on every row. Matrix witnesses include 288 split-row
  cases, while separate and safety cases keep their original boxes. Constructed
  valid layouts pass. Eight deliberate output mutations (duplicate owner,
  omitted label, partial glyph, baseline spill, fused detected label, omitted
  matrix split, clipped matrix cell and baseline spill in a matrix) fail at
  their intended assertions; zero survivors.
- **Runtime guards and regression tests.** Browser reads use native-resolution
  strips, never a scaled-down surrogate. At most 8,388,608 pixels per block,
  8,192 per side, 16,777,216 pixels per page analysis and 1,024 additional
  projected rows. Plain one-shot readers retain their single-crop ceiling
  unless they explicitly opt into tiling. Tests cover crossing strip seams,
  failure after successful strips, read budget, competing scores and cells,
  close gutters, title+page matrix merges, a missing-cell non-invention case,
  an unsafe 4px matrix gap, unrelated captions, protected boxes and unreadable
  pixels. Check actual canvas behavior separately with `npm run smoke:browser`.
- **Limits.** This is a bounded geometry result for newly detected
  horizontal text on mostly uniform backgrounds. It does not prove model
  recall, arbitrary fonts or layouts, OCR/translation semantics, recovery of
  saved duplicates, or browser raster fidelity. Uncertain input may retain
  overlaps. Existing edits, stored regions and translation data are not
  rewritten. No live inference or provider call is needed to reproduce it.

## Single-page reset (L4: destructive editing)

Run `npm run verify:formal` (or `node verification/formal/check-page-reset.mjs`)
and `node --test test/page-reset.test.js` from the project root.

- **Specification.** Reset is admitted only on confirmation, for the selected
  loaded, edited page with no open/import, automation, busy or gesture guard.
  It restores the initial four edit fields, keeps the same original image and
  provenance, and leaves the other pages and project settings alone. The new
  empty page renders from the original and is ineligible for another reset.
- **Bound and oracle.** The finite checker exhausts two distinguishable reader
  slots × 16 edit subsets per slot × 32 combinations of pending, missing
  source, stale selection, blocked and confirmation bits. The bounds use one
  representative per present field. It executes the production eligibility and
  reset functions. The expected value is a separately constructed pristine
  reader slot, before overlays; it shares the page schema, not the reset
  implementation. The selected index, aggregate blocked bit and confirmation
  are modeled inputs, not a proof of event wiring.
- **Witnesses.** PASS: 16,384 states, 480 resets and 480 eligible cancellations;
  8/8 mutants rejected (always allow/deny, wrong image, four retained edits,
  mutated preimage). The two-slot frame condition assumes ordinary, unaliased
  page records; the actual handler's slot selection is tested separately.
- **Recovery.** PASS: four handler tests using synthetic storage/UI ports,
  including a mixed pending reader/manual project, actual metadata and asset
  serialization, Undo/Redo and stroke isolation, cancellation and stale
  selection, 200 reset/undo iterations, quota and revision-conflict injection.
  Save failure leaves the session editable and recoverable through Undo; it
  does not override a newer revision. History is in-memory only, bounded to
  60 snapshots, and cleared on chapter or project switch.
- **Limits.** No proof of DOM layout, arbitrary browser schedules, storage
  durability, pixel decoding or cloud services. Run `npm run smoke:browser`
  separately for browser behavior. No AI or network service is needed for reset.
