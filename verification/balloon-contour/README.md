# Balloon-contour text fitting

This prototype narrows **each wrapped line** of an eligible auto-fit bubble
text region to the horizontal chord of an ellipse fitted to the detected
balloon box. The existing rectangular box layout remains the fallback.

The contour is an ellipse inset by 8% of the detected bubble box on each side
(at least 4 px). The text frame stays the existing region rectangle, and the
radius is based on the same bubble width used by `balloonLayoutBox`. For each
candidate font size, line count and vertical alignment, the layout computes
the chord at the line's upper and lower extents, takes the narrower chord, and
wraps using those per-line widths. It tries font sizes from the existing cap
down and keeps the existing hyphenation/readability rule. The returned layout
includes `lineWidths` for contour layouts; draw code reads the same wrapped
lines and font size.
Band vertical positions use the actual render-frame height (`region.h`), while
the inset box height remains the fit limit. This keeps top/bottom alignment
consistent with `drawRegionText`. Candidate line counts are capped at 64,
contour fitting is skipped for text longer than 4096 characters, and the
contour candidate budget is capped at 512 wrap attempts; non-positive/non-finite
`lineHeight` also bypasses contour fitting, so malformed or oversized imported
content falls back to the finite boxed search without rerunning it. Bounded
contour wrapping aborts a candidate as soon as a line exceeds its band or the
candidate needs more than its allowed lines, and `fitText` returns `null`
immediately for inadmissible contour input so `computeLayout` reuses its
already-computed boxed result. Hyphenation candidate work shares one
2048-grapheme budget across the contour search, so a long unbroken word cannot
bypass the text-length limit through repeated split measurements. Wrapping
checks the destination
band before skipping splitting, and auto-hyphenation checks the left half
against the current line width and the right half against the following
line's width.

Eligibility is deliberately conservative: `text_bubble`, rectangular
axis-aligned region, detected bubble box, auto-fit, centered alignment, no
outline, no manual size lock, no translation placement override, and finite
in-bounds geometry whose bubble center lies inside the inset ellipse. Fixed
size, left/right aligned, rotated, outlined, quad, and manual typography keep
the exact previous behavior.
If no font/line-count candidate fits all contour chords (for example extreme
vertical alignment near the ellipse tip), `computeLayout` falls back to the
existing rectangular `balloonLayoutBox` layout rather than adding overflow.

Run:

```sh
node verification/balloon-contour/check.mjs
node verification/balloon-contour/browser.mjs
```

The check uses synthetic proportional glyph metrics (including Vietnamese
combining marks and wide/narrow characters), an independent ellipse-chord
oracle, 23 contour/admission cases across shapes/offsets/vertical alignments,
7 excluded-style controls, font-size reporting, and an overwide-line negative
control that flows through the same `validate` glyph-fit path. It does not
replace a real-page visual review or a full fixture-corpus
acceptance run; those remain follow-up validation before rollout.
The browser check renders a Vietnamese synthetic bubble through the real
`exportPageBlob` path in headless Chrome, verifies the PNG keeps its native
180×140 page dimensions, reports the fitted font size/lines, measures actual
font bounds against per-line contour allowances, and checks that no dark glyph
pixel touches the clipping-frame boundary.
