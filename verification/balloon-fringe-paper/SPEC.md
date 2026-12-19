# Contour-aware white-paper fallback

Two screenshot crops from the reported page reproduced the routing problem
with screenshot-derived text bounds: the near-white source halftones defeated
both existing paper votes, so the balloon cases deferred to model-based
cleanup. The wider donor check accepts both crops in isolation. The original
manga and screenshot are not part of the repository.

## Properties and method

- Only an existing contour-selected glyph mask may use the new paper
  fallback, with no legacy contour conflict and no intersecting kept region.
- Every selected run must have a locally witnessed paper tone. The donor
  window expands, but the paint mask does not. An opaque, neutral donor
  window with a strong bright majority, actual majority pure-white donors,
  and an adjacent faint printing fringe can witness white. The bounded cases
  with dark, colored or translucent donors, uniformly off-white paper, or a
  coherent off-white inner band do not authorize this white fill.
- In admitted procedural cases, the painted mask equals an independently
  generated glyph map. The procedural art, scanner variation, and border
  pixels stay outside the mask.

Run `node verification/balloon-fringe-paper/check.mjs`: 1,536 combinations of
orientation, paper, donor and seed; 94 witnesses where the old paper routes
both reject; four direct invalid-mask or unsafe-donor controls. The fixture's
ground-truth mask is built from the authored glyph geometry, not from the
implementation's paper categorization or selector.

This is a bounded property check, not general image segmentation proof. The
two private crops are display-resolution pixels with inferred region bounds;
the original project's native-resolution routing and saved clean layer were
not verified. Existing artwork, uncertain masks, and other background kinds
keep their previous path. Saved clean layers are not regenerated automatically;
users may rerun AI text removal, which uses the original image.

The integration test calls `inpaintImage` with a native-size raster double.
With the parent implementation the same synthetic witness tries to call the
model. With this change it fills precisely the authored glyphs without calling
the model, and leaves the source and a kept region unchanged.

For the two private screenshot-derived crops, the same integration probe
observed 1,495 and 1,342 selected pixels changed, respectively, and neither
crop used the model. In the approximate text focus there were 1,068 → 14 and
840 → 0 pixels below luminance 180; the 14 remaining pixels lie together
on the top balloon's right outline. The probe is not native-browser or
original-project acceptance and does not compare against live LaMa inference.

A review regression adds 144 independently drawn coherent inner-field states (uniform 247–254, adjacent-tone pairs, and a white control).
A wide white background cannot authorize white over a locally off-white field;
the original scanner positives and both private crop routes remain unchanged.

The closest-donor veto also rejects a near-uniform band of two adjacent
off-white levels even when both are bright enough for the wider vote. Scattered
247–250 readings across several levels near the ink can still pass as printing
variation if the wider samples independently support white. In that ambiguous
case the selected glyph footprint may become lighter than the immediate paper;
no fill is added outside the contour-selected mask. Tightening the closest
vote to reject all such scatter also rejected the reported screenshot crops.
This heuristic is not a material classifier.
