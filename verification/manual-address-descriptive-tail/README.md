# Descriptive tails in manual address requests

Risk L3: warnings are persisted through IndexedDB and synthetic project export
and reimport. The only app behavior changed is the bounded manual-address
recognizer. Base `0b4cd878359e78229b8565d4c7758973979d6724`, version
0.14.107. The 80- and 120-row frozen evaluation sources, hashes, labels, and
application version are unchanged.

## Property and independent known answers

A leading actor-plus-action is not sufficient to confirm a request when the
remaining words plausibly predicate another event or state. A supported
English request paired with an overt, plausible Vietnamese term followed by
a descriptive continuation must report an unverified listener, not a
confirmed violation. A plain corroborated request still validates its
actual listener, and a subjectless edit cannot create one. Quote masking,
terminal particles and simple fixed adverbs matter; the detector is not
a full parser. Unverified output is not counted as a detected violation.

The 19 synthetic sentence labels in `labels.json` were fixed before
implementation, with LF SHA-256
`867cee780709987389dd4b47231935a446eff64070df661d25849cdb66b299e7`.
They specify speech-role outcomes independently of the recognizer.
The previously confirmed cases with “đã về”, “vừa gọi” and “không còn”
are explicit counterexamples. The holdout also covers an ongoing,
not-yet and future predicate, ordinary requests, genuine omissions,
named third parties, the earlier identification case, two quoted
descriptive continuations, and `vừa phải` / terminal `đã nhé` controls.

## Reproduction and offline evidence

- `node verification/manual-address-descriptive-tail/check.mjs` verifies
  190 combinations of construction, role term and Unicode form, then 760
  invocations of the actual manual input callback across both stale
  metadata seeds and locked chapter 4 / rule-gap chapter 5. The positive
  request and no-warning omission are reachable, and the gap is clear.
- Running that verifier with `--before` against the clean baseline code
  reproduces the false confirmed readings. For a runnable comparison,
  copy only this new verifier directory (including its labels) to a
  disposable checkout of the base, leaving the base's app code unchanged.
- Exact-source offline replay on Linux Node 24.24.0 used both LF and CRLF
  JavaScript bytes. Baseline: 240 confirmed traces, 20 unverified and 500
  clear; candidate: 144 confirmed, 140 unverified and 476 clear. The
  96 extra baseline confirmed traces on the new cases drop to zero;
  all 144 expected confirmed traces remain. The blocked speech-role
  states are not credited as violations. Seven semantic source mutants
  were rejected using each mutation-input newline style.
- The existing Frozen-120 results remain 60/60 confirmed address notices,
  0 address FP/FN and 119/120 exact sets including unverified output.
  Frozen-80 stays 32/32 confirmed address notices and zero address FP;
  the historical glossary differences remain. The earlier 324 role /
  1,944 callback imperative model also passed under both newline styles.
- The synthetic real browser harness has an opt-in `--descriptive` mode
  covering all three original conflicts, a verified request and a genuine
  omission through live UI, IndexedDB, reload and application .mtproj
  export/import. Run
  `CHROMIUM=/path/to/chromium python verification/manual-pronoun-browser/check.py --descriptive`.
  To verify known-bad browser behavior, use `--descriptive-before
  --source-root /path/to/clean/0b4cd87-checkout` with the candidate script.
  Harness syntax passed; browser execution on this candidate is not yet
  proven by these offline receipts. The Node checker is included in
  `npm run verify:dialogue-exceptions` and hence `npm run verify:formal`.

These receipts establish only the tabulated role distinctions and compatible
previous synthetic cases. A possible second predicate can occur inside a
noun phrase or dependent clause; the conservative outcome is an advisory,
not a definitive linguistic judgment. Unmodeled syntax may still need
editor review. No real manga, external API, production or version change.

## Native Windows acceptance, 23 Dec 2026

On MSI Node 24.22.1, Python 3.12.0 and local Chrome, the updated browser
harness `--descriptive-before --source-root <clean 0b4cd878 checkout>`
exited 0 and reproduced the three false confirmed-listener warnings. The
patched `--descriptive` mode exited 0 on the six-file candidate tree
`84ce7255f716b4ae0d2a114d81055589605f95c0`, with actual input callback,
IndexedDB, reload, synthetic .mtproj application export/import and correction.
`node verification/manual-address-descriptive-tail/check.mjs` exited 0:
190 role cases, 760 actual callback traces, 144 confirmed mismatches,
140 unverified, 476 clear, 7/7 mutants rejected under each LF and CRLF.
The prelabelled fixture remained byte-identical. No private manga, APIs,
real-cache access or account browser data were used; this does not establish
language-wide accuracy or hosted CI status.
