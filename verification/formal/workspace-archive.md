# Workspace archive export verification

Run `npm ci --ignore-scripts --no-audit --no-fund` (or use the installed
lockfile dependencies), then `node verification/formal/check-workspace-archive.mjs`.
The normal `npm run verify:formal` includes this offline check.

## Properties and evidence

- All chapter metadata is checked before ZIP allocation: stable exact IDs
  must be nonempty and unique within a chapter; nonpending originals must
  be nonempty Blobs. Legitimate pending placeholders keep their original
  outer positions and do not need image bytes. A present clean asset must
  also be a nonempty Blob. The finite model checks 2,048 independently
  labelled states and verifies a later invalid chapter cannot invoke ZIP
  creation. Hydration normalizes earlier placeholder markers with the same
  JavaScript truthiness already used by import and editing (for example,
  the string `"false"` is a truthy legacy marker, not parsed as false).
  The model tests 13 states and 40 native v2 import/re-export combinations;
  truly nonpending missing originals still refuse the entire export.
- Inner version-1 entries use disjoint positional
  `images/page-000001.original.png` and `images/page-000001.clean.png`
  roles, not page IDs. Original extensions keep the recorded MIME
  convention; missing cached MIME uses the source Blob type before falling
  back to PNG. Manifest IDs, chosen active IDs, annotations, clean-role byte
  identity, pending positions and chapter manifests remain unchanged.
- Actual active v2 export, JSZip 3.10.2 CRC verification, exact manifest
  lookup, and active v2 import are exercised with distinct generated
  PNG bytes for each role, including the former ID/clean-role collision.
  Historical v1 and nested v2 filenames are read through their manifests,
  not inferred. Injected image decode verifies known bytes and dimensions;
  this is not a claim about all browser codecs or all ZIPs.
- Four deliberate mutations demonstrate that omitting original validation,
  using one key for both image roles, and silently omitting missing
  nonpending originals, and retaining non-boolean hydrated placeholders
  are detected. No user archive, storage, cloud
  access, or relinking is involved.

This is a bounded verification of export admission and selected round-trip
properties. It does not repair an existing archive or infer whether that
archive's originals exist elsewhere.

For the reverse historical-reader compatibility check, use a clean local
worktree at `ff54c5c5c6ec8f2c33f99110f9c7a78c423d5bba` as the loader:

```sh
MANGA_HISTORICAL_READER=/path/to/old-worktree node verification/formal/check-workspace-archive.mjs
```

The optional run verifies both historical source blob IDs before exercising
its unchanged v1 and v2 readers on the new synthetic ZIPs. No network or
existing project file is needed.

## Legacy pending rows without a page ID (v2 compatibility)

Risk: **L3** — an intact workspace can become impossible to back up, so the
export/restore identity and original-byte invariants matter. This change does
not migrate the local database or change the archive schema. A source which
still contains ID-less pending metadata can export a usable portable copy.

### Specification and proof of the allocation model

Let C be the finite ordered list of chapters, each with its ordered page
rows. Let S initially contain every nonempty string page ID in C,
regardless of chapter or whether pending. A repairable row is an object with
canonical `pending === true`, ID absent/null/empty string and neither original
nor clean asset. Noncanonical historical markers are converted to booleans by
the existing hydration rule. Other rows are not repaired and must still pass
the existing preflight. For a repairable row at 1-based position (c,p),
choose the first free candidate from the distinct sequence
`legacy-pending:c:p`, `legacy-pending:c:p:1`, `legacy-pending:c:p:2`, … .
Add it to S, copy the row with that ID and preserve every other field.
The resulting ordered chapter snapshot, not the input, is serialized.

- **Existence/termination:** at any repair step the finite set S has
  cardinality m. The first m+1 pairwise distinct candidates cannot all
  be in S. Therefore a free ID exists and the loop terminates after at
  most m+1 membership tests (for representable array sizes).
- **Freshness:** initially S contains every explicit valid ID, including
  IDs in unvisited chapters. Inductively each chosen ID is outside S
  and then inserted; therefore no new ID equals an original explicit ID or
  another new ID. This does not make pre-existing duplicate IDs distinct.
