# Manual-edit requests with an implicit source listener

Risk: Agent Ops L3, because the distinction between an actionable warning and
unverified evidence must survive IndexedDB and project export/import. The
app version, both frozen corpora, and their expected labels and hashes are
unchanged. The recognizer was verified from fork-main
625728275351f0b7e4b2fcc804934d4ff06c9b84 (0.14.107) using Agent Ops rules
catalog/rules/core/{git,verification}.md at db1bcba1cf0794a03d5490b7b473c0b172ee2550.

## Scope and oracle

F08, C10, R08 and P08 are requests whose English source omits an overt “you”.
The Vietnamese manual edits do contain an overt “cậu” or “anh”. Detect only
an overt clause-head role supported by an aligned, standalone English
“please” request and a corroborating action and polarity in the edited text.
When evidence disagrees, report an unverified role, not a proven violation.
Do not invent a role for a subject omitted in the edited text. Preserve
named noun phrases, quotation boundaries and existing arc/glossary behavior.

The new independent, tabulated expectations label 20 sentence constructions
by their intended speech role, separate from the implementation's token
recognizer. Exhaust 20 × 5 terms × 2 Unicode forms = 200 role cases, then
each across 3 chapter scopes and 2 stale-metadata states: 1,200 calls through
the source of the actual manual-edit callback. Reachability witnesses include
256 confirmed mismatches, 200 unverified outputs and 744 clear outputs.
Two extra perspective controls cover ambiguous “mình” and a genuine first
person. Six targeted source mutants must compile and produce a semantic
counterexample rather than a crash. The four old omissions are now mandatory
known-answer checks in the existing frozen-120 evaluator.

## Offline checks and results

    node verification/manual-address-imperative/check.mjs
    npm run verify:dialogue-exceptions
    npm run verify:formal
    CHROMIUM=/path/to/chromium python verification/manual-pronoun-browser/check.py
    CHROMIUM=/path/to/chromium python verification/manual-pronoun-browser/check.py \
      --imperative-before --source-root /path/to/clean/6257282-checkout

The new bounded verifier and existing frozen evaluators passed an in-memory
offline replay on Linux Node 24.24.0 using the exact application recognizer,
validator, and manual callback source. On the frozen 120 cases: address
identity precision stayed 100%; recall went from 56/60 (93.33%) to 60/60
(100%), with 0 false positives and 0 false negatives. Exact address and
confirmed warning sets were 120/120. Exact sets including uncertainty
were 119/120; the pre-existing R02 unverified-listener false positive
remains (10/120 unverified vs 9/120 labeled). The frozen 80 address
results are unchanged (32/32, zero address FP), including prior independent
glossary deviations and strict editorial failure. These are synthetic
results and not a language-wide accuracy estimate.

The real browser witness uses three new synthetic regions and exercises
warning display, IndexedDB, reload, app export/import and a post-import
correction. Run it on the patched checkout to establish browser evidence.
This bounded grammar is not a general imperative parser; requests with
unmodeled actions, clause segmentation, indirect speech, absent source
or missing evidence are outside the confirmed domain. No private manga,
paid API, production, or model/cache access is used.

## Native Windows browser receipt (23 Dec 2026)

On the isolated MSI checkout, Node 24.22.1, Python 3.12.0 and local
Google Chrome, the pre-fix browser control against clean `625728275351f0b7e4b2fcc804934d4ff06c9b84`
exited 0 and reproduced the missed explicit listener and ambiguous request;
intentional omission remained clear. The patched browser check against the
six-file candidate tree `da8ce72316b95e6719949ae28173378e0b7ed717`
(base `62d5fb0a611130e7def955a70a1d61d0111b7b70`) exited 0, including actual
input callback, IndexedDB, reload UI, synthetic .mtproj export/import and
correction after import. The direct role verifier and full dialogue-exceptions
verifier also exited 0 (200 role cases, 1,200 callback traces, 6/6 mutants;
60/60 address notices and 119/120 total warning sets, historic R02 uncertainty
unchanged). The browser context blocked external requests and used only a
synthetic project; no real manga, account browser state, model, API or cache.
These receipts characterize the exact code blobs, not all real-world language.

## Independent review corrections at PR #60

