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

### Offline editor smoke (opt in)

```sh
CHROME_BIN=/path/to/chromium MT_JSZIP_PATH=/path/to/jszip-3.10.2/dist/jszip.min.js npm run smoke:browser
```

The smoke command requires a trusted local JSZip browser bundle. A missing or
unusable bundle fails the run instead of silently skipping exports. No package,
model, artwork or remote service is fetched by the harness. The guide-only
command above still works without JSZip. No additional hosted job is required.

**PASS** on Node 24.24.0 / Chromium 158, 1150 and 390 CSS pixels. The old
fixture timed out reading the legacy store after the editor moved to v2.
The same guide fixture now opens a synthetic v2 archive through the editor's
file input, selects a blank region, types `MM` via the input event, saves,
reads back the workspace from IndexedDB and waits for a *new document* on
reload. The same region must show the edit, with source text unchanged.
The edited corner is otherwise white: missing ink there is an error even
if preview and both exports agree. Real PNG and ZIP downloads are intercepted
in memory, decoded, and compared pixel-for-pixel with the 1:1 preview. The
existing rotation, canvas failure, retry and cancellation cases run too.

**Bounded verification: PASS.** `node verification/region-guides/check-reload.mjs`
(also run by `check.mjs`) exhausts every length-three sequence of edits to
either of two one-page manual chapters, with the same region ID and either
empty or nonempty text: 64 traces, 192 save/restore transitions. It executes
the chapter switch and storage codecs, using structured clones to model
committed snapshots. A separate last-write table indexed by chapter checks
edit isolation, active page and unchanged OCR after every reload. Both
mutations (stale translation, overwritten OCR) were rejected for their
respective assertions. This model assumes successful atomic storage and
does not prove browser layout, database scheduling or crash recovery.

**NOT RUN:** native Safari, real touch input, live OCR, model inference,
translation providers and production deployment. Narrow Chromium is not
a substitute for iPhone testing.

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

### Dense table-of-contents regression

The same offline Chromium smoke includes an authored three-column, eight-row
image. Detector boxes are synthetic: one large block and overlapping chapter
and page-number detections. Bypassing the row-ownership pass is the negative
control and gives two owners for the same glyph. The production path must
produce exactly one owner per authored column sample, preserve all rows, paint
mock translations in each row, and leave row gutters unchanged. It exercises
Canvas 2D and the production detection postprocessor/renderer, not the detector
model, OCR, Gemini, LaMa, or native Safari.
A second authored matrix has three complete rows and one Chapter 7-style row
with only a chapter box and one oversized title+page box. The raw negative
control keeps the merged box; the production matrix pass must infer the two
column gutters and return exactly three regions for every row.

### Consistent TOC body title size

The browser smoke additionally opens an editable TOC with short and long
titles, a manually styled title, and unrelated text. Independent per-box
sizing on the old version draws the default TOC titles at different sizes.
The production path must give the default titles one measured size, preserve
manual and non-TOC styles, leave the row gutters clear, and produce matching
comparison, PNG and ZIP pixels. All inputs are synthetic; there is no OCR,
external font download, translation service, or native Safari in this check.
Its merged title/page row also models the Chapter 7 failure mode: the legacy
OCR box extends past the page rail and its source string has a damaged closing
delimiter plus a trailing full stop. The row must still split into one shared
title size and a rail-aligned page number without changing the saved region.
The same Canvas fixture also models an older saved clean layer that still has
the gray source `101` under freshly typeset text. Preview must remove the
residue on verified flat paper while leaving both stored rasters unchanged;
textured paper must retain the saved raster.