- **Preservation:** mapping replaces exactly one row with a shallow
  copy containing only the newly assigned ID, leaves all other rows intact,
  and neither filtering nor reordering occurs. Preflight still validates
  completed rows and excludes pending rows only from the nested v1 image
  list; the full v2 manifest preserves the positions. IDs and asset
  references of completed rows cannot be changed by the allocation model.
- **Determinism and idempotence:** for the same ordered source rows and explicit ID
  set, the same traversal and first-free rule produce the same ID sequence by
  induction. Every repaired row now has a nonempty string ID; applying the
  repair again does nothing. The input object and source DB are not written.
- **Fail closed:** a completed row without ID, a non-string explicit ID,
  an ID-less pending row carrying an original/clean asset, or a duplicate
  explicit ID within a chapter remains invalid. Missing real originals or
  invalid clean assets still fail before any ZIP constructor.

This is a deductive proof of the allocation model under the finite-array,
canonical-boolean, non-mutating-caller, and representable-index assumptions.
It is not a machine-checked theorem about the JS engine, IndexedDB or every
possible archive. The implementation mapping is
`withLegacyPendingExportIds` -> existing `preflightProjectExportPages` ->
`projectMetadata` -> unchanged nested v1 writer. The bounded executable check
in `check-workspace-archive.mjs` independently constructs consecutive
collision prefixes (0–3), two missing rows, three missing-ID representations,
and a separate collision, giving 72 allocation states plus 5 nonrepairable
cases. Witnesses include a fresh ID, occupied prefix in a later chapter, a
nonrepairable completed row, and the same input prepared twice. Existing
2,048 preflight states and 40 marker cases remain checked; 24 additional real
ZIP cases exercise all three missing-ID forms × eight historical truthy
markers. Deleting the repair call, ignoring existing IDs, and repairing a
nonpending row are three targeted mutants; each is detected. The known-answer
oracle fixes expected IDs/order, metadata sentinels and independently generated
PNG bytes rather than inferring them from export output.

### Native browser and historical-reader verification

Build clean worktrees for the historical reader
`ff54c5c5c6ec8f2c33f99110f9c7a78c423d5bba`, unpatched main
`28071384abb36efe476e15020f02e6cad16dca45`, and the candidate. Run
`npm ci --ignore-scripts --no-audit --no-fund` and `npm run build` in each,
then (from the candidate):

```sh
OLD_DIST=/path/to/old/.hosting-dist \
BASE_DIST=/path/to/base/.hosting-dist \
ACTIVE_DIST=.hosting-dist CHROMIUM_PATH=/path/to/chromium \
python verification/formal/workspace-archive-browser.py
```

The browser check uses a fresh Playwright context, a loopback-only server,
real browser image decoding, native JSZip and IndexedDB, and a handcrafted
three-chapter historical v2 archive from Python's standard-library ZIP writer
and Pillow. The independent oracle reads the IndexedDB object stores directly
and compares SHA-256 and metadata against the original fixture. Python's
`zipfile` checks CRC and exact entries/bytes from the exported archive.
The old reader saves and reloads the historical fixture; main without the
patch rejects that same database for the intended ID error. The patched writer
exports it without a DB change, and new and old readers import, persist and
reload the result. Filling a restored pending row in the candidate preserves
its assigned ID and original image assets. Four negative controls reject
invalid identities or missing real bytes without modifying the source DB.
Set `MANGA_ARCHIVE_EVIDENCE_DIR` to a fresh folder to retain the synthetic
input/output ZIPs and fill image.
The browser test exercises production module interfaces, not the editor UI
download dialog or real remote manga-reader requests.

Scope limits: the source workspace retains its historical missing IDs until
a repaired backup is opened as a new local project; export never changes
source storage. The existing workspace import intentionally creates a new
project/library ID, while chapter and existing page IDs remain unchanged.
The archive/IndexedDB checks use globally unique existing page IDs (and
adversarial collisions with new candidate IDs). Existing duplicate IDs
across chapters are outside this allocation fix; the storage schema uses
project-wide page-ID keys and would need a separate compatibility assessment.
No guarantees for external readers, all browser engines, corrupt archives,
quota failures, or arbitrary-size workspaces follow from these bounded checks.

For the separate IndexedDB collision and editor-open admission invariant, see
[Workspace page identity at the local storage boundary](workspace-page-ids.md).
The portable ZIP codec itself still preserves distinct files in nested chapters.
