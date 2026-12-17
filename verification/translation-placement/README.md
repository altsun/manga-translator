# Translation placement at image edges

After paired-region editing, a 40 px box with requested center `x=0.5`
could reach `x=-19.5`. V1 archives legitimately preserve any finite requested
anchor and can reopen with the same defect. The projected writing frame and
guide now stay in the page. Oversized footprints are scaled uniformly for
display and export only. New drag/keyboard edits use the displayed position;
legacy storage is read as-is and does not need a migration. OCR, erase
coordinates, Keep, image size, and project format are unchanged.

## Rerun

- `node verification/translation-placement/check.mjs` enumerates 21,600
  synthetic angle, shape, page-size, and anchor combinations. An independent
  vertex oracle checks rotated writing-frame corners and polygon vertices,
  maximal uniform scale up to 1, closest feasible center on each axis,
  unchanged source, and unchanged Keep geometry. It also rejects three
  alternatives: center-only clamping, using unrotated extents, and not shrinking
  an oversized frame. The existing region-guide verifier runs this check in CI.
- `npm test` runs the targeted regressions together with the client unit suite.
- For browser coverage, run
  `CHROME_BIN=/path/to/chromium MT_JSZIP_PATH=/path/to/jszip-3.10.2/dist/jszip.min.js node verification/region-guides/browser.mjs`.
  Use a locally installed JSZip 3.10.2 distribution from the public npm package,
  the same version the app uses. The fixture uses only loopback resources
  with external requests blocked. At widths 1150 and 390 it reopens a real v1
  archive containing off-page rectangle and polygon anchors, verifies their
  stored geometry, then decodes actual PNG and ZIP exports and compares their
  pixels to the canvas preview. No real manga, OCR, or translation API is used.

Containment is for the guide and nominal rotated layout frame up to numeric
tolerance. It does not promise that manually oversized glyphs with Auto Fit
disabled, or text that already overflows its own layout, will fit. It does not
change source/erase geometry if the source itself extends off the image.

## Legacy cleaned raster

Both comparison and PNG/ZIP output use the decoded original page dimensions.
If a v1 archive contains a differently sized cleaned raster, the renderer
maps it to the whole original page before restoring Keep pixels and placing
translations. It does not rewrite the archive or adjust OCR coordinates.
This assumes the cleaned raster covers the same full page; no crop or offset
can be inferred from v1.

Run `node verification/translation-placement/check-render-space.mjs` for the
bounded Canvas contract: 200 combinations of page and clean dimensions,
intrinsic versus element sizes, and cleaned versus uncleaned paths. The
renderer and PNG wrapper passed all states; using cleaned dimensions or
drawing without resampling each failed the check. The region-guide CI invokes
this verifier. It checks draw calls, not interpolation fidelity. The above
Chromium fixture also round-trips a 157 × 181 cleaned raster on a 320 × 400
original, verifies Keep and background samples, and checks PNG/ZIP pixels.

## Canvas or PNG encoder failure

Use the original page coordinates only if the browser can allocate a working
canvas. The renderer and comparison canvas write, read back, and remove an
opaque 1 px probe before drawing. A missing context, silent backing-store
failure, or reported context loss aborts the raster operation. Compare clears
the failed raster and interactive guides. PNG and ZIP identify the failing
page and do not download an empty PNG or partial archive; project data and
the editable v1 backup remain available. This change adds no fixed device
limit and makes no claim that a successful sample guarantees later operations
under memory pressure, or predicts the capacity of any browser/device.

Run `node verification/translation-placement/check-export-failure.mjs` for
eight renderer/encoder outcomes and 2,048 bounded traces against the real UI
handlers with simulated dependencies: a three-page ZIP and three possible
standalone PNG selections for each outcome tuple. It verifies no download
or success on error, ZIP completion only when every page encodes, page
identity in the error, unchanged project data, and release of the busy
state. Both negative controls (continuing ZIP after failure and reporting a
false PNG success) are rejected. The region-guide CI runs the same verifier.
The extracted handlers include the profile-review gate added for translation
rules, so the fixture explicitly supplies the production `keepOriginalEnabled`
predicate and inert `confirm`/`schedulePersist` callbacks. Its empty-region
failure traces do not approve reviews; the gate itself is checked exhaustively
by `node verification/formal/check-export-review.mjs` as part of
`npm run verify:formal`.

The Chromium command above also passed at widths 1150 and 390 with a silently
unavailable comparison canvas and a null PNG on the second ZIP page. It
checks that no invalid/partial file is downloaded, retries a complete ZIP,
and round-trips the saved v1 backup. These are deterministic faults injected
at the browser boundary, not a measurement of physical browser limits.

## Project replacement during export

PNG and ZIP capture the initiating project identity and filename at click
time. If the workspace is replaced while work is awaiting an encoder, frame
yield, or ZIP compression, the handler stops silently: it does not download,
start another page after cancellation, or overwrite the new project's status.
A rename within the same project keeps the initiating filename.

The export-failure verifier also runs 24 bounded schedules, injecting a
workspace replacement or same-project rename at each of seven asynchronous
ZIP stages or the standalone PNG encoder. It checks the download count,
filename, absence of stale progress/error messages or subsequent pages, and
busy-state release. Removing the cancellation, allowing a download after
compression, and allowing a stale error each fail the verifier. This checks
observable cancellation, not abortion of an already-running browser encoder.
The offline Chromium fixture pauses the real first encoder callback in both
PNG and ZIP, uses New Project, releases the callback, and checks there is no
download, no further encode, and no status overwrite.

## Page-list changes during export

A ZIP is cancelled if the initiating project changes or if its page list is
replaced or differs from the captured ordered page identities at an export
boundary. If still in the same project, the UI explains the cancellation and
invites a fresh export. No next page is rendered after cancellation and no
incomplete or obsolete ZIP is downloaded, including when deletion happens
during compression. Standalone PNG is also suppressed when its own page
has been removed; navigation or edits to unrelated pages do not cancel it.

The same verifier explores 58 additional schedules: deletion, addition,
reordering, or replacement during each of seven ZIP boundaries, with
successful and failed callbacks, plus removal during each outcome for PNG.
Three negative controls (ignore the list, skip the post-compression check,
or ignore deleted PNG pages) are rejected. The check observes ordered page
membership at asynchronous boundaries, not in-place edits to surviving page
contents or interruption of a browser encoder already running.
In the offline Chromium fixture, the real page-delete control removes the
second page while the first encoder is paused; no ZIP downloads, and the
retry's ZIP contains exactly the remaining page.
