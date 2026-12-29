# Single selected page project export (L3/L4 bounded scope)

## Specification

This command is a portable **local** one-page v3 workspace, not PNG flattening,
a reader synchronization, or a save. Only the exact active chapter/page is
eligible. Ambiguous chapter or project-wide page IDs, pending pages, missing
originals, malformed assets, unresolved cleanup recovery/retry and mismatched
raster dimensions fail closed. A completed export is derived from a detached
snapshot; selection, editor epoch/generation, relevant metadata and raster
references must still match before download. A dirty editor can export when
quiescent; export never acknowledges saves, touches persistence or flushes.
The existing import path assigns a new project ID. Manual-origin page/chapter IDs are retained; reader-origin IDs are replaced with new detached local IDs, reader ownership fields/URLs and identifying display names are omitted,
and distrusts imported cleanup approval. Historical omitted review/brush
provenance remains marked; old clean manual strokes are subject to the
existing importer history-loss policy, not presented as restored. The original
full workspace export/import contract is unchanged.

The page's regions, original/clean raster, brush mask and page style data are
retained. The selected manual chapter's title/number are retained; reader-origin exports keep only the chapter number with generic labels. All other chapter
inventory, project-wide glossary, TM, custom profile/history, source link,
reader source/ownership, and provider settings are not copied. Only the
selected workspace's refinements to OCR/direction/autoFont/default style
settings are copied; other settings default. A selected page may itself
contain private content; do not share a real export without permission.

## Reproducible checks

- `node verification/formal/check-single-page-export.mjs`: native Windows
  Node 24.22.3, 96 exhaustive bounded selection/ambiguity/pending/retry worlds,
  3 admissions, zero FP/FN relative to separately enumerated literal allowed
  pairs. Actual zipped original and clean PNG bytes checked via independently
  generated known bytes and CRC; actual workspace reimport of those bytes,
  selected metadata and raster roundtrip. Seven stale state controls, three
  recovery refusals, malformed dimension control, explicit generation
  witness. Four source mutants demonstrate loss of duplicate refusal, fallback
  selection, recovery refusal and inclusion of a foreign page; historical
  brush provenance loss is preserved and missing working raster refused.
- Real reader-origin fixture uses the production constructors and embedded reader project/chapter/item IDs. Both nested ZIP manifests reject all 13 independently listed source identifiers; actual reimport retains selected bytes and detached IDs. Six provenance staleness controls, three nested/unknown provenance refusal controls, and one real identity-detachment source mutant. The portable page field allowlist rejects unknown extensions rather than silently losing or disclosing them. Staleness comparison reads original source inputs without allocating project IDs or cloning page assets.
- `node verification/formal/check-workspace-archive.mjs`: existing 2048
  admission states, 13 placeholder states, 40 legacy marker + 24 missing-ID
  native roundtrips, 77 allocations, seven defective-export controls passed.
- `node verification/autosave/check.mjs`: existing 38977 bounded history traces,
  two directed witnesses, five semantic mutations passed.
- Native installed Chrome via `node verification/formal/browser-single-page-export.mjs`
  with `CHROME_BIN` set to the installed browser. Test-only loopback synthetic
  profile and embedded locked JSZip, external DNS mapped NOTFOUND; verifies real
  editor click and intercepted blob (no OS file dialog), native PNG decode,
  exact SHA-256 original/clean bytes on actual reimport, identity isolation,
  selected text and brush provenance and unchanged stored workspace.
  Before run `MT_BEFORE=1`; uses explicit base
  `2d2583e968f1d56c25520955a4064668c1d431e8`. Optional `MT_SCREENSHOT` captures
  outside the checkout. Both before/after runs passed at 1280x820,
  light theme, Vietnamese, same Chapter 2 synthetic scene. Screenshots will
  need exact final revision binding before PR. No real data, API, model,
  production deployment or mobile/assistive technology acceptance.

Proof limits: finite selection model, not an unbounded proof or a guarantee
of every possible malformed third-party project archive. The browser test
covers one ready selected page with historic omission; independent finite
controls cover stale/retry/ambiguous paths. Native actual download write,
all device viewports and provider/production acceptance NOT RUN.

## Owner-approved paired visual evidence

Same native Chrome synthetic Chapter 2 scene, Vietnamese/light, 1280x820.
Before exact base `2d2583e968f1d56c25520955a4064668c1d431e8`; after exact
reviewed source tree `5258dad567789d92a5ddea1fc6b6f6f794b22548` (this final
commit adds only evidence and this receipt on top). The after image includes
new menu action and historical omission warning. No real manga or personal
records. Final signed HEAD is identified in PR and review.

- [Before](single-page-export-ui-evidence/before.png) SHA256
  `4d0a2a84507a9fd586f42dbd7b1a46a88405f2fa3296cf72fb5006215d8efdd6`.
- [After](single-page-export-ui-evidence/after.png) SHA256
  `d3881193ee203c1a1b8130fffd36d7b84463de5ffd8c8907233a16a1fd8348a8`.

After reader-origin privacy correction, native full `npm run verify:formal`
exit 0 (Node 24.22.3), both fresh native browser witnesses PASS. Existing
known dialogue editorial baseline deviations unchanged; no new deviations.
Actual reader constructor controls cover 13 literal source markers absent
from both ZIP manifests, 6 stale and 3 nested provenance controls and one
actual detachment mutant. This is not anonymization of selected image/text.
