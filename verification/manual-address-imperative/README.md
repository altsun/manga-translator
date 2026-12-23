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
