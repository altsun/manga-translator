# Reconstructible text-background cleanup

Risk L3: a text-erasure change can damage neighboring artwork. The immutable OCR
source and project importer are not modified. This is a bounded model of the
pixel/placement contract, not a general proof of image understanding.

## Contract and evidence

- **Balloon contours:** Only opaque, nearly neutral samples with a near-white
  majority can take the flat balloon path. A non-white connected component
  touching the crop rim is not erased by that path. A disconnected, localized
  mark must overlap the input focus and contain dark ink. The fixture supplies an
  independent pixel-membership oracle from its drawn glyph and border geometry.
- **Screentone locality:** The repair uses above/below same-column medians, only
  where the two donor traces have compatible, repeatedly alternating gradients.
  Output outside the input focus is equal to source byte for byte; within it only
  trusted columns can change. The fixture independently generates the intended
  gradient and stripe phase. Its known synthetic letters disappear, while the
  analytically defined background is preserved. Negative controls cover horizontal
  stripes, conflicting phases, a solid foreground block, and a clipped donor.
- **Publication and artwork:** Restoration samples original pixels; a deterministic
  tile applies only pixels it changed, not unrelated current pixels. Kept regions
  block the new branches when their bounds intersect the sample. The existing
  LaMa and geometric paths still handle unsupported backgrounds. No project
  serialization, brush, translation position, or translation text is changed.
- **Layout:** Five geometric inputs crossed with nine independent eligibility
  cases (45 total) compare the new gutter with the input box. Two accepting
  witnesses contract, and rotated, moved, manual-size, outlined, noncentered,
  nonballoon and small cases retain the original layout box.

Run from the repository root:

```sh
node --test test/reconstruct-cleanup.test.mjs
npm test
npm run verify:formal
node verification/formal/check-inpaint-texture.mjs
```

Browser acceptance (local Chrome, application inpaint and render exports):
the reported chapter 1 page 13 was decoded from the original project read-only.
All nine detected regions were processed; six used flat fills, three reconstructed
vertical texture, zero were skipped and zero needed LaMa fallback. Exactly 110,573
pixels changed and none outside the union of the detected regions plus the
existing six-pixel analysis margin. The rendered output was visually checked for
the formerly damaged speech bubble, the three outlined groups, and two crowded
speech bubbles. No project bytes, manga images, or third-party assets are included
here; the synthetic tests are shareable and independent of that private case.

Limits: the detector's boxes and bubble labels are assumptions, not independent
segmentation evidence; mixed, colored, transparent or ambiguous backgrounds
keep the prior fallback. The bounded texture check is not a promise that every
piece of natural artwork can be separated from lettering. Browser acceptance is
for the affected functions on one page, not a claim about all pages, OCR accuracy,
Safari, or live production. No OCR, hosted model call, or translation request was
needed for the regression page.

## Review regression controls

- Connected neutral 243/244 antialias samples are selected only next to a
  selected glyph within two bounded four-connected steps, with orthogonal contact to rejected dark ink prohibited. The
  fixture independently checks both accepted samples, 245 paper, and a contour
  contact that must remain untouched.
- An accepted screentone outlier is fully reconstructed at a focus edge. A
  known left-edge glyph is checked against the analytic stripe value, and a
  pixel immediately outside the focus is unchanged.
- In 64 bounded two-texture histories the independent oracle selects the first
  actual differing full reconstruction. Model guesses run before deterministic
  texture, and verified flat fills run last. Two reverse-order witnesses use
  original 255, partial 199 and full 32, and both require full 32.
- The inset is attempted first; if it overflows, the existing full-frame
  layout is returned. An independent measured witness verifies a fitting
  original frame and an overflowing inset frame.

- Light-gray contour links and diagonal glyph fringe are checked separately.
  The bounded fixture crosses nine gray levels with three independently drawn
  topologies: side-connected and diagonally connected links to the rim, and a
  diagonal isolated glyph fringe (27 cases). The oracle expects a robust rim link only below 231; the isolated
  glyph's diagonal fringe is eligible below 245 and white paper is retained. Faint 231–244 samples alone do not establish rim topology; treating them as a bridge reattached legitimate ink to the contour on the reported page.

## Complete donor coverage and local paper swatches (0.14.15)

Given a focus and its immutable source sample, a **completed** stripe repair must
have a verified donor in *every* focus block. A single incompatible block
declines the *entire* plan before any output is published; the normal mask/model
path remains available. A contour-aware flat fill must use an observed RGB,
rather than a default white. Only unmasked, opaque, neutral, light neighbors of
the selected strokes vote. A strict majority must support one exact RGB overall;
then every stroke run needs local evidence for that paper. JPEG variants may
differ by up to four RGB levels; if and only if all three modal channels are at
least 253 the outer band widens to eight, and at least half of each run's light
donors must still be within four. Different local papers or insufficient evidence
decline flat painting; a usable sparse glyph mask is still available for LaMa.

**Executable bounded model and oracle**:
`node verification/reconstruct-cleanup/check.mjs` (also in `npm run verify:formal`).
`fixtures.mjs` constructs undamaged art **before** drawing glyphs; its analytic
stripe phase and paper RGB are independent of the detector, mask, color sampler
and reconstruction. The model enumerates all 256 good/bad donor vectors across
eight 16-column blocks, including a defect placed in each block, plus 16
one-bad-block cases with lettering inside/outside that block. The known-valid
stripe must reproduce the complete expected image, not merely return a texture.
All 121 pairs of the 11 neutral paper intensities 245–255 under two equal
disconnected glyphs are crossed, with a distant white distractor; all eleven
uniform witnesses must restore every RGBA byte, and conflicting pairs must
decline. A separate RGB-tint witness must preserve its channels. Three
production-source mutants must fail for the stated property: continuing on a
bad block, hardcoding white, or disabling the paper path altogether. These
conclusions concern this finite generated image family, not arbitrary artwork,
all possible region geometries, or the quality of the learned inpainting model.

**Offline integration**: `python verification/reconstruct-cleanup/browser.py
--chromium /path/to/chromium` (optional Python Playwright; in one command).
This runs the actual `inpaintImage` on native Canvas and locally intercepted
modules. Acceptable white/off-white and complete-stripe fixtures must match the
oracle byte-for-byte. Conflicting paper and incomplete donors must reach the
model path; the ORT double counts runs and returns a synthetic constant, not a
claim about actual LaMa output. A kept region must remain byte-identical. No
screenshots, project files, model downloads or network services are required.
