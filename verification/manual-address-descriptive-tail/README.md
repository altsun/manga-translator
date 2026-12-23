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

## Attachment and degree/modal controls after Astra review

Independent GPT-6.2 Astra blocked exact PR #61 head
`5a88ed9493b58108c9a73854668416c8027fc5b7` on two distinctions.
“Please open the door for the person who is waiting.” → “Cậu mở cửa cho
người đang chờ nhé.” must still validate the overt listener: the waiting
predicate modifies a beneficiary, not the addressee. We exempt only a
terminal, structurally attached Vietnamese `cho người đang …` relative
whose action matches an aligned English `for the/a person who is …`
relative in the supported waiting/reading/sleeping vocabulary. Missing
corroboration, a different action or extra descriptive material remains
unverified. The limited exemption is not a dependency parser.

“Cô đứng bên cửa vừa phải nhập viện.” describes a possible second event
and must be unverified. The `vừa phải/đủ` exception requires a terminal
boundary, with at most simple politeness particles; a subsequent lexical
predicate (including `đi`) prevents the exemption. The genuine terminal
adverb and subjectless request controls are preserved.

Before changing the implementation, the independent known-answer scope
table was fixed in `scope-labels.json`, with normalized-LF SHA-256
`499ebe13cccb4ba0eaab16014709b6f1d865837d9381959eda5adfc978b156c2`.
Use `node verification/manual-address-descriptive-tail/check-scope.mjs`,
also run by `npm run verify:dialogue-exceptions`. The `--before`
control uses the scope-verifier files with the recognizer from the
exact blocked head. Exact-source Linux Node 24.24.0 VM replay passed
on both LF and CRLF: 17 separately labeled constructions × 5 terms ×
2 Unicode forms = 170 role cases, then both stale metadata states and an
active locked chapter/rule gap = 680 real callback traces. Baseline
96 confirmed/200 unverified/384 clear; candidate 112/180/388: 64
missing supported confirmations restored and 48 unsupported confirmed
warnings removed between the slice groups. Five semantic source mutants
were rejected on each newline style. The original 19 labels and digest
remain unchanged; its 760 traces and seven mutants, previous imperative
model, and frozen 80/120 metrics are preserved. Unverified results are
never counted as detected violations.

Native browser candidate: `CHROMIUM=/path/to/chromium python
verification/manual-pronoun-browser/check.py --attachment`. Baseline:
run that candidate harness with `--attachment-before --source-root
/path/to/clean/5a88ed9-checkout`. It exercises both reviewer sentences,
beneficiary without corroboration, the genuine terminal degree adverb,
and omission, including live warnings, IndexedDB, reload and synthetic
application export/import. Harness syntax passes; those browser
commands need fresh execution against the exact tested candidate.

### Native browser follow-up (23 Dec 2026)

On MSI Node 24.22.1 / Python 3.12.0 / local Chrome, `--attachment-before`
against the clean pre-review tree `cb71500652967c5fa615e155d9edd7f70acd69b0`
exited 0 and reproduced both reviewer defects (suppressed beneficiary and
false modal confirmation). `--attachment` against corrected code tree
`1ea6fa31b1893c6dafad91f298c938e2ce5fc998` exited 0, including actual edit,
IndexedDB, reload and synthetic .mtproj export/import. `check.mjs` exited 0
with 190 roles / 760 callbacks, 144 confirmed / 140 unverified / 476 clear,
7/7 semantic mutants per newline encoding. New `check-scope.mjs` exited 0
with 170 roles / 680 callbacks, 112 confirmed / 180 unverified / 388 clear,
5/5 semantic mutants per encoding. Existing labelled data stays unchanged.
These are synthetic bounded receipts, not general-language proof. No private
project, account browser data, API or production access.

## Complete target-complement boundary after the second #61 review

Independent Astra blocked `4e4c3e7c4438c8b5d60a74246dcb29092ee0923a` on
“Cô đứng bên cửa đã thôi việc.”. Further independent callback probes
found “mới về nhà”, “sắp về nhà”, and “không đi làm hôm nay” after the
same matched opening action. Adding more markers would still let any
unlisted descriptive continuation appear actionable. Unverified is safer
than a confirmed listener when the complete edit is not corroborated.

