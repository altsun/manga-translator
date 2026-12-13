# Detected lettering mask

Run `node verification/ink-mask/check.mjs` and `npm test` on Node 24.

The bounded checker exhausts all 4,096 subsets of a fixed 12-pixel glyph
area inside an oversized detection box, with an independent edge-connected line.
An independently enumerated one-pixel halo defines the expected mask. The
checker rejects both a full-box mask and routing the final blend through an
unrelated rectangle. It also checks address translation into the canvas path and
runs for the actual model-mask and output-clip wiring. These cases passed offline.

The narrow path applies only to unrotated detected text in text mode. It needs a
predominantly light, neutral background and rejects connected edge artwork, large
components, empty and oversized crops. Ambiguous regions are left unprocessed
and surfaced to the user; the brush remains the manual alternative. An entirely
skipped page does not load LaMa or replace a saved clean raster. Manual/rotated
regions and explicit non-text erase modes do not use this heuristic; this change
does not redesign the no-LaMa solid fill path.

This verifies geometric bounds, not glyph recognition or exact contours for
arbitrary manga. Interior artwork resembling a glyph can still be selected and
light-on-dark text may be skipped. No visual OCR/model result, user screenshot,
Gemini key or live deployment was used. On a project copy with an existing clean
raster, rerun only AI text erase from the original; opening the saved archive
alone does not rebuild the raster. Rerunning replaces the previous clean layer
on success, so preserve the original project if it has manual cleanup.

A separate 32-case matrix transposes horizontal lines and vertical columns.
It accepts a near-square glyph spanning only the crop’s short axis, keeps
rejecting a component that touches the border, and rejects long rules. The old
single-axis rule is the negative control; real font masks remain unverified.
