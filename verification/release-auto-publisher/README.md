# Automatic artifact-first release: offline candidate, not enabled

Scope: L4 release integrity and data preservation. The generated
`.github/workflows/release-attestation.yml` replaces the prior single-release
workflow source, but all credentials, environment and Pages settings are
unchanged. This candidate does not publish anything during review.
It exercises the orchestration contract, fixed provider protocol and durable prior
subject reconstruction through synthetic transports. The generated workflow has a disabled-by-default repository admission flag
and separate environment production flag, and the Pages secret is confined
to the final step. The historical single-release workflow is preserved
as a static generated fixture. One-time configuration and hosted acceptance
remain separate.

## Intended routine flow

1. Merge a separate version-only release commit to protected `fork-main`.
   The candidate version comes from the exact release subject. An independently
   observed full served baseline is a proposal, not publication authority.
   Reuse the existing first-parent allocation ledger and dual exact-CI read.
2. Existing deterministic static archive and same-run hosted attestation:
   verify the transport digest, canonical inner archive, full source SHA,
   workflow and signer identity, exact run/job/attempt. Never rebuild after
   attestation. Retain the subject until the same-run publisher completes.
3. Final single serialized publish job, restricted to original protected push
   attempt 1. Verify complete run census, current provider project, current
   canonical deployment and prior immutable bytes, exact candidate absence
   and no unreconciled predecessor. Upload only the inspected static files.
   Confirm the new canonical deployment and public+immutable served bytes.
4. On a **known content mismatch** only, when canonical still equals that new
   deployment and prior immutable bytes remain verified, request one rollback
   to the exact prior ID and reobserve canonical and served bytes. Unknown
   upload/rollback identity, timeout, incomplete evidence, stale state or
   simultaneous writer => HOLD. No automatic retry.

One-time configuration proposal (separate, explicit activation):
new `manga-release-production` GitHub environment restricted to `fork-main`
(no tags, no PR credentials). Disabled by default repo-level enable guard,
plus final environment check `MANGA_RELEASE_PRODUCTION_ENABLED=true`.
Credential only in final publisher step:
`CLOUDFLARE_API_TOKEN` (account-scoped Pages Edit/Write, not assumed
project-scoped). Fixed account/project/branch/origin in reviewed code.
Environment branch restriction alone does not bind a specific workflow;
changes to credential-capable workflows require review. Preserve the existing
Git auto-deploy OFF, no new Pages project, no paid resources or new public
endpoints. No routine per-release manual approval after separately reviewed
activation. The existing manual attestation environment remains unchanged.

## Verification

Run from repository root:

    node --test test/release-auto-*.test.js test/release-live-admission.test.js
    node verification/release-auto-publisher/uploader/check.mjs
    node verification/release-auto-publisher/generate-candidate.mjs --check
    python -B verification/release-auto-publisher/replay-prior-fixture.py
    python -B -O verification/release-auto-publisher/replay-prior-fixture.py
    python -B verification/release-auto-publisher/check-subject.py
    python -B -O verification/release-auto-publisher/check-subject.py

Actual consumer predicates: 4,096 bounded admission states (one accepted,
4,095 denied), 10 provider state controls, 11 transition histories, 4 actual
admission and 3 actual rollback guard mutants, 10 exact-job-census rejection
controls, and single-attempt/retry/concurrency controls. Independent literal
byte and transition oracle, not derived from observed controller output.
Fixed Pages protocol fixture: exact project/read/rollback path, separate
public/credential class, one positive and nine literal rejection controls.
Exact archive extraction fixture: reuse existing deterministic pack;
one actual byte-for-byte materialization, five literal negative controls,
normal and optimized Python. No assertions disabled under optimized execution.
Provider census: two complete stable 21-row, two-page observations; five
scenarios (absent, failed, exact disabled Git skip, non-idle skipped, wrong
skip reason), five
negative denominator/duplicate/change/unknown/incomplete controls. Public
baseline reader: one positive/four negative controls; signer late dependency
projection: exact two jobs or exact inactive third, with independent bounded
coverage and unchanged artifact checks described below; generated workflow static guard.
Final transaction implementation: 512 bounded worlds (32 upload-authorized,
480 denied; one rollback-authorized), 14 literal histories and six actual
mutation witnesses. Fixed live-shaped transport: literal endpoint/credential
separation and four response failure controls. Locked uploader: 136 exact
registry entries, 64 bounded stage worlds (one accept), five negative lock
controls and two link controls. Generated workflow: seven static mutation
controls. Node 24.24.0: all 25 targeted tests, including five old admission
proofs, pass. Linux Node tests also run the Python normal/-O replay and
compare receipts byte-for-byte. These are bounded synthetic checks, not a
security, production or fresh cryptographic-attestation PASS.