For the new implicit-listener inference, the recognizer requires an aligned
supported English request, an overt Vietnamese clause head, matching polarity
and first action, and a *fully consumed* Vietnamese tail. The finite positive
grammar supports no complement, or action-specific known objects (door,
window, gate, box), places/directions, an evasive direction, and simple
wait-time phrases. A supported complement may take one terminal “đi/giúp/đã/
rồi” or terminal degree “vừa phải/đủ”, with pure politeness particles stripped
first. The longer alternatives are only the previously corroborated terminal
beneficiary (`cho người đang …`) and a standing-at-place instruction followed by
`chờ/đợi`, one title-case name and overt politeness. Opaque quote text is allowed
only as the label of a recognized sign place, not as a terminal particle.
A lexical remainder outside these forms stays unverified; no broader inference
is made from a recognized prefix. For example, “cho người đang chờ ngoài kia
nhé” remains outside the bounded terminal relative. This deliberately trades
coverage for conservative confirmation, not a general syntax claim.

Two supplementary known-answer tables were fixed before their corresponding
implementation. `particle-labels.json` (12 cases) has normalized-LF SHA-256
`cc3ee4d4cb23c9a5a026859799f40aa43bc3603f1701cf05bbe1f771e28df136`.
`tail-boundary-labels.json` (13 cases) has normalized-LF SHA-256
`d7f5857ecb579492b4c0409eba099dbd415c87af158755f4726a22c1eee28dd5`.
The 19-case, 17-case, 80-case and 120-case label files and hashes remain
untouched; earlier mutation sites were retargeted to the positive grammar
while preserving their known-answer controls.

On Linux Node 24.24.0, exact-source VM replay passed with LF and CRLF for
the application recognizer and actual manual-edit callback, both metadata
seeds and an active locked chapter plus an adjacent unlocked chapter. The
particle table ran 120 role checks and 480 callback traces (baseline
160 confirmed / 0 unverified / 320 clear; candidate 80 / 100 / 300).
The complete-boundary table ran 130 role checks and 520 callback traces
(baseline 160 / 40 / 320; candidate 80 / 140 / 300). Each preserves all
80 intended confirmed warnings and removes 80 unsupported confirmations.
Four semantic source mutants in each new table failed under each mutation
newline format. Earlier 760/680/1,944 callback models also pass, and the
frozen address scores are unchanged at 32/32 and 60/60, with 119/120 exact
sets including uncertainty in the latter. The historical glossary
differences and R02 advisory are not represented as resolved.

Run independently `node verification/manual-address-descriptive-tail/check-particles.mjs`
and `node verification/manual-address-descriptive-tail/check-tail-boundary.mjs`,
or through `npm run verify:dialogue-exceptions`. For the known-bad comparison,
use the new test files and `--before` with the exact blocked recognizer.
Candidate browser mode:
`CHROMIUM=/path/to/chromium python verification/manual-pronoun-browser/check.py --tail-boundary`.
Baseline mode: `--tail-boundary-before --source-root /path/to/clean/4e4c3e7`
instead. The browser witness adds the exact three extra reports, a different
unexplained action, a valid request, and a subjectless edit; it includes
live UI, IndexedDB, reload and application archive round-trip. Harness
syntax passed; native execution must be performed on the new candidate.
No app version, provider, deployment, private input or frozen data change.

### Native Windows final boundary receipt (23 Dec 2026)

Node v24.22.1, Python 3.12.0, local Chrome, synthetic only. The clean
blocked tree `315ab6bfb2c319ccd47f4ef255aee807d6ba7e2e` reproduced four
unsupported confirmations, one true confirmation and one omission with
`--tail-boundary-before` (exit 0, 6.58 s). The candidate `--tail-boundary`
passed actual input, IndexedDB, reload UI and synthetic .mtproj export/import
(exit 0, 10.50 s). All eleven candidate files matched their Git blob IDs.
The integrated tested tree `3e0635f9e6f5c0da439e57027ed1d296b60609a9`
(local synthetic commit `0e3fbd8b5c2cfd7b26b94c9ad2c19a5e6362c705`)
passed Windows CI policy (256 subsets, 16 targeted refusals), `npm run
verify:formal` (59.235 s), `npm test` (273/273, 34.528 s), `npm run
verify:pages` (9.826 s), and `node scripts/prepare-pages.mjs` (exit 0).
Working tree clean at completion. This receipt is the only subsequent
README change; no private project, external API or production access.
