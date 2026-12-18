# Translation profile model (v0.14.5)

Run these commands from the repository root:

```powershell
node verification/formal/check-translation-profile.mjs
node verification/formal/check-export-review.mjs
node --test test/translation-profile.test.js test/gemini-request.test.js test/gemini-batch.test.js test/workspace-archive.test.js
npm run verify:formal
```

## Specification

The executable specification is `src/translation-profile.js`; the independent finite-domain
oracle and bounded exhaustive checks are in
`verification/formal/check-translation-profile.mjs`.

- **Normalization.** Missing or malformed profile fields normalize to safe defaults. Character
  and rule ids are unique, blank character/rule rows are ignored, exact-listener rules clear
  group fallbacks, and normalization is idempotent.
- **Address precedence.** An active rule matches speaker, exact/group/default listener criteria,
  and chapter bounds. Resolution ranks exact listener pair (4), listener group (3), character
  default (2), series default (1), then the narrower chapter interval. Equally specific
  overlapping winners are a conflict: neither rule is selected arbitrarily.
- **Conflict validation.** Reversed chapter bounds are rejected. Two rules with the same target,
  rank, width and overlapping chapter interval are rejected. A wider series/phase rule plus a
  narrower override is accepted.
- **Translation validation.** Locked glossary entries warn when a present source term lacks the
  destination text. Soft entries never warn. Locked address rules inspect explicit `self` and
  `address` metadata and warn on a mismatch; pro-drop with empty metadata is allowed. Validation
  returns warnings and never edits or rewrites translation text.
- **Profile changes.** A change to style or glossary affects translated, non-kept regions; an
  address change affects only regions whose resolved rule signature changes. Manual translations
  are counted as preserved and are never marked stale. Untranslated and kept regions are never
  marked. Only affected non-manual regions receive `profileStale=true`.
- **Manual chapter context.** AI proposals may replace summary/cast draft fields, but nonempty
  user-confirmed `manualNotes` are copied from the pre-proposal profile.
- **Prompt construction.** Locked and preferred glossary entries are emitted into separate
  instruction blocks; confirmed manual chapter notes are explicitly marked as overriding draft
  context.
- **Masked full-page context.** The optional whole-page image whites out every detected region
  with an 8 px source-space expansion and all four outer page-margin bands at an 8% canvas
  threshold. The remaining central artwork stays visible for speaker/listener context, while
  page numbers and crop text cannot leak into another result.

## Exhaustive bounds and independent oracle

The checker directly executes the production profile functions and compares them with
independent oracles:

| Property | Finite bound | States |
| --- | --- | ---: |
| Normalization/idempotence | 4 presets × 3 rule sets × 3 character sets + null/array | 38 |
| Address precedence | every subset of 6 representative rules × 2 speakers × 2 listeners × 8 chapters | 2,048 |
| Conflict detection | 16 × 16 chapter interval pairs + wider/narrower witness | 257 |
| Locked/soft validation | 2 × 2 glossary/address modes × 2 source × 2 destination × 3 self × 3 address | 144 |
| Change impact | 2^7 combinations of manual/text/keep/style/glossary/rule/speaker-match bits | 128 |
| Manual note preservation | 2 confirmed × 2 proposed × 2 summary values | 8 |
| Prompt partition | 3 × 3 glossary modes × 2 manual-note states | 18 |
| Whole-page context parts | 3 crop counts × page-context present/absent × metadata present/absent | 12 |
| Context mask coverage | 3 page sizes × 3 scales × 16 region subsets | 144 |

**Result:** PASS for 2,797 bound states. The change-impact domain includes 13 non-vacuous
affected-region witnesses; manual edits remain byte-identical when excluded. Five negative
controls reject tier-blind selection, manual-edit invalidation, warning-driven rewriting and
unmasked page-margin or detected-region bleed.

## Export review gate

The companion checker `verification/formal/check-export-review.mjs` extracts
`pendingProfileReviewRegions` and `confirmProfileReviewForExport` from `src/main.js` and executes
them against an independent oracle. It exhausts 480 page/region selection states and 960
confirmation outcomes for proceed/cancel decisions, including pending and keep-original pages,
kept regions, blank text, already accepted regions, warning/stale flags and malformed keep values.
A multi-region witness verifies that one confirmation covers every and only pending region while
leaving pending-page, kept-page and excluded-region data unchanged. Two static call-order checks
verify that standalone PNG and ZIP handlers request review before encoding or downloading.
Five behavior mutants (skipping keep-original pages, re-requesting accepted reviews, ignoring
cancel, omitting persistence and accepting only the first region) and one missing-handler-gate
mutant are rejected.

## Tool, assumptions and limits

- Tool: plain Node.js executable checker (`node --version` recorded in the delivery result).
- The model is finite and deterministic. It proves selection, conflict, warning, staleness,
  preservation, prompt-partition and raster-mask coverage properties over the enumerated
  domains. Native Canvas rasterization and JPEG compression remain outside the model; the
  production masking calls the same pure rectangle policy before encoding.
- Gemini's semantic compliance, actual API output, browser DOM rendering, IndexedDB durability
  and asynchronous UI event ordering are environmental and are not proved by this checker.
  They are covered by unit tests, persistence round-trips and the formal/integration suites.
- The export-review model assumes the browser `confirm` result is a single boolean decision and
  that `schedulePersist` schedules persistence without synchronously throwing. Native dialog
  rendering, IndexedDB commit timing and the actual PNG/ZIP encoder remain outside the model;
  the export-failure verifier exercises the handlers with injected callbacks.
