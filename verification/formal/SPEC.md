# Formal verification: client workspace and transfer importer

This directory contains executable finite-state models for the stateful behavior changed by the
multi-chapter project and `manga-reader` transfer work. The models are deliberately smaller than
production state spaces, but preserve every safety-relevant transition. They are checked by an
exhaustive transition explorer written in plain Node.js (no external solver).

## Reproduce

```powershell
node --version
npm run verify:formal
```

The checker prints JSON with state/transition counts and `"verdict": "PASS"`. A violated invariant
throws with the shortest action trace that reaches it.

## Explicit specification and implementation mapping

| Model (`check-workspace.mjs`) | Code under verification | Required safety properties |
| --- | --- | --- |
| `workspaceRevisions` | `src/workspace.js` `writeProject`, revision check and per-project transaction | A save commits only if the tab's expected revision equals the current revision; a rejected stale write changes neither project rows nor tab expectations; a committed value is visible immediately; the writer advances its revision; saving one project never mutates another project; a stale other tab remains detectably stale. |
| `chapterIntegrity` | `src/workspace-model.js` chapter/page transitions and `src/transfer-import.js` replacement gate | A page can fill only its own pending slot; existing page slots and translation state are never overwritten by normal fill/bulk-fill; changed source snapshots are a no-op without explicit confirmation; an explicit replacement invalidates all old slots and translations; manual input switches to a manual chapter and cannot mutate reader pages, translations or fingerprint. |
| `importLoop` | `src/transfer-import.js` `importReaderChapter`/`importReaderChapters` | Successful pages are persisted and never overwritten on retry; failed pages remain visible gaps; a fatal transfer/quota error stops all later page transitions; no transition is enabled after a fatal stop. |
| `imageRetryPolicy` | `src/image-fetch.js`, `fetchImageBlob`, `fetchDirect`, `imgToBlob` in `src/main.js` | A retryable first failure gets exactly one retry on the same strategy; terminal errors or a failed retry move to the next strategy; a strategy gets at most two calls; success terminates the loop; when the public proxy switch is off, `images.weserv.nl` is absent from the strategy list and no external proxy call can occur. |
| `previewRasterPipeline` | `src/preview-downsample.js`; `previewRasterSize`, `downsamplePreview`, and the compare renderer in `src/main.js` | Preview dimensions follow `min(1, scale × DPR)`, are positive, and never upscale beyond the native page. Native-size previews do no resampling. Minified previews request successive high-quality bitmap halvings following a monotone plan that reduces each axis by at most 2× per step and ends at the exact target; every owned bitmap is closed. Rejected/unavailable bitmap resizing falls back to an alpha-weighted area filter whose output is checked against an independent oracle over every source/target pair in a bounded pixel domain. Export continues to use the native-resolution renderer. |

The chapter model uses three slots and bounded manual additions, the revision model uses two
projects/two tabs with revision bounded at two, and the import model uses one chapter of three
pages. The preview model exhaustively enumerates 8 × 8 native dimensions × 8 scales × 9 DPR values
for sizing, 12 × 12 × bounded-target pairs for the production halving planner, and every
source/target pair up to 5 × 5 pixels against an independent alpha-weighted box-filter oracle.
These bounds keep verification finite while retaining every branch used by production logic.

## Tool and result

- Tool: plain Node.js executable model checker `verification/formal/check-workspace.mjs`.
- Method: exhaustive breadth-first exploration of the explicit transition relation for stateful
  policies, plus direct bounded exhaustive invariant checking of the production preview sizing
  and resampling-plan functions.
- Checked properties: the five rows in the table above.
- Run command: `npm run verify:formal`.

## Assumptions and limits

- IndexedDB is assumed to provide atomic read-write transactions, transactional rollback/abort,
  and the snapshot isolation behavior used by `writeProject`. The model checks the algorithm's
  revision protocol, not Chromium's storage engine.
- A random 128-bit revision collision is assumed not to occur; crypto randomness quality itself
  is outside the finite model.
- `structuredClone`/Blob durability, browser memory limits and DOM rendering are outside these
  models. They are exercised by unit tests and the Chromium smoke checks, which are not substitutes
  for the proofs above.
- `createImageBitmap`, Canvas2D drawing, and browser presentation are environmental raster
  operations. The preview model proves dimension, route, quality-argument, halving-plan,
  monotonicity, bitmap-close, and area-filter arithmetic properties; native browser pixel output
  and GPU behavior remain outside the model and are checked separately in Chromium.
- Network CORS behavior and the external `images.weserv.nl` availability are environmental; the
  model proves only that the policy never selects it while disabled and bounds retry behavior.
- Transfer protocol cryptography and server-side authorization are modeled separately in the
  `manga-reader` repository at `verification/formal/check-transfer.mjs`.

