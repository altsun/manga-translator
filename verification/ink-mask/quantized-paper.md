# Quantized white paper in detected cleanup

**Risk: L3** for changing when the cleanup path paints a glyph. This is an
additive branch only inside detected AI cleanup. The old flat-paper test
and geometric fallback keep their existing behavior. Existing saved
rasters, brush interactions and replacement confirmations are unchanged.

A near-white source can contain several very similar RGB swatches from
compression or resampling. The exact-tone histogram can miss its legacy
80% threshold even when the source sparse mask covers the entire dark
glyph and the paper outside it is visually uniform. Falling through to
inpainting in that case can leave faint glyph-shaped output. For this
case only, prefer the *observed* dominant paper color over neural output.
This reasoning does not identify the cause of any already-saved raster.

## Bounded contract

- Require the existing sparse glyph mask, existing minimum rim/interior
  sample counts, and ≥98% opaque near-neutral interior samples.
- The extra quantized pass applies only below the old 80%-exact threshold.
  One actual swatch with all channels ≥250 must comprise at least 50% of
  the unmasked interior.
- Every unmasked pixel is opaque, with channel spread ≤4. All unmasked
  perimeter pixels, and most of the interior, must be near-white (minimum
  channel ≥245) and ≤5 away from the swatch per channel. The only exception
  is an interior pixel with minimum channel ≥244 at Chebyshev distance one
  from a selected source pixel, at most 2% of the unmasked interior.
- Pixels in that exception do **not** become paint pixels. The unchanged
  full-resolution source runs are the one and only paint footprint; the
  classifier neither grows the mask nor broadens the fallback. Within the
  accepted domain any retained near-paper fringe differs by at most 11/255
  per channel. A dark pixel outside those runs cannot certify this path.
- The upstream inpaint/glyph mask includes connected neutral antialias tones
  176–244 within two cardinal steps of admitted ink. The quantized classifier
  still does not grow that mask; it only consumes the prepared runs.

Run `node --test test/quantized-paper.test.js` (included by `npm test`).
The checker exhausts 864 cases: two hand-labelled glyph widths, three
dominant swatches, three exact-count boundaries, four fringe counts, two
fringe intensities and six failure/success variants. Explicit positions
and independently enumerated distance labels define the expected result.
All 864 passed and four negative controls were rejected: old exact-only
routing, accepting unattached fringe, dropping the cap and dropping the
dominant swatch threshold. The original classifier's returned color,
source data ownership and rejection of a broad fill are separately covered
by `node verification/ink-mask/check.mjs` and its legacy exact thresholds.

The contract only covers these bounds and the accepted pixel rules. It
does not certify that a locally near-white texture is artistically blank,
that OCR found every glyph, that the model would otherwise fail, or that
generic crops on colored/textured paper can use a hard fill. It does not
change rewrite behavior on a previously saved raster; use the separate
opt-in flat-paper brush for that.
