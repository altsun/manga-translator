# Three-mask flat-fill comparison on development crops

This is a benchmark-only comparison. It does not change application cleanup
routing, import a model, read project data, or access a network service beyond
the loopback fixture server. Only the 80 development fixtures were scored. The
already-published line-mask reserve was not rerun, and no claim is made about
unseen or real artwork.

## Method

The comparison adds a third mask hypothesis to the existing baseline and
line-aware pilot while keeping the reconstruction stage fixed:

- **Current baseline** is the unchanged `inpaintImage` path that produced the
  [first receipt](BASELINE.md).
- **Line-aware** is the frozen selector from the [line-mask pilot](LINE-MASK.md).
  Its existing development and reserve receipts are unchanged.
- **Contrast segmentation** is implemented in `segmentation-mask.mjs`. It takes
  the modal paper value of the detector crop, selects 8-connected pixels farther
  than 144 gray levels from that value, filters components by area, height and
  aspect ratio, and requires one aligned line with at least three components.
  Components touching the crop boundary or falling outside the detector focus are
  refused. A manually kept pixel in the proposed mask refuses the whole mask.
  The constants were fixed after inspecting only development fixtures.

For every candidate, the browser substitutes only the flat-fill shape passed
through the existing `inpaintImage` pipeline. The original paper color and all
other branches stay fixed. The comparison verifies that tracing the original
does not change counters or decoded pixels, that each candidate keeps the same
counters and fill color, that the declared mask equals the rendered shape, and
that no pixel outside the mask changes. The decoded PNG is measured with the
same independent per-category oracle as the baseline. Mask membership is scored
separately before any composite is examined, so abstentions and composite
failures are not conflated.

A candidate is **accepted** only when its composite is published and every crop
passes the existing 0.5% residual and zero-protected-change gate. **Flagged**
means no comparable composite was published; **missed** means the app path would
publish a composite that violates the gate. The unchanged baseline has no
identical flat-fill route for reversed and screentone crops, so candidates on
those categories are flagged as `no-identical-flat-compositor` even when their
masks match the labels. Those masks are reported separately and are not counted
as composite passes.

Run the finite selector checks, their deliberate-fault controls, and the
development-only browser comparison:

```sh
node verification/cleanup-baseline/check-segmentation-mask.mjs
node verification/cleanup-baseline/check-segmentation-mask-mutations.mjs
npm run verify:cleanup-browser -- --mask-compare
```

The first check exhausts 5,120 labelled single-pixel keep states on a plain
synthetic page, exercises dark and light paper, border-touching art, competing
lines, invalid input and transparency, and asserts the exact development-mask
counts and per-pixel labels. The mutation control rejects an ignored keep, a
one-column shift, and a dropped crop-column offset. The browser result carries
the selector SHA-256 values and all 80 per-crop rows in the CI log.

## Results

Composite outcomes on the 80 development crops (`accepted / missed / flagged`):

| Category (16 each) | Current baseline | Line-aware | Contrast segmentation |
| --- | --- | --- | --- |
| Plain | 16 / 0 / 0 | 16 / 0 / 0 | 16 / 0 / 0 |
| Reversed lettering | 0 / 0 / 16 | 0 / 0 / 16 | 0 / 0 / 16 |
| Screentone | 0 / 0 / 16 | 0 / 0 / 16 | 0 / 0 / 16 |
| Adjacent line art | 0 / 16 / 0 | 16 / 0 / 0 | 16 / 0 / 0 |
| Overlapping boxes | 16 / 0 / 0 | 0 / 0 / 16 | 0 / 0 / 16 |
| **Total** | **32 / 16 / 32** | **32 / 0 / 48** | **32 / 0 / 48** |

The 32 comparable flat composites accepted for line-aware and contrast
segmentation were the 16 plain and 16 adjacent-art crops. Neither candidate
changed a protected pixel or left a glyph pixel in those composites. The 16
overlapping crops have two regions, so both single-region candidate selectors
abstain. Against the labels, the current flat route selected **1,688 protected
pixels** on adjacent-art; both candidates selected **0 protected pixels and
0 untouched glyph pixels** there.

Mask-only measurements, independent of reconstruction, over the 64 single-region
development crops:

| Strategy | Masks measured | Selected protected pixels | Untouched glyph pixels | Single-region abstentions |
| --- | ---: | ---: | ---: | ---: |
| Current flat-fill plan | 32 | 1,688 | 0 | 32 (no flat plan captured) |
| Line-aware | 52 | 0 | 0 | 12 |
| Contrast segmentation | 64 | 0 | 0 | 0 |

Contrast segmentation matched the labels on all 64 single-region masks. It
matched plain and adjacent-art composites on all 32 comparable cases. The
remaining 32 single-region crops are **not** composite passes: the baseline has
no identical flat route on reversed and screentone, so only their masks were
measured. The measured selector time for each candidate was median 0.2 ms and
p95 0.5 ms across all 80 development fixtures on a local Windows x64 run with
Chrome 159.0.8154.110; it excludes pipeline and PNG time. This is not a
representative device latency measurement. WASM/WebGPU inference, LaMa and peak
memory remain unmeasured.

## Decision

**Advance contrast segmentation to a fresh reserve and read-only real-page
validation; defer any runtime or default change.** Its development mask covers
the two polarities and screentone cases that the line-aware selector mostly
abstains on, without selecting labelled artwork or missing labelled glyphs. The
composite gate is demonstrated only on the 32 plain/adjacent cases for which a
fixed flat route exists. Before integration, freeze these selector constants,
request a new unseen reserve (the earlier line-mask reserve is no longer blind)
and test real pages read-only, including fallback behavior whenever either
selector abstains.

### CI receipt

Actions run [50659318946 / job 156318315159](https://github.com/altsun/manga-translator/actions/runs/50659318946/job/156318315159)
at PR head `64cbd2097523bfacc9539760d49d4ef09eead612`, checkout merge ref
`73148895d5b8d72f71f3c1e9aa839d8ab9269c4d` with empty `sourceDiff`, Chrome
158.0.8127.88 on Linux x64. The job log retains the full 80-row JSON. Selector
SHA-256 values were `8f1b70666422366eeed525b858aa5623a48ca995ecd211075400b118f0008b80`
for line-aware and `f195aa8ed2d1bf4003690097e0ba6017e7a86803799c1a3184cd64492841a1a7`
for contrast segmentation. A later commit adds review-gate assertions around
these outcomes plus documentation/version metadata; the CI job retests the
latest head.

These synthetic results do not establish real-manga quality, Japanese glyph
coverage, LaMa quality, memory use, or product acceptance rates.
