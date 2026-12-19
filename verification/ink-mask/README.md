# Detected lettering mask

Run `node verification/ink-mask/check.mjs` and `npm test` on Node 24.

The bounded checker exhausts all 4,096 subsets of a fixed 12-pixel glyph
area inside an oversized detection box, with an independent edge-connected line.
An independently enumerated one-pixel halo defines the expected sparse mask. The
checker rejects a full-box mask on an admitted sparse case and routing the final
blend through an unrelated rectangle. It also checks address translation into
the canvas path and runs for the actual model-mask and output-clip wiring.

The sparse path applies only to unrotated detected text in text mode. It rejects
connected edge artwork, large components, empty and oversized crops. Analysis
expands a few pixels beyond the detector box and restricts selected components
to the original focus, so glyphs clipped at a tight detection edge remain
complete isolated components while artwork crossing the outer crop stays
rejected. AI cleanup first uses the conservative dark-on-light mask and, when
that cannot isolate the lettering, enables an adaptive light-lettering route:
isolated bright glyph interiors are selected and dilated by a bounded 2–3 pixel
reach to cover outlined white/colored text on dark textured artwork without
masking the full detection box. The LaMa reach is four pixels so the full dark
outline and one-pixel i-dots are removed, while the mask remains below 48% of
the crop. If neither sparse route is reliable, the
bounded detected text box is erased by flat-background sampling or a LaMa
full-box mask instead of silently leaving the original lettering. Disabled,
kept and untranslated preview regions never paint. Manual/rotated regions and
explicit non-text erase modes keep their existing paths.

When the conservative paper-brightness gate rejects a busy crop, adaptive
cleanup also retries the bounded dark-component selection with that gate
relaxed and keeps whichever polarity candidate covers more ink. If the dark
ink is surrounded by a white halo (the inner ring is almost entirely
near-white and drops by at least 25 percentage points by the outer rings), a
bounded square dilation of up to four pixels, capped at 60% of the crop, covers
the outline as well; the legacy tight path and plain-white-paper masks stay
byte-identical. This handles black SFX lettering with a white border over
vertical screentone or artwork. Unit regressions cover the outlined-screentone,
mid-tone-without-halo and broader-light-candidate cases.

For sparse runs, the fixed 512×512 LaMa result is upscaled back to the native
window and then finished by `src/inpaint-texture.js`: the crop-relative runs
become a native mask, high-frequency grain is sampled from clean surrounding
background and added inside that mask, and a one-pixel outer feather blends the
modeled pixels into the already accumulated page, so overlapping context
windows cannot restore earlier erased glyphs. Grain is still sampled from the
original texture. `blendInpaintRegion` therefore draws
the run tile through its native alpha instead of applying a second exact clip.
`verification/formal/check-inpaint-texture.mjs` exhausts the projection, feather,
composite, grain-guard and wiring invariants.
`verification/ink-mask/cleanup-browser.html` also runs that native path with a
stubbed model; its `outlined-dark` fixture must report zero residual outline,
zero edits outside the feather, nonzero grain restoration and exactly one
model call.

This verifies geometric bounds and routing, not glyph recognition or exact
contours for arbitrary manga. Interior artwork resembling a glyph can still be
selected in the sparse route; outlines wider than the configured reach or
ambiguous low-contrast regions still take the bounded fallback. No private manga
image, Gemini key or live deployment was used. On a project copy with an existing
clean raster, rerun AI text erase so the new policy is applied to the original;
opening an old saved archive alone does not rebuild its raster. Rerunning
replaces the previous clean layer on success, so preserve the original project
if it has manual cleanup.

A separate 32-case matrix transposes horizontal lines and vertical columns.
It accepts a near-square glyph spanning only the crop’s short axis, keeps
rejecting a component that touches the border, and rejects long rules. The old
single-axis rule is the negative control; real font masks remain unverified.

## Model-mask projection