## Implementation boundaries and remaining activation gates

- The fixture controller deliberately refuses live evidence/transport.
  The distinct hosted entrypoint verifies exact runtime context, same-run
  GitHub observations, candidate archive and prior subject with the pinned
  official gh binary. The Python bridge emits normalized evidence only after
  official verification; production transport and uploader exist only in
  the separately enabled final job. No fixture labels grant live authority.
- Prior static subject reconstruction is implemented using exact Git
  source/tree ancestry, independently enumerated committed source assets,
  historical literal VENDOR inventory (never execute old code), committed
  header configuration and version/lock metadata. It compares canonical and
  immutable content bytes and both header policies, reconstructs canonical
  USTAR and invokes an exact official GitHub attestation-verification
  boundary (fixed repo/signer/source/ref/issuer/digest and hosted runner).
  The .110 local historical stage witness reconstructed 61 TAR members and
  60 public assets, SHA256 ce807b4560a9d1dbaf80d1481e1f346b61f11e67d512e9940ab42db21416919c,
  matching the actual independently retained and previously verified old
  attestation subject. That is a historical equality witness, not a fresh
  production observation or crypto verification from this offline test.
  The original verified receipt used gh 2.103.2. The newly pinned official
  gh 2.108.0 archive and extracted binary were checked against exact SHA256;
  credential-free installer extracted only bin/gh, and actual CLI version and
  supported verification flags were independently observed. New hosted
  cryptographic verification is not claimed by the offline fixture.
  The self-contained disposable Git history fixture uses version 7.8.9
  and a different historical vendor inventory, with 15 negative controls and
  a separate current archive/run fixture with 10 negative controls, and
  byte-identical normal/-O receipts. Do not permanently pin a version
  or trust a guessed build stamp.
- Provider JSON field and pagination contracts were independently checked
  against the official API and existing authorized read-only metadata. The
  actual project census had 393/393 unique rows over 20 pages, zero invalid
  identity/status/trigger/hash/dirty/skip fields (24 production idle Git
  skips, 276 preview idle Git skips, 2 successful direct production uploads,
  88 successful production Git deployments, 1 failed preview, 2 successful
  direct preview deployments); the known .110 canonical was unchanged.
  This is a live schema observation, not a publish acceptance. The
  current fixture checks the fixed target, exact current/deployment
  identity, public byte and COOP/COEP observations and rollback endpoint,
  and a complete bounded double-census implementation using documented
  result_info page/count/total fields. The real provider transport and
  verified uploader connection are implemented but remain unactivated and
  have never been exercised against production. A Pages API update has no
  established atomic compare-and-swap;
  exclusive writer remains essential.
- Wrangler 4.176.1 and its transitive integrity-locked registry graph are
  pinned. The final publisher invokes the fixed direct upload plan in fresh
  private staging without application config/functions and binds the result
  to the unique new deployment from a complete provider census. No latest
  package, token argument, automatic reupload or generic API endpoint.
  Actual upload/rollback never ran as part of this verification.
- The generated workflow preserves original static signer and pack logic,
  dynamically qualifies a version-only commit and validates exact signer
  job census: build+attest, optionally one inactive publish job. The final
  publisher still requires exact three-job census after successful signing.
  Missing required producer jobs or any unexpected state refuses to sign. Independent review, exact main CI and one-time
  configuration are required before enabling the repository flag. Do not
  activate merely by adding a token or deleting environment reviewers.

Relevant official docs:
- https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/
- https://developers.cloudflare.com/api/pages/methods/get/
- https://developers.cloudflare.com/api/pages/deployments/methods/rollback/
- https://cli.github.com/manual/gh_attestation_verify
- https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments

### Independent review follow-up: credential isolation, concurrency, CRLF

