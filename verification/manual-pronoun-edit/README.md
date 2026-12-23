# Manual-edit Vietnamese address regression (offline, L3)

This independent synthetic evaluation supplements, and does not replace or
update, the 80 labeled holdout examples and their hashes under
`verification/dialogue-exceptions/holdout/`. No real manga, external
translation service or production data was used.

## Frozen editorial evidence

The 120 sentences were written and labeled before the evaluator ran against
the candidate. They are equally divided among ten slices: formal, close,
rift, family in each direction, group-scoped rules, unmatched/inactive/soft
rules, pro-drop, quoted/ambiguous text, and address/glossary intersections.
The standalone label-only commit is
`0044b11ea544dca94a4a920644637ced85986a0e`; the SHA-256 values are in
`freeze.json`, checked before parsing (normalized LF for Windows checkouts).
The corpus includes separately hand-attributed roles, fixed expected warning
identities and a rationale for each row. `-` means editorial omission;
`?` means attribution is not reliable. The corpus and labels do not change
to fit candidate output.

The editorial oracle uses those role labels and an explicit chapter-membership
table to compute warnings, not the production clause analysis, term matcher,
or rule/glossary engine. A separate bit-mask oracle checks the set-based scorer.
Violation precision and recall use concrete address/glossary warning identities
only; a "not verified" notice never gets violation credit. Exact set accuracy
is the proportion of rows whose predicted set matches the entire expected set
for the stated projection. The report also includes binary region-level counts
and separate role- and region-level rates for uncertainty. A zero precision or
recall denominator is reported as `null`, not assumed perfect.

## Reproduce

Use the repository's Node 24 runtime; no packages are needed for these scripts:

```sh
node verification/manual-pronoun-edit/check.mjs
node verification/manual-pronoun-edit/check-source-mutations.mjs
node verification/manual-pronoun-edit/evaluate.mjs > manual-pronoun-scores.json
node verification/manual-pronoun-edit/check.mjs --strict
```

`--strict` must report nonconformance while any editorial mismatch remains.
The default check verifies the bounded properties, historical improvement and
known-answer controls. It rejects any mismatch outside the five named
counterexamples, without treating the corpus as fully passing. For the
pre-fix reproduction, make an isolated copy of the unpatched source tree
(`git archive d86dc1d774f100fb1e88b1378051e120bdfefe95`, tree
`cae4e9ad77bc04802c9b51f39e43a74567159760`), copy just this verification
directory into it, then run `node verification/manual-pronoun-edit/check.mjs
--baseline` there. The original holdout is unchanged and its pre-fix 32/32
misses are a separate finding, not a subset of these 120 examples.

On Linux x86_64 / Node 24.24.0:
- Pre-fix: the actual edit callback missed **47/47** of the new address-positive
  regions (**60** missing warning identities).
- Candidate acceptance properties: **3,072** scorer/projection states, **480**
  concrete edit traces with opposing stale metadata, **84** counterexamples
  that would get false credit if abstention were counted as a violation, and
  **8** concrete known-answer controls. The 480 traces enumerate chapter
  boundaries and gaps, both explicit/omitted roles and both stale seeds on one
  unambiguous construction. This is bounded exhaustive verification, not a
  proof over arbitrary natural language.
- **5/5** callback-boundary and **4/4** source mutants rejected. Each source
  mutant must change a specific result; parsing errors, a crash or an anchor
  that does not uniquely match do not count as a kill.
- The extracted `#fldText` callback verifies the actual input registration,
  warning identities and scopes and the request to persist. It substitutes
  stubs for UI and storage, so it does not prove persistence and does not
  replace browser reload/export/import verification.

| Projection | TP | FP | FN | Precision | Recall | Exact sets |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Concrete address, pre-fix | 0 | 0 | 60 | n/a | 0% | 73/120 |
| Concrete address, patched | 56 | 0 | 4 | 100% | 93.33% | 116/120 |
| All concrete violations, patched | 63 | 0 | 4 | 100% | 94.03% | 116/120 |
| Glossary, patched | 7 | 0 | 0 | 100% | 100% | 120/120 |
| Unverified notices only, patched | 18 | 1 | 0 | 94.74% | 100% | 119/120 |

The full warning set (including unverified notices) matches **115/120**,
versus **64/120** pre-fix. Post-edit uncertainty was shown in **10/120** regions
(8.33%), vs **9/120** (7.50%) labeled regions: self 9/120, listener 10/120,
both 9/120. Four listener misses (`F08`, `C10`, `R08`, `P08`) involved
relational terms in imperatives without an explicit English “you”; one extra
listener-uncertainty notice (`R02`) is not a violation.

These are synthetic, singly annotated examples, not a production estimate.
The bounded classifier does not establish intention when no plausible role
is recognized; it can still miss unsupported forms. This suite does not
establish real-world recall or accuracy across dialects, genres or source
languages. No native Windows run was performed for this report.
