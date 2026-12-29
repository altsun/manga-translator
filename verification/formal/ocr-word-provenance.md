# Optional OCR word geometry provenance (L3 bounded model)

Base revision: `40ba5222cd2c53cb61795f092db4e17543d17fdb` (fork-main,
0.14.117). No release version, eraser, cleanup mask, paint policy, provider,
model cache or image preprocessing policy is changed.

## Specification

* OCR text and optional geometry are distinct. The region OCR string remains
  normalized as before. Page OCR uses the existing center/line assignment.
  The strict geometry parser refuses a malformed TSV as a whole. For the
  existing source-text lane only, recognition preserves the prior best-effort
  parser (first-line skip, word-row and text filtering, numeric coercions):
  valid rows in a mixed invalid document still contribute to text, but the
  entire document remains invalid for geometry. A structurally valid
  headerless first word is retained. Missing or invalid TSV cannot create
  geometry; page OCR with no usable words leaves previous source text unchanged.
* A word row has the canonical named TSV schema (optional BOM, LF/CRLF), or
  a structurally valid headerless first row. Numeric fields and confidence
  are bounded, finite and validated, and word boxes have strictly positive
  dimensions. Empty, malformed, truncated or oversized input does not
  establish geometry. No extra transcript is persisted.
* Optional evidence is versioned and binds the exact original encoded raster
  asset bytes (SHA-256), decoded width/height, page identity, OCR source UTF-8
  SHA-256, region ID and integer axis rectangle, OCR language/mode, and
  exact realized crop/canvas transform. Page-mode also binds a digest of the
  ordered complete axis-region layout. Original input rectangles are retained
  with confidence and conservatively projected page rectangles (floor/ceil).
  All boxes must lie wholly within the intended region; rotation, quadrilateral
  regions, ambiguous page-mode word assignment, malformed mappings, absent
  crypto, missing/invalid geometry and limits fail closed. Text extraction
  still follows the existing crop path; geometries may be absent.
* Limits: 2,000,000 UTF-8 TSV bytes, 32,768 rows, 1,024 boxes per record,
  64 MiB source image, 1,000,000 UTF-8 source bytes, 65,535 page dimensions,
  at most 1,024 region descriptors for the page-mode layout. These are
  evidence admission bounds, not image import/release limits.
* A prepared result is admitted only if the exact captured Blob identity,
  settings, geometry and OCR source context still agree at publication.
  Translation-only changes are unrelated to source evidence. Source edits,
  changes to the geometry/region map, language/mode or original asset make
  stale evidence unusable. Unbound or stale records are omitted from snapshots.
  History snapshots without local binding may also drop optional metadata
  conservatively. No raw provenance field by itself is trusted.
* Legacy workspace and multi-chapter archive round trips and both IndexedDB
  stores retain only valid optional evidence. On import/restore recompute
  actual source and original-asset hashes and exact geometry; a conflicting
  outer/nested workspace record is omitted. Old archives without evidence
  still restore the existing original/clean rasters, region text and settings.
  Reader-origin single-page detachment deliberately strips this optional
  record because the old source page ID must not appear in the detached
  export. Local unchanged-ID single-page export retains valid evidence.

## Independent checks

Run (Node 24, existing pinned JSZip and Tesseract packages; no model invocation):

```sh
node verification/formal/check-ocr-word-provenance.mjs
node --test test/automation.test.js
npm test
npm run verify:formal
npm run build
```

The bounded check is included in `verify:formal`. The oracle fixes a literal
TSV table and a quarter-pixel projection geometry, then enumerates 1,232
worlds independently of the generalized projection implementation (190
admitted; 1,042 refused). A separate literal clipped-crop and 1.5x crop
matrix verifies rounding/boundary cases. A Node SHA-256 implementation
independently checks exact bytes. Reason-specific mismatch controls exercise
the actual production admission and snapshot functions, not a parallel
predicate. Eight literal recognition-compatibility cases separately check
strict admission vs prior best-effort text. Seven single-site mutants are
imported from actual altered source: drop fallback source words, falsely
grant fallback geometry status, skip the headerless first row, omit region
containment, ignore source context, ignore raster digest, ignore page layout.
All must fail with an assertion, not a syntax/transport failure. Actual JSZip/PNG
legacy/workspace fixtures include old-format absence, outer/nested
disagreement, independent reconstruction and reader detachment. Existing
font, storage-revision and recovery-provenance harnesses use the same
production helpers and retain their existing assertions.

Native Chrome (fresh isolated profile, ephemeral loopback server, external
host resolution blocked; no actual page, provider or model):

```powershell
$env:CHROME_BIN = "C:\Program Files\Google\Chrome\Application\chrome.exe"
node verification/formal/browser-ocr-word-provenance.mjs
```

This tests actual browser SHA-256, native canvas PNG encoding/decoding,
legacy/workspace IndexedDB persistence, ZIP export/reimport, translation-only
retention, source edit and image replacement invalidation. No UI affordance
or presentation changed, so no screenshot is needed.

## Observed native Windows receipt (2026-12-29)

Node 24.22.1; Google Chrome 159.0.8154.113; dependencies restored with
`npm ci --offline --ignore-scripts --no-audit --no-fund` (exit 0).

* New final bounded check: exit 0; 22 strict TSV cases, eight literal
  recognition-compatibility cases, 1,232 geometry worlds (190 positives),
  FP=0/FN=0 **within that finite projection domain**, five map boundary
  controls, 37 identity/refusal controls, six archive checks,
  7/7 actual-source mutants killed.
* Actual editor orchestration: 19/19 tests, including seven reason-specific
  lanes (valid region, wrong map, changed source, changed raster, invalid
  TSV, unique page assignment, ambiguous page assignment). The added
  mixed-row integration uses real recognize() and page runOcr() with only
  the provider-worker boundary stubbed: canonical returns ABC DEF and
  geometry, mixed invalid returns ABC GHI and removes previous geometry;
  translation unchanged and paint never invoked. No actual inference or
  painting in the synthetic fixture.
* Native browser final probe: eight controls, exit 0.
* Prior v1 complete formal suite and build passed. The independent review
  then identified mixed-row source-text loss, corrected in this revision.
  Final v2 full formal suite and build both exit 0.
* V2 default `npm test`: 349 tests, 344 passed, four host-only skips, one
  existing `test/release-version.test.js` child-process ETIMEDOUT (exit 1).
  The unmodified 45-second Windows release verifier cap remains in force.
  No assertion, CI or timeout changes. The unmodified v1 suite previously
  passed all 348 tests except four existing skips. V2 full sequential
  replay (`npm test -- --test-concurrency=1`): exit 0, 349 tests, 345
  passed, four host-only skips, zero failed (60.20 s). This does not
  reclassify the default parallel invocation as green.

## Evidence limits

This is structural source-asset provenance, not a cryptographic attestation
that Tesseract generated a particular word, a semantic word-to-source
mapping, a decoded pixel hash, coordinate correctness for rotated/curved
text, or recognition quality on unseen manga. An imported record can be
fabricated with matching hashes; no automatic erasure decision consumes
this record. The supported TSV forms are synthetic literal fixtures for
the pinned engine's string interface, not a claim about any specific
private engine output. The raster hash identifies original encoded bytes;
decoded raster shape also has an independent exact dimensions check.
No model or real manga input was used, no new OCR was invoked, and no
production repair, security assertion, release or deployment is authorized
by this proof.
