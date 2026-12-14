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
