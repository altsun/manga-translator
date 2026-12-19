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
