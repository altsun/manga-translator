# Formal verification: project-wide typography precedence

Run from the repository root:

```powershell
node verification/formal/check-project-style.mjs
node --test test/typography-policy.test.js test/source-style.test.js test/font-match.test.js test/project-import.test.js
npm run verify:formal
```

## Specification

The executable policy is `src/typography-policy.js`, reused by font/style
application (`src/font-match.js`, `src/source-style.js`), effective sizing
(`src/regions.js`), persistence (`src/project.js`) and the editor
(`src/main.js`). For each typography property `k` independently:

1. a manually owned property is the resolved value;
2. otherwise a property detected from the source image is the resolved value;
3. otherwise the project default is used when it defines the property;
4. otherwise the app default is used.

The precedence is per property, not per region. A manually selected family does
not prevent an automatically detected weight, color or outline. A detected
family continues to override the project default while each undetected
property keeps following project edits. Detection that observes the same value
already present still records detected ownership, so a later project default
change cannot erase a source-matched value.

`manualStyleKeys` and `detectedStyleKeys` are disjoint normalized subsets of
the 16 tracked typography properties. An explicit forced source re-match
updates the value of a manually owned property without changing manual
ownership, matching the existing user-triggered re-match contract. Migration
from pre-v2 regions is lossless: custom legacy values are retained, known
detected provenance is recovered from the legacy source stamps, and legacy
non-custom regions remain byte-identical on load and keep following the
project default as before. Migration does not turn a legacy non-custom region
into a layout override; this preserves the existing table-typography
eligibility contract.

## Bounds and independent oracle

The checker executes production functions and compares them with independent
oracles that do not call the production resolver for expected values.

| Property | Finite model | States |
| --- | --- | ---: |
| Four-layer precedence | 8 owner-presence combinations for each of 4 properties | 4,096 |
| Reconciliation after default changes | 16 keys × 3 owners × project present/absent × app changed/unchanged | 192 |
| Source-style provenance transitions | 32 manual lock subsets × 32 value masks × force × claim-unchanged | 4,096 |
| Font family/weight precedence | 4 manual subsets × accepted × force × same/different initial style | 32 |
| Legacy migration | 8 manual subsets × 8 detected subsets × custom × 8 explicit-value masks over representative properties | 1,024 |

Non-vacuity is required: all four precedence layers win in some state, 3,546
source-style states change a value, 64 expected-equal states still acquire
detected provenance, 16 font-match states apply, and 512 migration states are
custom. A static wiring audit checks the project-default controls, reset,
per-field manual ownership, persistence migration and versioned effective
sizing plus one rejected wiring mutation.

## Tool and result

- Tool: plain Node.js executable finite-state checker, Node.js `v26.13.0`.
- Result: **PASS** for 9,440 states and 6 rejected negative-control mutants.
- The mutants reverse project/manual, detected/manual or app/project priority,
  overwrite manual or detected values during reconciliation, or remove manual
  family ownership from the editor wiring. Every mutant is rejected.
- `npm run verify:formal` includes this checker before export verification.

## Assumptions and limits

- The finite model covers the declared 16-property typography policy and the
  listed direct transitions in the production helpers. It does not model
  browser event ordering, DOM rendering, IndexedDB commits, Canvas font
  rasterization, OCR quality or whether a heuristic source match is
  aesthetically correct. Those remain covered by unit tests and browser
  smoke/regression checks.
- Size precedence is verified through `effectiveTextSize` only for version-2
  regions; legacy sizing behavior stays on its existing path until migration.
- The migration oracle is exhaustive over representative explicit-value
  combinations, not over every possible historical archive payload. Unknown
  property names are discarded, and missing properties fall back to the app
  default.