The same native ink runs drive the final composite clip. Each 512×512 model
cell is enabled if and only if it has positive-area overlap with a selected
source pixel after crop translation. Integer inequalities independently
verify 54,000 bounded cases; a 2096→512 one-pixel regression and four
negative controls cover dropped ink, a full sparse mask, the empty guard and
success accounting. A synthetic canvas test exercises the empty-mask path through
`inpaintImage`: manual/geometric regions with no mask are skipped without
initializing LaMa, while ambiguous detected text uses the bounded text-box
fallback. The model may
receive a whole coarse cell for a single thin stroke; that does not widen the
native-resolution composite clip. This does not establish browser rendering
or the output quality of the real ONNX model. The manual brush path is unchanged.

## Non-AI preview and export

Detected text-mode regions do not paint at all until they have nonblank
translated text. Once translated, a supported rectangular region paints its
selected native-resolution runs when available. An ambiguous, dark, rotated or
unreadable detected region paints a bounded fallback over the detected text box
instead of leaving the source beneath the translation. Compare/PNG/ZIP render to
canvas; single-pane editing renders the same ordered fill descriptors as SVG
above the original. No full-page overlay canvas is allocated. Only bounded
per-region samples use a canvas; a sample failure still preserves a bounded
fallback rather than hiding the region. Existing LaMa clean rasters are
unchanged; rerun AI text erase to rebuild them with the new policy.

The Node checker above passed 432 classification/style/content/background
states and two routing mutations. An independent pixel set defines the expected
one-pixel halo on the synthetic light page, and the frame touching the expanded
analysis edge is excluded. Dedicated cleanup-policy and all-caps models are
verified by `npm run verify:formal`; unit tests cover both successful sparse
masks and flat text-box fallbacks.

For browser-level checks, open `verification/ink-mask/fallback-browser.html`
from the local server (`npm run serve`) and expect PASS. This fixture compares
actual preview pixels and decoded PNG pixels for synthetic art. The local
Chromium launcher had no browser binary, so the browser fixture, single-pane
visual appearance and the real manga/model are not verified by these runs.

### Layer priority

The same descriptor list drives the single-pane SVG and compare/export.
The bounded order check executes both entry points against a synthetic
SVG sink and recording canvas at an overlap. It explores all 16 ordered subsets of a
detected ink region, a manual rectangle and a quadrilateral. The last
covering region must win. The old order (detected fills always on top)
fails six cases. This check does not model compositor antialiasing, pointer
timing, or real browser pixels.


### Image request identity

A render ticket changes on each request, even when reloading the same page.
A stale load cannot commit; the SVG sampler is enabled only when the
committed image belongs to the active page/blob and the completed DOM image
reports the same source. The bounded checker explores all 720 orderings of
three request/completion pairs, with 25,920 observations over image identity
and load state. The overlap model also simulates loss of the crop canvas:
only the detected fill is omitted, and the explicit rectangle and
quadrilateral remain ordered. These checks do not simulate browser resource
limits, image decoding, painting or event dispatch.

### Undo/Redo and archive admission

History may replace the active page object without changing its blob. The
gate rebinds only if the visible image still matches the prior ticket and
the replacement has the same page ID and blob; otherwise it requests a fresh
render. The unit test rejects changed IDs, changed blobs, mismatched sources
and an old ticket after a successful rebind.

Before archive open can replace editor state, all declared original/clean
images must exist and decode and the detached project must save successfully.
The new editor and its undo root are published synchronously after the
IndexedDB transaction completes. The old UI is inert while opening, but its
autosaves still run during detached preparation. Before the replacement
write, the old workspace is checkpointed and timers pause. Publication
discards only old deferrals; saves requested after publication are replayed. If the browser fails to render after the durable commit, the UI
reports a display error for the saved project rather than a failed import.

The model runs the actual importer with archive and decoder doubles through
162 inputs. Another bounded model covers 10,080 timings of editor and timer events around
successful or failed handoff, with an explicit old/new-save negative control.
A 72-case metadata matrix rejects malformed geometry, text and style while
defaulting valid legacy styles before save. Source checks enforce checkpoint,
save and publication order and input lock. Negative controls remove decoding,
awaiting the save, the input lock, and retention of post-publication saves.
The suite also passes with Promise.withResolvers deliberately unavailable;
this is not an actual Node 20 execution.
These checks do not exercise real browser input dispatch, browser image
decoders, IndexedDB transactions or multiple tabs.

