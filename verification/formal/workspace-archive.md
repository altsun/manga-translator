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
