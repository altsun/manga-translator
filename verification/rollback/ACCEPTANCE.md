# Native offline rollback acceptance

The historical control uses the exact pre-#23 commit
`4aee4235d6547eac6a92bfb2e500fcff4359599b` and the exact #23 merge
`fd1eb5e1b135c507c80f869b631d3008a9dba165`. Build both and the proposed tree
with `npm run build`; where a lock exists, first run
`npm ci --offline --ignore-scripts --no-audit --no-fund` with a populated cache.
The old tree has no vendored runtime. The active tree stages exact JSZip 3.10.2
and Tesseract 7.0.0 with their notices.

1. Use the independently recorded exact active vendor SHA-256 manifest to create
   a separate directory with `node scripts/prepare-rollback.mjs OLD_DIST ACTIVE_DIST RETAINED_DIST TRUSTED_VENDOR_SHA256_JSON`.
   Verify the actual exact-case output paths/digests against the old build union
   that independently recorded map. Do not create the trusted manifest from
   a candidate rollback artifact.
2. Install Playwright and Pillow in a test Python environment. Supply a native
   Chromium executable, a legible fixture font, the locked #23 `node_modules`
   directory, a scratch fixture directory, and an English trained-data fixture.
   The verified English fixture was the public `@tesseract.js-data/eng@1.0.0`
   file `4.0.0_best_int/eng.traineddata.gz`, SHA-256
   `45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91`.
   Put it in the scratch fixture directory (the runner also supports a local
   uncompressed fixture through `TESSDATA_ENG`).
3. Set `OLD_DIST`, `ACTIVE_DIST`, `RETAINED_DIST`, `LOCAL_NODE_MODULES`,
   `ROLLBACK_FIXTURE_DIR`, `ROLLBACK_FONT_PATH` and `CHROMIUM_PATH`. Run
   `python -B verification/rollback/browser.py`. Omitting `RETAINED_DIST`
   is a negative control and must stop before startup.
4. Run `npm test`, `npm run verify:formal`, `npm run verify:pages`,
   and `npm run build`. Use an LF checkout, as hosted Linux CI does;
   legacy checks outside this change assume LF source.

## Results and limits

- Real isolated Windows Chrome with native IndexedDB: all 11 case receipts
  passed. A bare rollback reproduces cold ZIP/launcher 404s and the missing
  worker of an already-warm launcher. With the actual retained artifact
  alone serving static files, OCR recognizes the independently drawn
  `ROLLBACK TEST`, both ZIP buttons and project round-trip work, a rejected
  malformed archive leaves saved state unchanged, and a reload restores the
  saved image, clean image and text. The warm launcher also loads a real cold
  worker from the retained artifact. Browser fixture is synthetic, one chapter;
  both ZIP entry points and membership were checked, not a multi-chapter
  sorting or stress test.
- Python `zipfile` and Pillow read the resulting bytes independently of JSZip;
  the archive and IndexedDB oracles check known fixture identity, dimensions
  and SHA-256 image digests. OCR uses the real browser worker and local
  locked OCR core and language fixtures; fonts, icons and unrelated AI wrapper
  are intercepted and external network disabled. This is not a CDN availability,
  Safari, crash recovery, unsaved-transaction recovery, or live hosting test.
- The file-map model and guards are specified in [SPEC](SPEC.md); the successful
  real browser cases supplement, not replace, those bounded checks. Neither the
  application nor any vendor binary is published by this verification.

The Windows LF run passed 239 unit tests, full formal and Pages suites, 27
bounded rollback states, eight case controls, and seven targeted mutants.

Run python -B verification/rollback/check_path_policy.py in the same suite.
The independent 39-case path oracle covers three selected static roots,
canonical local file routing, synthetic filesystem aliases, no directory
listing, and a two-file image-fixture allowlist. The private temporary
builds must remain immutable during the browser replay. This is not a
concurrent-filesystem or live-server security proof.

Six additional abstract component-identity controls verify literal case and
strict descendant semantics; the canonical candidate ancestor must also be
the same filesystem directory. The different-name native junction control
ran on Windows; no case-sensitive junction fixture was provisioned.