The first exact-head independent Astra L4 review (PR #75, `adcce9067c59abbc565eb2826bd208569d9bcde3`) blocked three issues; Windows CI 51969673276 also failed the generated-workflow equality test (Ubuntu 51969673271 passed).

- `node verification/release-attestation-workflow/check-candidate-qualification.mjs`: child environment is an explicit OS-essential allowlist plus fresh isolated home/config. A real Git/planner-descendant canary under synthetic secret markers observed 62 child invocations, all credential-absent; the synthetic Node preload did not execute. The direct allowlist oracle also runs on Windows. Mutating only `const env=qualificationChildEnvironment(process.env,dir,empty);` to the former broad parent copy (excluding only `GIT_*`) fails the real child-canary assertion. No actual credential was used. This is a process environment proof, not a claim that the provider authorization itself is project-only.
- `node --test test/release-auto-live-publisher.test.js`: a synchronized competing invocation on the same adapter now consumes the attempt atomically after the awaited preflight; exactly one upload, one rejection. The actual mutation removing the second check causes two uploads in the synthetic adapter and is rejected by the independent expected call count. Six actual transaction guard mutations plus the 512 bounded states remain covered, with no real provider write.
- `node verification/release-auto-publisher/generate-candidate.mjs --check` and `node --test test/release-auto-workflow.test.js`: normalize only physical CRLF at the workflow source/embedded function boundary. A disposable copy with physical CRLF for the generated YAML, generator, signer projection and test module passed both checks, preserving exact generated LF bytes. Hosted Windows CI on the new signed HEAD is still required.


### Hosted first-release scheduling follow-up (0.14.111)

The first original protected release run
[51973311909](https://github.com/altsun/manga-translator/actions/runs/51973311909)
(attempt 1, source `d82ab82cb38b0fabb8c41589dd697ef089d822e2`) failed closed.
Both exact CI lanes had succeeded. Build job 160692937828 was created at
16:11:21Z and succeeded at 16:13:31Z on 26 December 2026. Attest job
160693778654 was created at 16:13:31Z, started at 16:13:33Z, and logged
"Signer observation refused" at 16:13:40.394Z. It completed failure at
16:13:42Z. Dependent publish job 160693850138 was created at 16:13:42Z and
was skipped. The retained exact artifact 17921094784 had transport SHA256
`3deb813d26e8ff006eeaf1db050787a9fceb225a70816d7cffbdc9ebe4cc8930`.
The prior .110 canonical deployment remained authoritative; no publication
occurred. The timing establishes that the dependent job was not yet created
at the observed refusal. It does **not** establish the raw historical Jobs
API response at that moment or independently prove that no other condition
would have refused the signer.

The signer projection previously demanded exactly three already enumerated
jobs, including the not-yet-created publisher. It now accepts exactly the
two required producer jobs, or those same two plus exactly one inactive
publisher. The envelope count, distinct positive IDs, exact run, original
attempt, source SHA and producer names remain required. The unchanged
original observation gate still independently requires successful build,
live/successful signer, exact current protected branch/run and artifact
metadata. The final publisher still independently requires all three exact
jobs including successful signer and active publisher. No workflow activation,
retry, deployment, version bump, credential or provider setting changes.

Run:

    node --test test/release-auto-signer-scheduling.test.js
    node --test test/release-auto-workflow.test.js test/release-auto-publisher.test.js test/release-live-admission.test.js
    node verification/release-auto-publisher/generate-candidate.mjs --check

The new verifier executes 1,911 bounded signer observation worlds against the
actual helper with separately labeled shape/state/identity families: 10
accepted and 1,901 refused. A literal timing witness replays the plausible
two-job view (not captured at-time API data). Direct composition with the
unchanged original artifact observer accepts both two- and three-job positive
views and rejects four independent bad producer/artifact cases in each view.
Eleven actual source mutations (including restoration of the old exactly-three
regression and removal of identity, completeness or inactive-publisher guards)
have non-vacuous opposite outcomes in both LF and CRLF, 22 mutation executions.
The generated workflow is exact; the final publisher three-job verification
is unchanged. This is bounded offline proof of the repaired observation
contract, not a fresh hosted signing or release PASS.

### Publisher HOLD diagnosis and offline manual asset confirmation (0.14.112)

**Risk L4:** this modifies failure observation at a critical release boundary
and adds a synthetic acceptance helper. The invariants are: never weaken the
source, CI, attestation, prior deployment or one-shot publication/rollback
gates; never disclose arbitrary provider/child errors, credentials or paths;
never accept manual asset availability before registration and an empty
post-registration missing set. The automatic final job still uses the exact
pinned Wrangler invocation. The new manual rehearsal provides no live adapter,
credential, deployment call or publication authority.

The exact `0.14.112` protected source
`46a967febc8fc99131b0888a8ad87eec33ea878d` succeeded in both main CI lanes,
build and attestation in [run 51976749346](https://github.com/altsun/manga-translator/actions/runs/51976749346).
Publisher job 160704907073 failed closed at its final step, which ran from
16:43:00.42Z to 16:43:11.446Z on 26 December 2026. The old generic error did
not identify the failed phase. Exact retained artifact 17923865203 was later
downloaded and independently checked: ZIP 318,711 bytes, SHA256
`3b42094e27f5ca0a1775959c23c6b4939409cfce7777df5774329e9693b15657`;
canonical inner TAR 1,228,800 bytes, SHA256
`390081777a2456bb9d249213992a112ad65c12be0ab3727a7a34c5c578867e00`;
61 members, 54 committed assets byte-identical and seven vendor entries.
The owner-authorized existing GitHub CLI verified the exact subject, hosted
signer, source/ref/workflow and original attempt. These are separate read-only
acceptance observations, not evidence that the earlier hosted publisher passed.

The separately authorized manual Direct Upload attempt subsequently passed
prior .110 canonical and immutable byte checks (60/60 each, both header
policies) and the exact release ledger. The provider returned success for the
single asset upload, then the manual flow failed closed at its additional
`verify-assets` check. It had not yet registered the hashes. There was no
deployment POST, registration POST, retry or rollback. Provider canonical
remained .110, deployment 573d8a62-54d0-43c6-984d-2fd0ff0b9734; the complete
preflight deployment census had 402 rows and the latest count stayed 402.
The sole .112 provider record remained the original disabled Git skip.
The phase-only receipt does not distinguish a request failure, malformed
response or nonempty missing result. It does not establish the provider cause.

There is a concrete ordering defect in that manual acceptance sequence:
the official pinned [Wrangler 4.176.1 upload implementation](https://github.com/cloudflare/workers-sdk/blob/wrangler%404.176.1/packages/wrangler/src/pages/upload.ts)
checks missing assets, uploads missing bytes, then calls `upsert-hashes` before
returning the manifest. Its registration warning is not an independent
availability proof. The stricter offline manual rehearsal now uses
initial check → optional single upload → register all hashes → final empty
missing-set confirmation. The last step is our explicit acceptance condition,
not a claim about live provider consistency or the cause of the previous
manual HOLD. The separate original auto publisher's failure remains unknown;
its existing uploader and authority flow are unchanged. No new release,
retry, activation/configuration or provider operation was performed here.

The hosted final entrypoint now emits a fixed allowlisted phase and category,
including request/HTTP class, identity, malformed response, asset transport,
attestation and materialization classes. Raw provider responses and external
exceptions never become diagnostic strings. The Python bridge emits one
bounded compact JSON receipt with literal vocabulary only; the JS boundary
accepts only exact schema, keys, enums and canonical syntax, refuses duplicate
keys/additional data, and never echoes raw stderr. No credential, URL, body,
header, environment, stack, subprocess output or arbitrary error text is
logged through this diagnostic path. Existing transaction outcomes and
single-invocation semantics remain unchanged.

Re-run from repository root:

    node --test test/release-auto-publisher-diagnostics.test.js test/release-auto-manual-asset-confirmation.test.js
    node --test test/release-auto-*.test.js test/release-live-admission.test.js
    node verification/release-auto-publisher/generate-candidate.mjs --check
    node verification/release-attestation-workflow/generate-live-workflow.mjs --check
    node verification/release-auto-publisher/uploader/check.mjs

Independent literal phase/category matrix: 308 bounded worlds, secret
canaries across actual entrypoint failure paths, HTTP 4xx/5xx/other and
malformed response controls, actual hosted-context and local-source
refusals, exact compact bridge schema/extra-key/duplicate-key/oversize
controls. Python bridge: nine literal phases, five additional classified
controls and two actual CLI refusals in normal and optimized mode. Ten actual
diagnostic mutation executions (five distinct guards in LF and CRLF) were
killed, including the size bound's independent parser invocation witness.
Asset handshake: 1,792 actual offline adapter worlds with separately derived
first-failure/operation-order oracle; seven accepted, 1,785 refused, 336
upload-call witnesses. No-op upload and registration-dependent availability
witnesses, malformed/foreign/duplicate/changed-byte controls, six actual
mutants in LF and CRLF (12 executions, all killed). These are bounded
implementation checks against independently specified literal state families,
not an unbounded proof or an actual provider success claim.

On Node 24.24.0, all 40 targeted release/admission tests passed, both
workflow generation checks matched, and the unchanged uploader lock/plan
verification passed (136 exact registry entries, 64 worlds, seven negative
controls). Original 512 transaction worlds and concurrency witness, 4,096
fixture admission worlds, 1,911 signer scheduling worlds, original artifact
and CI checks, native local Python archive/attestation fixture normal/-O
remain green. Full local unit/formal/build is **NOT RUN** in this isolated
environment: the unchanged root lock contains 26 official registry SHA512
entries (lock SHA256
`b9bbf569c5b14527ed98e29df26528a215acf5b460b7b61f896f74fd879660bb`);
no usable existing cache was present, the approved install failed with DNS
`EAI_AGAIN` on the official registry. No retry or dependency upgrade.
Exact signed PR review and ordinary hosted CI must provide the remaining
unit/formal/build results. Actual hosted diagnostic and provider acceptance
remain NOT RUN; this change does not authorize another release attempt.

### Prior public HTTP refusal correlation (0.14.113)

**Risk L4, observation only.** Exact source
`3c953a855f64e231fc36d1d981cd2c19740ab176` in
[run 52032294133](https://github.com/altsun/manga-translator/actions/runs/52032294133)
passed build and attestation. Publisher job 160882632337 refused at
`PRIOR_BRIDGE / PRIOR_PUBLIC_BYTES / HTTP_4XX` at approximately 00:38:56 UTC,
27 December 2026, before upload. Its old receipt gives neither exact HTTP
status nor failing origin/path. A separate, later authorized MSI read
observed 403 at the canonical root; this is a different vantage, not proof
of the hosted status, a specific Cloudflare rule, or the cause. The
successful hosted version/build-info reads do not establish the complete
prior inventory. No new live request was made for this change.

The existing prior reconstruction enumerates up to 128 total members,
including the local-only `_headers`, and reads each of the at most 127
sorted public paths at canonical then immutable origin. Its unchanged
reader is now wrapped for correlation only. An actual HTTP error retains
its exact status (100–599), fixed origin label, zero-based sorted public
inventory index (0–126, root is 0), and UTC millisecond observation time
after the failure. No arbitrary path, host, URL, error message, header,
body, credential or CF-Ray is retained in the diagnostic. The Ray ID is
deliberately omitted from potentially public GitHub job logs; only an
owner-authorized private correlation channel could retain a validated
Ray ID. The v2 bridge receipt is accepted only with exact canonical keys,
valid time, origin, index and matching HTTP class, inside the
`PRIOR_PUBLIC_BYTES` phase. It is carried only by a `PRIOR_BRIDGE` HOLD;
all v1 receipts remain compatible. Missing/malformed correlation reduces
to the existing generic refusal. The original error is rethrown without
retry, substitute route, identity change or admission change. No release
version, workflow, provider permission, deploy or rollback flow changes.

Run from root, without network or package installation:

    node --test test/release-auto-publisher-diagnostics.test.js
    python3 -B verification/release-auto-publisher/check-public-http-diagnostics.py
    python3 -B -O verification/release-auto-publisher/check-public-http-diagnostics.py

On Node 24.24.0 / Python 3.12.16: eight targeted tests passed. The actual
reconstruction loop was exercised with a separately enumerated six-call
fixture order and 36 fault locations/status combinations; each failure
stopped at the exact call, never reached attestation, and produced the
expected bounded receipt. Two actual public-reader fake-opener controls
(403 and 404) preserve the original exception, one-call behavior, and
failure. Seven omission controls plus maximum-index and stale/error/phase
controls establish nonvacuity. Three Python guard mutants are killed in
both normal and optimized mode. The independent JS receipt oracle covers
1,176 bounded worlds, nine syntax/time/shape negatives, parent-phase
omission, and five targeted guard mutants across LF/CRLF (10 killed).
Existing 308-world diagnostic matrix and ten mutation executions also
remain green. All fixtures are synthetic; no real credentials, response
headers, public requests, provider queries or attestation/deployment calls.
This checks correlation, not provider cause, live policy, or overall release
success. Hosted diagnosis is **NOT RUN**. A separate owner-approved,
credential-free single diagnostic using the same reader and exact prior
inventory, stopping at first failure, would distinguish status/origin/index
without another release allocation. Correlate an exact time/path with
available owner-only events or support; absent/sampled events and a status
code alone cannot identify the policy. No retry to work around denial.

The full existing targeted release/admission suite also passed **42/42**;
both generated workflow checks matched, and the unchanged uploader checker
passed 136 lock entries, 64 bounded worlds, five negative lock and two link
controls. Full local unit/formal/build **NOT RUN**; no dependency download
or new hosted CI/diagnostic was requested or performed by this check.

### Truthful public release-verifier application identity

**Risk L4.** The one separately owner-approved credential-free hosted
diagnostic [run 52035897626, job 160893127217](https://github.com/altsun/manga-translator/actions/runs/52035897626/job/160893127217)
at the exact reviewed #82 source reported HTTP 403 at canonical public
inventory index 0 (root), UTC 2026-12-27T01:08:01.810Z. It stopped on that
first read; the earlier independent MSI observation also reported HTTP 403
at the canonical root. Neither captured an error body or CF-Ray. The
previous automatic .113 failure stopped at prior public bytes before upload.

Cloudflare's primary-source [Pages known issues: Browser Integrity Check](https://developers.cloudflare.com/pages/platform/known-issues/#browser-integrity-check-on-pages)
(updated 22 December 2026) specifically documents HTTP 403 for the default
Python urllib user agent on its managed Pages zone; its supported client
configuration is a descriptive application identifier, not a browser
identity. [Error 1010 documentation](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1010/)
confirms that Pages-managed BIC cannot be disabled and may not appear in the
owner zone's event logs. These facts are strongly consistent with the
observed refusal; the exact provider error subcode or matched policy event
is **unverified** because the body and Ray ID were deliberately not retained.

The release verifier now identifies itself truthfully with the fixed
`MangaTranslator-ReleaseVerifier/1.0` User-Agent on its existing three
public-reader boundaries: Python prior public-byte reconstruction, Node
canonical build/version stamp, and Node's public candidate, prior recheck
and rollback byte transport. This is one stable application identity, not
browser impersonation, rotation, retry, alternate route, challenge solving
or a policy change. The provider API request branch, its authenticated
headers, and all other endpoints remain unchanged. Public access remains
credential-free; Python retains the no-proxy and no-redirect handlers and
the existing encoding/cache settings, Node retains the no-redirect and
omit-credentials settings. Exact origin/path/method, status, response
identity, bounds, byte and header requirements, attestation, rollback,
single-invocation and fail-closed admission are not changed. A 403 or 404
still refuses after one request and does not authorize publication.

Run from repository root (synthetic transport only):

    node --test test/release-auto-reader-identity.test.js test/release-auto-transport.test.js test/release-auto-workflow.test.js
    python3 -B verification/release-auto-publisher/check-public-reader-identity.py
    python3 -B -O verification/release-auto-publisher/check-public-reader-identity.py
    node --test test/release-auto-*.test.js test/release-live-admission.test.js
    node verification/release-auto-publisher/generate-candidate.mjs --check
    node verification/release-attestation-workflow/generate-live-workflow.mjs --check
    node verification/release-auto-publisher/uploader/check.mjs

On Node 24.24.0 / Python 3.12.16: six Python paired host/path positive
witnesses, two actual-reader mocked HTTP refusal witnesses, ten
destination negatives, one redirect negative, and three actual Python
mutants killed (omitted identity, wrong identity, extra credential);
normal and optimized receipts match. The independent literal header
oracle exercises the actual opener boundary; there is no network call.
Node's actual transport and stamp checks cover six public requests and
four exact stamp requests, four first-call 403/404 refusals, rejection of
foreign destinations before the mock fetcher, exact unchanged provider
header branch, and three actual JS mutants in LF/CRLF (six killed).
The full scoped release/admission suite passed 45/45; the separately
strengthened foreign-destination actual transport check also passed 2/2.
Both generated workflow checks remain exact; the unchanged uploader
checker passed 136 lock entries, 64 bounded worlds, five negative lock and
two link controls. Full unit/formal/build **NOT RUN** in this isolated
environment, no package download. Hosted/live acceptance **NOT RUN** for
the change: the original single diagnostic authorization is consumed.
No new diagnostic/release allocation, production request, deploy, secret
or configuration change was performed by this patch; live validation and
a new dedicated release require their own authorization and gates.
