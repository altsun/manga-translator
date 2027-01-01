# Disconnected synthetic upload-only rehearsal

Risk L3: a release asset write is security-sensitive even when the subject is
a harmless marker. This directory models only a future mechanical hosted
upload/readback witness. The live executable always returns HOLD (exit 2),
the only transaction entry is injected inert transport with a fixed synthetic
noncredential, and all results state hostedAuthority=false and
publicationApproved=false. No active workflow, API call, tag, release, draft,
version, Pages deployment, writer, provider permission or ledger change.

## Bound scope

Exact source base 77fabf04bc02799166de7368ff323eae874737b2, protected public
fork-main in altsun/manga-translator (repository 1469579118). The accepted
production upload-only preview from #129 and its production adapter remain
byte-identical. Their strict SemVer, original version-only producer and
attested manga-static.tar guards are not loosened. Reusing their public
fixed provider constants is safe; broadening the private write allowlist
would add a real synthetic-tag write surface to the production adapter, so
the small inert request seam here is disconnected instead. No generic
write helper is exported. A future separately reviewed native adapter may
extract an internal fixed operation shared by these two explicit roles
without broadening either one.

One future exact non-version tag: mana-mt-upload-rehearsal-20270101-01.
One dedicated separate synthetic-only environment:
manga-mt-upload-rehearsal-20270101-01. One fixed marker file:
synthetic-upload-rehearsal-marker.json, exact canonical JSON plus newline,
less than 1 KiB, no real code, user data or application archive. The
existing immutable v0.14.119 (release 503589588) and its tag commit are
explicitly excluded. As of the design check, the synthetic tag and draft
do not exist; the effective tag-rules GET returned 404, not evidence of
absent protections. No synthetic environment/workflow exists.

The controller freezes independent designated owner/writer/environment,
workflow/run/attempt=1/job, draft/tag commit and workflow source identities
before observation. Canonical manifest bytes bind marker artifact ID,
transport and subject SHA, size, nonce and exact one upload operation;
manifest itself has a separate distinct immutable artifact ID and
transport digest, to avoid self-reference. Both immutable artifact
observations must bind exact same run/source, complete present artifacts
and downloaded canonical byte digests; the synthetic receipt is an injected
fixture, not actual Actions ZIP/signature proof. The owner grant is
digest-only, on this exact environment/run and exact manifest artifact;
typed positive monotonic observation time is checked before mutation and
after fresh reads, with an explicit max 15-minute issuance window.
No reusable owner grant is implied. The injected marker-only signed tag
proof and exact new durable claim are synthetic interfaces; a real CAS
bridge (and independent provider readback) must be implemented and
accepted separately. A WeakSet is only a same-fixture replay control, not
a durable ledger.

Observe exact existing lightweight tag/target, draft metadata, complete
bounded release and asset census twice, then once immediately before a
write. In the synthetic rehearsal a complete one-page census is required:
unknown pagination or duplicate JSON is HOLD. Already exact attached
marker may be verified without a write. Exactly one POST of the copied
fixed bytes (HTTP 201 expected), then two independent readbacks of exact
asset ID/name/size/digest/state and downloaded bytes. Only fixed HTTPS
GitHub API/upload destinations and fixed signed-download host allowlist
are accepted; no authorization is forwarded to the download origin. URL
and redirect mismatch, premature expiry or identity drift, incomplete,
uncertain or concurrent state, duplicate 422/502 all HOLD; no retry,
deletion, edit, tag creation or release publication. A successful native
terminal ledger append is a separate later bridge requirement, not
implemented by the synthetic controller.

## Independent bounded verification

Run:

    node verification/release-synthetic-upload/check.mjs

The oracle uses independently literal fixtures and expected decisions,
not the controller's constants or outputs. There are 512 binary admission
worlds (one admitted; all other worlds must make zero attempted writes),
48 direct controls, including actual inert native transport histories,
typed/expired/reversed clocks, coordinated trusted identity drift,
manifest and artifact/ref identity, external claim drift/terminal state,
wrong tag/name/known immutable release, partial or contradictory census,
duplicate JSON, unsafe response URL/redirect/digest/second downloaded
bytes, pre/post concurrent writer, uncertain 422/502 and repeat invocation.
39 actual controller source omission mutants are rejected, including
omitting the final readback. Positive upload reaches exactly one POST and
two downloaded byte readbacks; positive already-attached reaches no POST.
Direct disabled executable must return exit 2, not false success. FP/FN
are bounded to this oracle: 0/0. No provider request is performed; no
security or production release clearance is claimed. Windows and WSL Ubuntu Node 24.22.3 each passed, including mutation tests and the disabled CLI child. The existing untouched #129 draft-upload verifier, production adapter/policy and staged workflow verifiers also passed on Windows; their live HOLDs remain unchanged.

## Later hosted acceptance sequence (not authorized by this source)

