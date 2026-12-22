# Vietnamese warning evaluation after PR 42

Run at the repository root with Node 24. No npm install, browser, model,
credentials, user files or network are needed for the new checks.

```sh
npm run verify:dialogue-exceptions
node verification/dialogue-exceptions/holdout/check.mjs --strict
node verification/dialogue-exceptions/holdout/evaluate.mjs > dialogue-results.json
```

The first command checks integrity, controls, finite models and regression
bounds. It can succeed with documented findings. Strict mode exits 1 while
any editorial mismatch remains. The JSON command records every prediction,
including partially correct regions. No quality threshold or extrapolation
to live translations is justified. The baseline runs in standard CI; editorial
strict mode and the JSON report are opt-in.

## Inputs and oracle

[Design](design.md) defines the rubric. [Corpus](corpus.psv) has 16 rows per
slice, in order V (roles), C (context), D (omission), A (arc), G (glossary).
The pipe-separated columns are ID, directed pair alias, chapter, English
source, Vietnamese translation, explicit self, direct listener, source entity
IDs, aligned target IDs, expected warning IDs and annotation note. A dash means
none. [Policy](policy.json) maps aliases to character IDs, @teacher to a group,
and each rule to ID, speaker, target, self, address, first and last chapter,
and enforcement. Glossary tuples are source, target, enforcement.

The corpus was composed separately from the 10 development cases after
reading the documented contract and profile schema. Direct expected warning
sets and semantic annotations were fixed before invoking the validator.
[Oracle](oracle.mjs) checks each set using manually attributed speech roles,
an independent chapter table and referent alignment. It never tokenizes the
translation to decide who is speaking, calls a production resolver, or uses
predictions as gold. The adapter supplies only source, text, pair, chapter,
profile, glossary and applied terms to the application. It checks code and
rule identity together, rejecting unknown or duplicate keys. R and B are
distinct even though both return locked-glossary. All regions are fresh
without acceptance or exceptions. The manual track invokes the actual
text-input callback from src/main.js with UI and persistence effects stubbed.
It does not simulate typing, storage, OCR, extraction, or the full browser.

The same author supplied both annotations and labels. Shared policy assumptions
and annotation mistakes can affect both. The aligned track supplies correct
role metadata by construction. It cannot establish contextual language
understanding. Manual replay tests the consequence of the current edit path.
The implementation-aware [probes](probes.psv) are separate. Frozen hashes
use LF normalization. Preserve this version for regression, and create a
fresh blind set for future tuning evaluations.

## Results at 4f6f1bbb4b8f197894fe012c3d084a42e701b11c

| Region decision | TP | TN | FP | FN | Exact warning set |
| --- | ---: | ---: | ---: | ---: | ---: |
| Aligned, any | 37 | 40 | 2 | 1 | 77/80 |
| Manual, any | 6 | 40 | 2 | 32 | 45/80 |
| Aligned, S or L | 32 | 48 | 0 | 0 | 80/80 |
| Manual, S or L | 0 | 48 | 0 | 32 | 48/80 |
| R or B, either track | 6 | 71 | 2 | 1 | 77/80 |
| Supplemental probes only | 2 | 1 | 0 | 1 | 2/4 |

For any warning, FPR = FP/(FP+TN), FNR = FN/(FN+TP). The aligned
track yields 2/42 and 1/38, manual 2/42 and 32/38. Undefined denominators
stay undefined. By identity, aligned has 47 TP, 2 FP and 1 FN. Manual has
7 TP, 2 FP and 41 FN. Twenty self and twenty listener omissions span 32
regions. G15 still triggers a glossary warning, hiding both missing address
warnings in the binary decision.

- G05 and G06 match Reed inside Reedwood and agreed. G11 accepts a common
  noun in bãi sậy despite the character being renamed Lau. Word boundaries
  alone would still leave G11 unresolved.
- The input handler clears applied terms before validation. Empty terms are
  also valid for pro-drop. Consider tracking unverified roles after edits
  separately from confirmed omissions. Do not silently reuse stale metadata.
- P02 and P04 miss tao under locked ta. P04 still flags mày. Test exact
  normalized alternatives for explicit metadata separately from glossary
  matching. These findings use the frozen editorial convention.

## Verification evidence

L2 test-only change with L3 methods for measurement integrity. Release version metadata is unchanged. No application decision logic, persistent schema,
dependency, workflow or deployment changes.

1. Oracle agreement and integrity are preconditions. Seven known-correct
   predictions must pass. Seven independent perturbations must fail with
   the named extra or missing identities, including a shifted arc, partial
   violation and collapsed glossary. A flipped A06 label must fail oracle
   agreement. The check distinguishes a targeted rejection from a crash.
2. For every pair of subsets E and A of {S,L,R,B}, the scorer must report
   exactly A minus E and E minus A. The exhaustive bit-mask model checks all
   256 pairs and seven projections against the set-based implementation.
   All four cells are reachable, including 110 pairs with both FP and FN
   identities. For any sequence, each projection places one record in one
   cell. By induction from four zeros, the sum after n records is n.
3. The concrete interface model exhausts two directed pairs, chapters 1–12,
   six self forms, four listener forms and four source/target presence states
   for Reed. These are abstract term combinations, not linguistic samples.
   Reachable branches include no rule, formal, close, rift, absent terms,
   both endpoints, a gap and unmatched directions. Of 2,304 states per
   track, the exact editorial relation fails in 48 aligned states (tao at
   chapters 10–12) and 720 manual states. Example witnesses are emitted.
   The narrower invariant allows only omitted S for aligned rift/tao and
   omitted S/L for manual edits. No surplus or glossary mismatch is allowed
   in this model. The corpus has separate per-ID regression bounds.
   These finite checks do not prove behavior outside the enumerated domain.

On Node 24.24.0 the default check exited 0, strict exited 1 as documented,
and JSON export exited 0. All 8 mutations were rejected as intended.
The following targeted commands exited 0 on the same source with this patch.

```sh
node --test test/translation-profile.test.js
node verification/dialogue-exceptions/check.mjs
node verification/formal/check-translation-profile.mjs
node verification/formal/check-export-review.mjs
```

The unit suite passed 9/9. Development fixtures retained 0 false alarms and
0 misses in 10 cases. Existing profile and export models checked 2,797
states and 480 selections / 960 outcomes respectively, rejecting 5 and 6
mutants. No full CI, full build or browser run was performed in the targeted
snapshot. No live data, external service, storage, migration or performance
path was changed. Recheck the final revision if integrated.


### Manual edit transition controls

The holdout's 32/32 missing address warnings after manual input are against
independent post-edit labels, not 32 previously present warnings disappearing.
Five additional known-answer controls execute the actual editor callback with
UI and persistence stubs. They cover a new violation, a real correction, a
punctuation-only edit that clears an existing warning, valid subject omission,
and quoted pronouns that are not the speaker's applied forms. The callback
retains speaker/listener IDs and invalidates both previously applied terms.
A future fix should distinguish unverified terms from intentional omission,
not blindly trust stale term metadata or guess from every pronoun in the text.
These controls characterize current behavior; no browser, persistence or
production-accuracy claim is made here.
