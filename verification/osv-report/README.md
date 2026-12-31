# Fork-main npm dependency report (L3 advisory evidence)

This source-only pilot adds a free automatic advisory report on relevant
pushes to the owned primary branch fork-main. No schedule, manual dispatch,
release automation, version, existing package lock, Pages, Cloudflare, token,
credentials, permissions escalation or existing runtime/CI change.

## Exact scope and provenance

Base 9eef72f52a468768ad3fc12ccf7b2258eb02a7a5. The two explicit npm lock
sources are:

| Scope | Tracked path | Exact base lock SHA-256 | Distinct tuple inventory |
| --- | --- | --- | --- |
| root | package-lock.json | 863dd424203f599f1741166c457952e69cb0b46c4adfce44cb501bedfafc89db | 26; ff577d016eedb4d7b2ae2557c56ceb890c438026dc62aeee20c9fa13f2ee0565 |
| uploader | verification/release-auto-publisher/uploader/package-lock.json | b12a77b4a43a2817b2a918ec6c0538f0f08d0af7deda739f6a22ecf009b01388 | 136; 9809dddf5af179d5621dba6cb1132889492430dd383bd6e3f1d58f3324839f65 |

The pinned Agent Ops source at 409b28761d83754db65cd365bc005144d156e121
is the [canonical comparator](https://github.com/altsun/agent-ops/blob/409b28761d83754db65cd365bc005144d156e121/verification/osv-report/npm-coverage.py).
Exact MIT-licensed local copies (UPSTREAM-LICENSE preserved):
report.py blob f61ddab0f115d1a2c05613cc263405bc603d0248,
npm-coverage.py blob 19fff6c876a217aaf1a893fc88dda81823b10305,
test-npm-coverage.py blob 08bc8c0c65f0db2969ad74e067e51b6fde4dbb98.
These are byte-identical, no local range algorithm or silent version
coercion. check.py verifies the exact normalized Git LF content hashes,
and reads exact tracked lock bytes for both sources.

One normal main push per relevant exact revision, with a read-only same-repo
PR fixture job on the same watched paths. PR runs only offline synthetic
controls. The real report requires exact canonical repo/ref/event/SHA before
checkout/network and has contents:read only. The identical embedded and
standalone public push-event guards require a bounded 4 MiB JSON event,
exact repository and owner identities, public (private=false; visibility
must be public if supplied), fork=true, exact ref and nonzero after SHA
matching the context, and typed false deleted/forced. The default branch
is deliberately not used as an alias for fork-main. It obtains one bounded official
public npm OSV database, with HTTPS/no redirect, 512 MiB compressed, 180s
fetch and 7-day publisher freshness, archive member/size/CRC/identity limits
from the canonical parser. Pinned existing OSV Scanner 2.8.0 digest is pulled
once. The two lock scopes are exported from the exact commit into separate
read-only mounts, each with basename package-lock.json and separate receipt.
Scanner has no network, no credentials, capability drops and read-only mount.
No package execution or installer. Each result binds exact scope path,
commit, image, lock, database and receipt digests. Canonical independent
applicability tuple comparison and scanner receipt/exit must agree, including
complete exact lock inventory, with no unsupported relevant ranges.

The extra identity-only guard checks both tracked inventories from the exact
commit against the same archive digest without implementing another range
matcher. Exact/casefold npm identity and percent-decoded canonical npm PURL
must not conflict. Only a fixed explicitly known distinct foreign ecosystem
with a consistent foreign PURL (if supplied) can be excluded; unknown,
whitespace, misspelled or case-variant ecosystems are HOLD, even when npm
cannot be established. This intentionally does not normalize unknown
identities. A contradictory ecosystem/PURL, malformed/unclassifiable
identity, unscoped affected entry, or duplicate/malformed archive record is
HOLD. Valid withdrawn records are excluded. This is deliberately conservative:
real archives may contain legacy names or Git-only entries for which identity
cannot be independently established. A successful-looking scanner cannot
produce a clean verdict when the identity guard or comparison is HOLD. Each
scope is still attempted; both must independently complete for job success.
Findings remain advisory and visible, not a required merge or release gate.
The job is explicitly bounded, raw archive/receipt remain private scratch
and are removed; only counts, hash-bound provenance and fixed statuses are
logged. Same-run comparison does not attest provider completeness.

## Rerun offline evidence

From the candidate checkout on Python 3.12+ and Bash:

    python3 -B verification/osv-report/check.py
    python3 -O -B verification/osv-report/check.py
    python3 -B verification/osv-report/test-npm-coverage.py
    python3 -O -B verification/osv-report/test-npm-coverage.py
    bash -n verification/osv-report/run-main.sh

The first proof uses an independent literal routing oracle and executes
only trusted inert Bash admission, scope, identity, verdict and aggregate
fragments (never the scanner runner). 216 admission worlds, one admitted,
FP/FN 0/0; 5 actual guard omissions rejected with positive nonvacuity;
72 terminal worlds, 2 accepted; scope mapping 3; provenance 7;
aggregate 4; per-scope identity-receipt 11; 8 exact synthetic cross-slot
receipt controls; 16 actual source mutations; 25 identity literals,
9 structural identity negatives and 6 actual identity mutants (the omitted
ecosystem guard must detect all four unknown spellings). 27 public push
literal cases (two admitted; FP/FN 0/0), 6 nonvacuous event mutants,
5 actual offline event-file CLI controls. The
unmodified canonical comparator suite contributes 12 tests for strict
SemVer/applicability, exact receipt/exit, archive identity and unsupported
relevant data. Independent lock projection accounts for both exact tracked
inventories. Controls are bounded; they do not establish all advisory schema
semantics or actual GitHub runner execution.

V1 before the additional identity guard and V2 before strict ecosystem
and public push-event admission were frozen separately. The current proof
adds those controls without changing the canonical comparator. Actual live provider,
archive, pinned image, scanner, hosted CI, advisory result, deployment and
production were NOT RUN for this pilot. No claim of security clearance.

## Preserve a useful HOLD receipt (follow-up)

This diagnostic-only change preserves the exact canonical comparator
observation before the existing independent identity HOLD is applied.
The existing final verdict rules are unchanged. A scanner-receipt-only
diagnostic binds exact scope, commit, archive, lock and raw receipt SHA,
validates complete locked inventory and engine exit with the existing
canonical receipt parser, then emits bounded public tuple identifiers
with hashes, never raw scanner data. Only strict recognized GHSA/CVE namespace syntax is displayed; all other
identifiers (including unknown OSV namespaces and token-like strings) are
hashed/redacted. Syntax is not a publication or authority claim; repository,
commit and archive provenance comes from the guarded caller. Zero commit
is rejected. Invalid advisory identifiers are redacted, and the full sorted diagnostic digest includes all entries
including any omitted display tail. At most 128 rows / 64 KiB row data
are emitted per scope. This is not independent applicability agreement.

The identity guard independently emits only affected advisory identifiers
(recognized GHSA/CVE namespace syntax or redacted), record SHA-256 and closed reason
codes, with the same bound, total count, truncation flag and full digest.
No advisory descriptions, payloads, raw archive, raw scanner receipt,
artifact upload or new permissions are introduced. Console diagnostics
do not alter the final report status and cannot turn identity HOLD into
agreement. An incomplete or unclassifiable archive still HOLDs.

Original actual main 34d86dbf3c3f0f8698159ab6fed74021649adac8,
OSV run 52949620067: archive SHA-256
3bb13d1cb42ad78816ea1ca55e6bf72b555686be72995e1f28a39beb660dd307;
identity HOLD 122/235092, root no matches reported, uploader findings
reported, both advisory match coverage unverified. Original raw receipts
not retained. An earlier independently cached public snapshot had a
different hash; it cannot establish the exact hosted findings. No
new archive or scanner executed for this diagnostic change.

The existing rerun commands now additionally cover literal canonical
summary provenance/status, bounded receipt diagnostics, record identity
and redaction, digest tail coverage, missing/foreign lock or receipt
identity, and actual source/diagnostic mutations. The prior exact
synthetic guard and comparator evidence is preserved.