Astra review at `f2320d9ec762e43063095e2bd2e3d0539f079cb5` found two
unsafe classifications. The target “Cô đứng bên cửa là mẹ tôi.” is not
a confirmed listener just because the English request starts with “Please
stand” and the edit starts “Cô đứng”. An identifying tail may predicate
something about another person. Conflicting or unsupported forms such as
“Cậu không đóng cửa.”, “Cậu chưa đóng cửa.” and “Cậu hát.” also retain
an overt plausible role, so emit unverified rather than silently omitting
it. The uncertainty does not count as a violation or confirm intentional
omission. “Đóng cửa giúp.” has no overt listener and still emits no warning.
The correct, corroborated request still warns when its explicit listener
violates the current locked term.

The expanded known-answer model covers 27 constructions × 6 terms × 2
Unicode forms (324 role cases). Each crosses 3 chapter scopes × 2 stale
metadata seeds (1,944 actual callback traces). There are 360 confirmed
mismatches, 528 traces with unverified evidence, and 1,056 clear traces.
The two perspective controls remain, and nine distinct source mutants
are rejected. Both frozen corpora/labels/digests remain unchanged.
Offline replay with Node 24.24.0 on Linux preserved all 60/60 frozen
address notices, zero violation FP/FN and 119/120 exact warning sets.
The frozen-120 unverified result remains 10/120 detected versus 9/120
labeled, with the existing R02 extra advisory; the frozen-80 address result
remains 32/32 with zero false positives. These are bounded results, not
Vietnamese-language accuracy estimates. The identifying-tail guard is
conservative and is not general third-person parsing. Browser/native
acceptance for this correction needs a new receipt; the earlier
receipt above is not evidence for the corrected candidate.

### Native follow-up receipt (23 Dec 2026)

On the isolated MSI Windows checkout (Node 24.22.1, Python 3.12.0,
local Chrome), `python verification/manual-pronoun-browser/check.py
--scope-before --source-root <clean pre-fix tree>` exited 0 against the
pre-correction tree `b7ba96d2fa6e058ce938b6349342e470561267c7` and reproduced
nominalized-head false certainty and overt listener omissions. The patched
browser check without the flag exited 0 against the four-file correction
tree `d65910799d08c29f6179684e4b599e1f31b4e10f`; actual input, IndexedDB,
reload UI, synthetic archive export/import and correction passed. The direct
role verifier exited 0, with 324 cases, 1,944 real callback traces, two
perspective controls and nine rejected source mutants. No private project,
external API or account browser state used. These are exact code-blob
receipts, not language-wide proof; hosted CI is an independent gate.

### Mutation-anchor checkout portability

At `e6e1c3e124971ba95d8d6a903f3ad6d0c592beb6` the verifier exited 1 with
`erase-negative-evidence must mutate one site` when run with CRLF source
bytes: the unnormalized multiline mutation anchor had zero matches.
The correction normalizes only the material used to build source mutants.
The original application module and callback still execute unchanged.

Offline on Linux Node 24.24.0, exact-source replay passed independently
with LF and CRLF app/verifier JavaScript bytes. Each run exercised 324 role
cases, 1,944 actual callback traces and two perspective controls. Each run
rejected all nine semantic mutants for both mutation-input encodings and
rejected missing and duplicate multiline anchors in both encodings. The
frozen 120 retained 60/60 address notices, zero confirmed-warning FP/FN
and 119/120 exact warning sets including uncertainty (10/120 items with
unverified information versus 9 labeled). The frozen 80 retained 32/32
address notices with zero address FP; its historical editorial discrepancies
remain. The portable check runs with
`node verification/manual-address-imperative/check.mjs` and under
`npm run verify:dialogue-exceptions`; the CRLF replay does not substitute
for a fresh native Windows receipt on the corrected HEAD.

Native MSI Node 24.22.1 replay: a separate disposable CRLF checkout of
`2e68af92a080297cf1f11c0dfb130964c554e239` measured 201 CRLF app lines,
98 CRLF old verifier lines and reproduced the original mutation error (exit 1).
With the corrected verifier blob `9b27bcdf93c5ab747508ac53b15d69c2127cda2e`,
the actual CRLF checkout had 201 CRLF app lines and 117 CRLF verifier lines;
the native command exited 0. A separate LF checkout (201 LF app, 117 LF
verifier lines, zero CRLF) also exited 0. Both reported 324 role cases,
1,944 real callback traces, two perspective controls, nine out of nine
mutants rejected for each mutation encoding and missing/duplicate rejection.
The change is verifier-only; the prior native browser receipt applies to
unchanged application and browser source blobs.
