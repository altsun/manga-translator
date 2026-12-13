# Region guide verification

Run the bounded model check with `node verification/region-guides/check.mjs`.
It executes the editor's own overlay functions with a small DOM model and an
independent geometry oracle. The 1,728 states combine comparison on/off, guides
on/off, labels on/off, keep on/off, presence of an image, three zooms, three
rotations, rectangular or quadrilateral regions, and three region classes. It asserts that hidden
guides do not hide the one-pane preview, that overlay rendering leaves region
data unchanged, and that the result guides match the original coordinates
without tags, handles, or IDs. All 1,728 states pass. Negative controls reject
unconditional bubble labels, suppression of other region labels, unscaled result rectangles, and a guide switch that
suppresses the single-pane preview.

Run the browser regression with
`CHROME_BIN=/path/to/chromium node verification/region-guides/browser.mjs` (Node
24, local Chromium). Chromium passed at viewport widths of 1150 and 390 CSS
pixels. The fixture seeds synthetic artwork and zones in a temporary browser
profile and opens the real editor. It checks the default label state,
persistence of the opt-in, both linked switches, geometry before and after zoom,
mouse-transparent result guides, and unchanged canvas pixels when switching
guides. It also checks that actual dialogue punctuation is still rendered in
the single-pane view. The loopback-only fixture blocks remote resources.

The bounded check is not a proof of layout in all browsers. The browser test
does not use the owner's artwork, call OCR or translation providers, export
files or access a live deployment. Exports use the unmodified canvas renderer,
not either DOM overlay.