A separate 36-case geometry matrix preserves finite vertices and original
text for legacy quads that collapse to a line or point. Negative dimensions,
malformed quad vertices still reject. Legacy zero-size rectangles are repaired
to a one-pixel minimum on the collapsed axis, without moving their origin or
altering text. The same repair runs when turning off quad mode. This checks
the importer and conversion wiring rather than native pointer events. The project-open regression
also waits for the save callback to enter and holds it across an event-loop
turn; removing the await from the production helper makes that test fail.

The toolbar model checks 16 stored values against the five actual options
in the HTML. Legacy or malformed values fall back to center before save and
again at class application (including old IndexedDB data). The raw whitespace
token is a negative control. The unit fixture opens archives with invalid
toolbar values and verifies their pages remain available. No real browser
DOM activation or IndexedDB write was exercised.


Page dimensions come from each original image decoder, never from the archive
metadata or the clean raster. Sixty bounded combinations exercise the real
importer with a decoder double. The activation wiring rejects the negative
control that does not await page-list rendering before success. Browser
decoding and DOM/IndexedDB interactions still require real-browser acceptance.
The old-workspace checkpoint is intentionally fail-closed on quota errors;
the save-boundary test rejects a replacement if that checkpoint fails, and the
UI now directs the user to export and reduce the current project before retrying.

Archive validation remains sequential and now reports progress, limits each
image decode to 20 seconds and all original/clean decoding to three minutes.
The budget is mindful of older archives: it does not impose a page-count limit
or silently drop undecodable clean layers. The browser timer can be delayed
by a blocked event loop, and these are not ZIP expansion or memory limits.
A 216-case timing matrix checks per-image/aggregate boundaries and no further
decode after exhaustion. The IndexedDB double reproduces a quota request event
before the transaction error is populated and verifies rejection only after
abort. A source negative control demonstrates why an already-started page
selection may persist during detached archive preparation but must not write
after the editor has switched models. These checks do not run on a live
browser, IndexedDB, or a real archive.

Archive text, fill and outline colors are canonical opaque RGB hex values;
invalid entries use style defaults and invalid palette entries are omitted.
For restored older projects, color inputs receive values through DOM properties,
and swatches use dataset/CSS properties, not interpolated HTML. The bounded
checker covers 54 color/fallback combinations, checks those sink bindings and
rejects two weakened wiring cases. Import fixtures preserve captions and valid
palette colors without relying on a live browser or a script execution test.

### Archive Open completion in Compare mode

Run `node --test test/project-open-display.test.js` (also included in `npm test`).
The finite model executes the production Open, page activation, and comparison
functions with scripted browser/storage boundaries. It enumerates 80 cases:
10 outcomes × comparison enabled/disabled × clean/original layer × competing
background refresh present/absent. Success in Compare mode requires the initial
draw to complete while Open still holds the editor inert. A post-commit display
failure reports a saved project that could not be displayed, without reverting
storage; a pre-commit failure keeps the prior workspace. Stale image work cannot
paint. A negative control that removes the compare await is rejected.

Result: all 80 cases and the negative control passed. The model does not certify
native canvas allocation, browser-only silent drawing failures, GPU behavior,
IndexedDB quota, or resource limits.

### Shared workspace revisions and disposable page controls

Run `node --test test/project-persist.test.js test/project-open-display.test.js`
(included in `npm test`). The two-tab storage fixture runs the production
restore and write handlers against a serialized, rollback-capable transaction
model. Its 24 schedules vary the other tab's write before, between, or after
the Open checkpoint/replacement, candidate quota failure, competitor reload,
and unversioned vs. versioned initial storage. A stale writer cannot change
either pages or metadata; an abort preserves the last committed matching pair.
A negative control disables the revision check and is rejected. Separate
controls cover same-tab queued writes and request-level quota errors.

The 80-case display model also checks which project's page buttons remain on
unlock, even when rendering fails and old and new pages share the same ID.
The wiring verifier rejects skipping the awaited rebuild. On commit, old
controls are cleared before attempting to rebuild or display the new project.
All cases and controls passed.

