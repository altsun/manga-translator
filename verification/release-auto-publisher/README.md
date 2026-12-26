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