1. After actual Agent Ops and MT same-repository synthetic CAS approval,
   use a dedicated reviewed future workflow with a false-by-default gate:
   read-only prepare job generates the exact marker once, stores it and
   the approval manifest with pinned Actions artifact operations, binds
   the unique actual waiting job ID and artifact digest. Never guess the
   waiting job or extract/execute untrusted archive content. The final
   environment-protected job has only the repository-scoped existing
   installation token with contents:write/actions:read, no PAT or new
   credential. Actual authority requires known writer identity, exact
   no-bypass evidence or explicitly approved narrow hidden residual
   limitations, and a durable new claim. Source gate and approval remain
   separate until actual hosted readiness is verified.
2. Separately owner-approved synthetic tag and mutable draft on an exact
   signed marker-only synthetic commit, owner/environment reviewer and
   protected source verification, one exact digest approval and explicit
   same-repository residual external-writer acceptance. No real release,
   version bump, Pages or application artifact. One admitted synthetic
   upload and exact terminal readback only; denial or unknown result stops
   without retry. Leave draft/protected evidence for separately approved
   cleanup. This proves only mechanical upload and readback, not prior
   producer attestation or publication correctness.
3. The real producer is a version-only commit and actual original
   build/attest/publish with successful exact Ubuntu and Windows CI plus
   served receipt. Full acceptance cannot precede that legitimate
   separately approved version bump. The existing #129 live hard HOLD
   must stay until native writer and durable claim bridge, actual original
   producer evidence and exact owner approval are established. No fake
   attestation or production relaxation to work around the sequence.

Limits: every authority, claim, artifact identity/transport observation
and provider response in this verifier is synthetic. There is no real
token acceptance, GitHub protected-ref write, actual artifact ZIP
verification, hosted upload, CI, provider error classification, Pages
or release publication. The proof contains no active workflow registration
or settings, and does not create any tag or draft.

## V2 independent-review corrections

The prior frozen V1 evidence is retained separately. The first exact asset
download request now explicitly uses Accept: application/octet-stream,
as documented by the official GitHub release asset download endpoint
(https://docs.github.com/en/rest/releases/assets#get-a-release-asset).
Only a bounded, nonredirected API 302 to the exact allowlisted signed
download origin, followed by an exact byte read, is admitted here.
A direct API 200, even if binary, is deliberately a conservative HOLD,
not a malformed success or a claim of unsupported provider behavior.
The fixture now distinguishes vendor-JSON negotiation (metadata 200)
from correct binary negotiation and tests an actual 406/200 refusal:
one attempted upload, one binary negotiation request, zero signed-body
reads and HOLD. The header omission mutant is killed.

An exact matching release census row must agree with the detailed release
and independent asset listing on target commit, mutable draft, immutable
false, prerelease false, title/body and embedded asset cardinality and
exact asset ID/name/state/size/digest. In particular a census reporting
immutable=true or another target while the detailed GET looks valid
must produce HOLD before any attempted upload. Explicit independent
contradictory census controls and omission mutants reject both historical
counterexamples plus title/body/prerelease/asset mismatches. Unknown or
missing metadata remains HOLD rather than relaxed provider compatibility.

Corrected V2 native Windows and WSL Node24.22.3: 512 bounded worlds,
one admitted, FP/FN 0/0, 48 controls, 39/39 source omission mutants.
Prior production source, admission guards and active workflow remain
byte-identical. No real provider call or live authority.

## V3 exact fixture-route oracle correction

On PR #131 HEAD c2e8398c988b45a342a13b76a8b1851aa21a67ed, stored
CodeQL JavaScript/TypeScript analysis 2524795398 reported alert #16
(js/incomplete-url-substring-sanitization) on the test-only URL predicate.
The historical negative-prefix predicate admitted an unrelated decoy host
because it only rejected one example.invalid prefix. This was not a
production request path, but it weakened the independent fixture oracle.

The oracle now parses each URL, rejects malformed/noncanonical forms,
credentials, fragment, non-HTTPS or explicit port, and requires an exact
literal independent method/origin/path/query tuple for the specific
synthetic fixture routes. Binary read classification also uses the exact
route role instead of a substring. Four literal route positive controls
and twelve negative controls cover lookalike/decoy hosts, misleading
userinfo, malformed URL, wrong ID, unexpected query, wrong scheme,
explicit default port, fragment, wrong method and wrong asset name.
The permissive route negative control is rejected. The original
controller source and its bounded admission/transport mutants are
unchanged. No new scanner execution, dismissal or provider operation.

Corrected V3 native Windows and WSL Node 24.22.3: all 512 worlds, FP/FN
0/0, 48 transaction controls, 39/39 actual controller omission mutants,
4 route positives and 12 route negatives plus the permissive negative
control pass. The local result does not establish hosted CodeQL clearance;
that must come from normal exact-head CI after separately approved push.