Limits: synthetic scheduling, not real multi-tab IndexedDB or canvas acceptance.
Both tabs must run the revision-aware editor for this guarantee. Existing
unversioned data is read without a migration and gains a revision on first
save. The model does not cover old code that still writes without revisions,
external origin-data deletion, crash durability, or hand-merging unsaved edits.

### Project image, controls, and pending TM ownership

Run `node --test test/project-image-ownership.test.js test/project-open-display.test.js test/project-persist.test.js`.
The model executes real cache, thumbnail queue, TM and Open functions with deterministic
browser boundaries. It checks 12 queue schedules (three completion orders
permuted, with identical or different replacement blobs), 8 original/clean cache
interleavings, six timer/checkpoint/publication orders, and the 80 Open display
cases above. Old queue entries may neither populate replacement caches nor autosave;
old region/inspector controls must be removed before the replacement can unlock;
a pending translation-memory update must be settled into the outgoing model before
its checkpoint and must never reach a replacement. Revision writes are tested
without a secure-context-only random UUID API. Removing queue and completion
guards, inspector invalidation, or checkpoint settlement fails the corresponding
check. All model cases and controls passed.

Limits: simulated image/DOM/IndexedDB boundaries, no real-browser acceptance, no
random-collision proof, and no validation of pixels or image decoder internals.

### LaMa antialias fringe

Run `node verification/ink-mask/check.mjs` and
`node --test test/ink-mask.test.js`. For automatically detected upright text,
the same sparse runs drive the LaMa model mask and the native-size compositor
clip. The extra fringe is used only by AI cleanup and saved-raster ghost
repair: a pixel must be neutral, adequately opaque, inside the crop, no more
than two cardinal steps through eligible pixels from admitted ink, and not next
to a rejected dark component. The regular screen preview keeps its previous
mask and detection still does not erase. If the
expanded selection exceeds existing area/run bounds, retain the previous sparse
mask; never fill the entire rectangle.

Neutral antialias shades 176–244 are eligible, including the full 226–244 band
up to the paper threshold; 245 and above remain paper. The earlier cutoff at 225
left outer antialias pixels unmasked and could preserve a faint glyph-shaped
residue after cleanup or saved-raster repair.

Result: 235,298 neighborhood states (seven pixel categories, six positions,
with/without an outline), two negative controls and focused regression tests
passed. This checks coverage and mask boundaries with synthetic RGBA data,
not neural inference quality on an actual manga page. Light text on dark
artwork bypasses the sparse route and uses the bounded text-box fallback.

### Uniform paper bypass

Run `node verification/ink-mask/check.mjs` and `node --test test/flat-paper.test.js`.
For detected upright text only, if at least 98% of unmasked interior samples
and 90% of the rim are near-white neutral, and one observed opaque RGB tone
covers at least 80% of the unmasked interior, replace the same native sparse
glyph runs with that exact tone. When no sparse mask exists, a separate
fallback sampler accepts a dominant flat tone over at least 65% of interior
samples and 90% of the rim, then paints the bounded detected text box so
original text is not left behind. Dark, textured or busy boxes continue through
LaMa. Explicit rectangular and brush modes are unchanged.

The bounded verifier checks 972 cases around the three threshold boundaries
and the order of samples. It rejects a wiring control that paints the whole
rectangle for an admitted sparse mask. Unit regressions separately cover the
bounded fallback for an ambiguous crop. This heuristic does not
recognize every textured or colored background, and a synthetic canvas is
not browser or LaMa acceptance. No user images are included in tests.


### Distant panel lines inside the crop

A dark crop rim can be bypassed only when the unchanged ink-mask runs have
at least 16 unmasked samples within three pixels and every such sample is
opaque, light neutral and close to the dominant interior tone. The sampling
neighborhood is not an erase area. A dark line close to any selected pixel
still forces the existing LaMa route when the crop rim is dark. The verifier
runs 216 combinations of frame side, box dimensions and glyph-to-frame
distance, and rejects the former rim-only implementation. It also retains
the 972 admission cases and the whole-rectangle sparse-mask control. All passed
with synthetic inputs; no private image is included.
