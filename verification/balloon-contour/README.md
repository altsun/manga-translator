# Balloon-contour text fitting and adaptive expansion

Automatic lettering for a detected speech balloon first uses the existing
region rectangle. It narrows **each wrapped line** when the region is eligible
for the balloon contour: the horizontal chord of an ellipse fitted to the
detected balloon box. If that fit is already readable it is returned unchanged.

## Base contour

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
checks the destination band before skipping splitting, and auto-hyphenation
checks the left half against the current line width and the right half against
the following line's width.

Eligibility for the base contour is deliberately conservative: `text_bubble`,
rectangular axis-aligned region, detected bubble box, auto-fit, centered
alignment, no outline, no manual size lock, no translation placement override,
and finite in-bounds geometry whose bubble center lies inside the inset
ellipse. Fixed size, left/right aligned, rotated, outlined, quad, and manual
typography keep the exact previous behavior.
If no font/line-count candidate fits all contour chords (for example extreme
vertical alignment near the ellipse tip), `computeLayout` falls back to the
existing rectangular `balloonLayoutBox` layout rather than adding overflow.

## Adaptive expansion

A short source phrase can occupy a small text box at the edge of a much larger
balloon. Its translation may wrap into tiny type even though the balloon has
unused room. When the base fit's font size falls below the existing readable
ratio (`ceil(0.8 * min(preferred, 160))`, at least 7 px) or it overflows,
`computeLayout` tries the inner area of the same bubble as a display-only text
frame:

- The frame is the detected bubble box inset by 8% on every side (at least
  4 px), and must have area greater than the original region rectangle.
- The original region must be at least 90% contained by the bubble. This
  avoids moving unrelated text into a nearby balloon.
- The shared style and geometry gates apply, so fixed-size, manual size,
  outline, non-centered, rotated, quad, manual-placement and non-bubble text
  are never expanded. The base contour's 85%-of-bubble-width, 28 px width and
  24 px height floors are deliberately not required for expansion: small or
  narrow source boxes are exactly the cases this fallback targets.
- The candidate reuses the detected bubble's full ellipse, centered on the
  complete frame. Each line still has the contour's 4 px horizontal glyph
  clearance and is capped by the inset frame width. This keeps the curved
  safety envelope while reclaiming the unused vertical chord space that the
  old region-height-limited layout could not use.
- A candidate replaces the baseline only when it fits and improves the font
  size, or keeps the size with fewer lines, or fixes an overflow. The chosen
  layout carries a `frame: { x, y, w, h }` property; `layoutFrameRegion` uses
  it for page-bounds placement, and both the canvas renderer and the DOM
  preview centre and clip on that frame.

The expansion is a layout/render projection only. It never rewrites the stored
region's `x/y/w/h`, source mask, detected bubble, translation position or
guides. Existing project archives and exports in older modes therefore retain
the same data model. If a translation is manually pinned or moved, expansion
is disabled and the stored placement is used.

Run:

```sh
node verification/balloon-contour/check.mjs
node verification/balloon-contour/browser.mjs
```

The Node check uses synthetic proportional glyph metrics (including Vietnamese
combining marks and wide/narrow characters), an independent ellipse-chord
oracle, legacy-layout parity for unchanged cases, 29 contour/expansion,
admission and exclusion cases, and two measured screenshot regressions: a tall
narrow bubble grows from 13 px to 18 px, and a short top strip grows from 13 px
to the 24 px preferred size. Both keep the expanded bubble-ellipse contour.
It also rejects fabricated overwide lines and a frame outside the bubble
interior as negative controls. It does not replace a real-page
visual review or a full fixture-corpus acceptance run; those remain follow-up
validation before rollout.
The browser check renders Vietnamese synthetic bubbles through the real
`exportPageBlob` path in headless Chrome, verifies the PNG keeps its native
page dimensions, reports the chosen expanded frames and font sizes, measures
actual font bounds against per-line allowances, and checks that no dark glyph
pixel touches the clipping-frame boundary.
