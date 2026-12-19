# Nested duplicate sign labels

**Property:** suppress only the small, near-top label of a uniquely matching tall sign with matching nonempty OCR and translated strings. Retain an independent region if placement or styles are explicitly edited, the boxes do not satisfy the narrow containment criteria, the strings differ, or there is a third candidate. The source guides and original geometry, cleanup masks and saved data are unchanged.

**Replay:** `node verification/nested-labels/check.mjs` or `npm run verify:formal`. The expected geometry, content, ordering and ambiguity cases are independently specified as classification tables. The model covers the enumerated axis-aligned sign/header shapes and overrides, not general OCR de-duplication or all overlapping regions. It checks a presentation decision; it does not prove visual legibility.

**Results:** 624 bounded states and two parent counterexamples pass. On the local real page, Chromium recorded one label (three text lines) at the primary sign and none at the duplicate header in the preview raster and PNG output. A differing OCR string restored both labels. The page and archive were unchanged. The app preserves both original guides for editing.
