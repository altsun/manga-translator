# Region guide verification

Run the bounded model check with `node verification/region-guides/check.mjs`.
It executes the editor's own overlay functions with a small DOM model and an
independent geometry oracle. The 1,728 states combine comparison on/off, guides
on/off, labels on/off, keep on/off, presence of an image, three zooms, three
rotations, rectangular or quadrilateral regions, and three region classes. It asserts that hidden
guides do not hide the one-pane preview, that overlay rendering leaves region
data unchanged, and that the result guides match the original coordinates
with the same region ID and selection, but without tags or resize handles on the translated pane. All 1,728 states pass. Negative controls reject
unconditional bubble labels, suppression of other region labels, unscaled result rectangles, and a guide switch that
suppresses the single-pane preview.

Run the browser regression with
`CHROME_BIN=/path/to/chromium node verification/region-guides/browser.mjs` (Node
24, local Chromium). Chromium passed at viewport widths of 1150 and 390 CSS
pixels. The fixture seeds synthetic artwork and zones in a temporary browser
profile and opens the real editor. It checks the default label state,
persistence of the opt-in, both linked switches, geometry before and after zoom,
interactive translated guides, and unchanged canvas pixels when switching
guides. It also checks that actual dialogue punctuation is still rendered in
the single-pane view. The loopback-only fixture blocks remote resources.

The bounded check is not a proof of layout in all browsers. The browser test
does not use the owner's artwork, call OCR or translation providers, export
files or access a live deployment. Exports use the unmodified canvas renderer,
not either DOM overlay.

The pointer-move model executes the actual editor handler on 324 states
covering movement, all eight resize handles, zoom, rotation, direction and
comparison mode. The result redraw must observe the same updated rectangle
after positioning the existing original node, before pointerup. Both omission
of the redraw and positioning a detached box fail the check. The browser
fixture additionally confirms move and resize on both layouts.

Chromium automation uses inherited pipes rather than opening a debugging port;
the loopback server only serves fixture and editor assets. The runner keeps
Chromium's sandbox on by default. Set `CHROME_NO_SANDBOX=1` only in a disposable
isolated container that cannot run a sandboxed Chromium (the setup used for this
verification).

## Paired selection and independent placement

Clicking either guide selects the same region. A source drag moves the OCR and
cleanup region; a translated drag moves only the text placement. Both retain the
shared shape, size and rotation. A Keep region remains selectable on either side
but its source pixels are not movable on the translated pane. Older projects
without a translated anchor initially render and export at the source position.

The same model command checks 48 result-pointer states with three mutants (wrong
pane coordinates, wrong pointer ownership, and a missing destination update).
It also checks 2,048 transitions across four-step source/translation gesture
sequences for rectangles and polygons, with serialization after every step.
Eighteen raster traces verify the original erase rectangle is unchanged while
preview and PNG export draw text at the translated position. The browser fixture
checks shared selection, independent movement in both directions, polygon
selection and movement, a changed translation raster, and save/reload. The
browser does not run OCR/LaMa, access actual artwork, or test native Safari/Firefox.

Rectangle resize in single-pane mode also refreshes that region's detached text
preview during pointermove without replacing the guide that owns the resize.
The 324 gesture states now reject a missing preview refresh. A further 16
refresh states verify the compare, text, keep and existing-node gates, with one
negative control. The Chromium fixture checks the preview changes size before
pointerup while its independent center remains fixed.

Comparison editing is allowed only after a raster for the identical page object,
source blob, and clean blob has been published. The 64-state gate model includes
reused region IDs, missing pages, and replaced source/clean images; a mutant
allowing a stale raster is rejected. The project-open fixture verifies that no
result guides appear before the awaited canvas and that failures clear them.

The 144 placement cases check that an inserted translated center stays within
the image and does not move the source. The source inspector offers “Đưa chữ
dịch về vùng gốc” even if a saved placement is no longer reachable on the image.
When focused on a translated guide, the arrow keys move by one image pixel,
or ten with Shift; Keep remains selection-only. Chromium checks keyboard focus,
the reset, and both anchors by region ID, before and after saving and reloading.
This does not guarantee that unusually large text fits near the image edge.

Keep changes from the keyboard shortcut or inspector immediately revoke the
region's active result drag, releasing pointer capture without changing its last
accepted anchor. A kept region also refuses a placement directly. The 48-case
transition model rejects a stale-gesture mutant; Chromium verifies that toggling
Keep off again cannot reactivate the old pointer gesture.

Version-1 archives that happen to use the newly reserved translationPosition
field for unrelated legacy data still open. The importer keeps finite anchors,
otherwise ignores only the unsupported anchor and preserves the rest of the
region. A 24-case model for rectangles and polygons rejects the prior archive
rejection behavior; regression tests cover the full import path.
