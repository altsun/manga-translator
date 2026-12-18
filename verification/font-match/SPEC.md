# Formal verification: automatic source-font matching

## Scope

This model verifies the new on-device heuristic that chooses a Vietnamese-capable
built-in font and weight for a text region by comparing the original ink mask
with rendered source-text prototypes. It covers:

- `src/font-match.js` (mask extraction, normalization, distance, selection,
  acceptance and region-style application);
- `src/font-match-browser.js` (canvas extraction, prototype rendering,
  eligibility and stale-result handling);
- the post-OCR, Gemini, manual per-region and manual per-page wiring in
  `src/main.js`;
- persisted settings normalization in `src/project.js` and
  `src/workspace-model.js`;
- the real Google Fonts browser regression in `verification/font-match/browser.mjs`.

## Reproduce

```powershell
node --version
node verification/font-match/check.mjs
node verification/font-match/browser.mjs
npm run verify:formal
npm test
```

The first command is an offline finite-state/formal invariant checker. The
second launches real Chromium with the application's Google Fonts stylesheet
and compares synthetic Vietnamese lettering rendered in ten known
family/weight targets against all 26 candidate faces.

## Explicit specification and implementation mapping

| Invariant | Production artifact | Checked property |
| --- | --- | --- |
| `candidateRegistry` | `FONT_FAMILIES` with `vietnamese: true`; `FONT_MATCH_CANDIDATES` | Automatic matching considers exactly 13 Vietnamese-capable built-in families × weights 400/700 = 26 faces. `Comic Neue` (no Vietnamese) and `system-ui` can never enter the candidate pool. |
| `metric` | `compareMasks` in `src/font-match.js` | Over all 511 nonempty 3×3 binary masks, an identical mask has score 0. Over the first 4,096 ordered mask pairs, every normalized component stays in [0,1], score is symmetric, and 3,606 witnesses have nontrivial distance. |
| `selection` | `chooseBestFontMatch` | For all 8³ = 512 candidate triples and six thresholds (3,072 cases), the selected face has the global minimum score, ties are deterministic by family then weight, and `accepted` is true iff best score ≤ `maxScore`. |
| `failClosedApplication` | `fontMatchEligibility`, `autoFontEnabled`, `applyFontMatchToRegion` | All 576 combinations of auto setting × keep × source class (empty/non-Latin/Latin) × readable image × accepted candidate × current publication × stale stamp × same/different style are explored. Only eligible, enabled, current, accepted matches mutate font fields. Rejected/blocked regions without a separate style inference are byte-identical. For font-only matches, application changes only family, weight, custom/size and `fontMatchSource`; source text, translation, color and alignment stay unchanged. Combined color/outline/italic inference and manual locks are verified separately by `verification/source-style/check.mjs`. |
| `wiring` | `src/main.js`, `index.html`, `src/project.js`, `src/workspace-model.js` | OCR and Gemini stage font/style matches on copies before the final `canPublish` check, then publish source text and styles together so stale automatic inputs cannot be mutated after acceptance. Manual buttons target one region or the active page, the checkbox exists in both global/menu UI, and new/legacy/imported settings default to enabled while explicit `false` persists. Source-style matching remains independently gated by the same enablement and stale checks. |
| `browserEngine` | `verification/font-match/browser.mjs` + real Google Fonts + app shell | Chrome loads all 26 candidate faces and recovers the exact family/weight in 10/10 known-font Vietnamese scenarios; blank and rotated source crops are rejected; a real Canvas-rendered white italic text with a black outline recovers `#ffffff`, `#000000`, outline and italic through the production source-mask path; the actual app renders both automatic-font toggles, synchronizes them through the production handler and shows the per-page matching button. |

## Method, tool and result

- Tool: plain Node.js executable formal checker
  `verification/font-match/check.mjs` on Node.js `v26.13.0`, plus real
  Chromium `Chrome/159.0.8154.59` for the engine-level regression.
- Method: exhaustive finite-state exploration of every policy combination that
  reaches style application; bounded exhaustive invariant checking of the
  normalized mask metric and deterministic argmin selection; explicit
  mutation/fail-closed witnesses; independent synthetic-font browser oracle.
- Result: **PASS**.
  - Registry: 13 families, 26 faces.
  - Metric: 511 identity checks and 4,096 pair checks, 3,606 nontrivial.
  - Selection: 3,072 exhaustive candidate/threshold cases.
  - Application: 576 states, 8 applied, 568 blocked, 20 gate mutation witnesses.
  - Browser: Chrome `159.0.8154.59`, 10/10 exact font recoveries, source-style
    white/black/italic recovery, 2/2 negative controls rejected, real app
    controls rendered and synchronized.
- Main verification script: `verify:formal` in `package.json` includes
  `node verification/font-match/check.mjs`; `verify:font-match` runs the
  real-browser check.

## Assumptions and limits

- Matching is a deterministic pixel-shape heuristic, not an ML model or a proof
  of artistic equivalence. It compares normalized ink masks and can fail to
  recognize decorative typefaces, perspective/skew, art overlapping glyphs,
  OCR mistakes, low-resolution pages or non-Latin source lettering.
- Rotated regions, blank/low-contrast crops, frames/border rules, transparent
  crops and source without Latin script fail closed and keep the existing font.
- The browser regression proves exact recovery when source and prototype use
  the same loaded font. Real manga scans and subjective visual similarity are
  evaluated separately by manual/browser inspection.
- Candidate fonts are fetched from Google Fonts; while the stylesheet is
  unavailable, Chrome falls back to generic fonts and matching quality is
  correspondingly reduced.
- NFD-only combining marks may be supplied by the next Vietnamese font in the
  stack as documented in `verification/fonts/SPEC.md`.
