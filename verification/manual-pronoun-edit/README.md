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
known-answer controls. It now also rejects every warning-set mismatch in the
frozen 120 cases; see the R02 follow-up below. This is not a claim of perfect
production accuracy. For the pre-fix reproduction, make an isolated copy of the unpatched source tree
(`git archive d86dc1d774f100fb1e88b1378051e120bdfefe95`, tree
`cae4e9ad77bc04802c9b51f39e43a74567159760`), copy just this verification
directory into it, then run `node verification/manual-pronoun-edit/check.mjs
--baseline` there. The original holdout is unchanged and its pre-fix 32/32
misses are a separate finding, not a subset of these 120 examples.

## Historical initial-patch benchmark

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

## R02 direct debt recipient follow-up

Risk L3: exact warning categories persist through the editor and project
archives; the recognizer, not persistence or archive code, changes here.
Base `96bb8170966ce3062b6455a82a6588fea373320b` (0.14.109). No
version file, release logic, frozen labels or digests is changed.

R02 pair class, chapter 10 locks `ta/ngươi`. “I owe you a reply.” →
“Tao nợ ngươi một lời đáp.” previously reported `S + UL` in the
actual manual-input callback with either stale metadata seed. `tao`
does break the self-term rule; `ngươi` is the overt valid recipient.
The post-edit callback now emits only `S`.

The new evidence accepts only the complete, aligned English debt clause
“I owe you [a reply/an answer]” and an anchored Vietnamese overt self term
directly followed by `nợ` and a strongly marked recipient (`ngươi` or
`mày`), followed by one complete supported reply/answer complement or none.
It does not expand `nợ` globally into a role-triggering verb. Possessive,
non-first-person, unaligned, quoted, compound-noun, unconsumed, conflicting
and no-overt-subject cases retain prior uncertainty or omission. This is a
bounded positive-evidence rule, not general address semantics.

The 17 independently tabulated known answers in
`verification/manual-address-debt/labels.json` were fixed before the
implementation. The normalized-LF SHA-256 was
`ae979f492c3d8573722b520f47f7090b644a8de8b0f48a19ae38c906baebd94e`.
Run `node verification/manual-address-debt/check.mjs` (also wired into
`npm run verify:dialogue-exceptions`). Use `--before` with the verifier
and labels on a clean disposable checkout of the baseline to reproduce the
extra uncertainty. The independent table expands two role terms and two
Unicode forms (68 role cases) across a locked chapter and rule gap and both
stale metadata seeds (272 actual manual-input callback traces). Source
mutants for absent evidence, possessive confusion, clause borrowing,
debt-as-noun confusion and unconsumed target clauses are each rejected.
The mutant is imported in its selected LF or CRLF byte encoding and the
check rejects any encoding mix before import.

Exact-source Linux Node 24.24.0 replay passed for LF and CRLF: baseline new
test matrix 0 confirmed listener mismatches, 112 listener uncertainties;
candidate 20 confirmed listener mismatches and 72 listener uncertainties.
Eight genuine self mismatches are unchanged. All five source mutants are
rejected under each newline style. The production callback is extracted from
the exact source but UI and persistence are stubbed. Prior imperative/tail
verification remains unchanged in both line-ending replays.

The frozen-120 strict evaluation now passes **120/120** exact warning sets
including uncertainty (previously 119/120 after PR #61). Confirmed address
remains **60/60**, with 0 FP/FN; glossary remains **7/7**. Unverified regions
are **9/120** (matching all nine independently labeled regions); this is not
violation detection credit. The frozen-80 address results stay at **32/32**,
with the previously documented glossary differences unchanged.

The isolated actual-browser control is
`CHROMIUM=/path/to/chromium python verification/manual-pronoun-browser/check.py --debt-role`.
Run with `--debt-role-before --source-root /path/to/clean/96bb817`
instead for the known-bad baseline. It covers R02, correct and incorrect
recipients, and a possessive-source abstention through the real edit, live
warnings, IndexedDB, reload and synthetic .mtproj export/import. Native
browser execution on the candidate was not available in this offline replay
and still needs a receipt. No private manga, paid API, production or release
activity.
