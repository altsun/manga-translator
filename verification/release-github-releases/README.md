# Staged local GitHub Releases implementation

**Risk: L4 — release integrity and irreversible publication metadata.**
This is a local, unactivated implementation and English runbook. It does not
run a release, bump a version, create a Git commit/tag, push, open a PR, modify
an active workflow, publish, merge, deploy, change Cloudflare or rulesets,
access production, use secrets, use paid APIs or touch Agent Ops. The staged
workflow is deliberately outside `.github/workflows` and is disabled by
default. Existing version-only release commits and the existing attested
`manga-static.tar` artifact remain the only release source; the publisher never
rebuilds or signs the application again.

## Census tag discriminator correction

Independent L4 review of staged tree
`62bd995d405e982f0482f1c983e679a635de627d` reproduced another false absent:
a malformed blank tag name with a valid release ID and draft boolean was
silently classified as unrelated. All census discriminator rows now require
valid nonempty short Git tag ref syntax before filtering, not SemVer.
Reject whitespace, control/format or unpaired surrogate, forbidden ref
characters, repeated dot, reflog syntax, leading/trailing/double slash,
dot-leading components, .lock-suffix components and trailing dot. Lone @
and additional Unicode controls/whitespace are deliberately conservative
safe refusals even where a full refs/tags/... name could be accepted by Git.
Unrelated valid non-SemVer tags remain admissible; malformed unrelated
entries cannot establish absence or completion.

Literal synthetic actual-adapter controls: seven legitimate unrelated tag
names including path, prerelease, Unicode and non-SemVer (actual maintenance
window success), 28 malformed string controls in **both** executors, plus
one malformed second-page control in each executor: 58 zero-write executions.
Actual omission mutant reverting to typeof-only reproduces unsafe first POST
in both legacy and window executors. Existing pagination and maintenance-window
checks preserved. Linux exact focused wrapper 10/10, no actual provider/remote
calls, no active workflow or live authority. Conservative syntactically
unfamiliar tag refusal may be a false-negative HOLD; no claim of production
provider spelling frequencies. Native Windows/full formal NOT RUN. Reference:
[git check-ref-format](https://git-scm.com/docs/git-check-ref-format).

## Complete bounded pagination correction

Independent L4 review of staged tree
`7c61ac09e50fc7e370a24f598c361c695a646eca` reproduced false absence when
a short release page advertised Link next and a later page held the exact
draft. The adapter now retains the Link header and validates every relation
against the fixed /releases endpoint, exact named repository or official
numeric alias 1469579118, and only page/per_page=100. Link is metadata only;
the subsequent request is constructed locally with fixed repository path and
page+1, never a URL from a header. Accept both query orders, unique
next/prev/first/last relations, contiguous next, exact prev/first, stable last
bound. Malformed/mixed/duplicate relation, unknown host/path/repository,
wrong query, loop/skip, contradictory last, duplicate release ID, empty
continuation, or >10 pages refuse. A full terminal page without clear short
terminal evidence conservatively refuses (possible false-negative safe HOLD).
Short terminal no-next is admitted only with consistent prior last evidence.
Count alone cannot end a short page with next. Single-page asset listings
refuse **any** Link (even an unfamiliar continuation); neither exact approval
history nor job census accepts an unexpected Link. No provider-specific
pagination completeness is claimed beyond the documented header contract.

Actual fake REST controls: two complete multi-page positives (short/full
first page), hidden exact draft on second page prevents any write in both
legacy transaction and maintenance-window executor, 31 pagination/approval
negatives, two asset continuation refusals (existing release and after draft
creation before upload), two actual source mutations: ignoring Link reproduces
unsafe first POST, ignoring asset continuation falsely verifies existing
incomplete release. Same-length actual draft bytes, owner window and previous
verification controls preserved. Re-run the existing
`node --test test/release-github-releases.test.js`; Linux actual 10/10.
No actual provider, hosted acceptance or Windows full verification; existing
hard HOLD and inactive workflow remain unchanged. Official reference:
[REST API pagination](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api).

## One-time operational maintenance window (inactive; hard HOLD)

Reviewed base is merged fork-main `dd7d581a3b1edeadc67fd941b6bea3a289a303bb`,
exact content tree `b0d1467ccdf67c48fb7352343f428a7bb5269f54`. Local candidate
uses the retained identical V6 tree, not the Windows checkout or a fresh
merge commit object. No active workflow, version, release, tag, production,
provider, settings or credentials changed.

The one-shot executor is separate and never invoked by hosted runPublish;
EXCLUSIVE_WRITER_UNVERIFIED stays in force. GitHub permits push-capable release
writers; tag rules, matching-workflow concurrency and protected environment
review are not release-object atomic snapshot-and-publish. Immutable releases
protect tag and asset bytes only after publication. Identical preflight
observations cannot exclude a hidden concurrent writer. The explicit receipt
is an operational maintenance-window residual-risk decision, not hard
exclusion or cryptographic signature.

Canonical bounded receipt bytes bind independently configured owner and
environment IDs, separately observed writer ID, repo, source SHA/tree and
version/tag, original workflow/run/attempt/artifact ID and transport/subject
digest, served receipt digest, downstream workflow ID/path/run/attempt/publish
job, nonce and exact three operations, with a maximum 15-minute window.
Approval comment is exactly `manga-release-window-v1 sha256:<digest>`.
The separate read-only adapter observes fixed run, jobs, approval history
twice, jobs and run again, exact owner numeric ID and environment name/ID,
one approved row and exact digest, one successful prepare and one in-progress
publish job, exact run attempt1. Foreign, duplicate, missing, changing or
ambiguous rows refuse. The API does not independently bind approval history
to attempt or provide a cryptographic immutable approval receipt; attempt1 is
observed on both sides. Digest ties the independently approved comment to
canonical bytes; never trust receipt bytes or owner IDs supplied by a caller
alone. No approval API writes, no self-issued authorization, no actual token.

The test-only reservation uses a shared in-memory Map, one repository/tag
scope, exact receipt hash and claim identity. Concurrent reservation, changed
nonce/scope, unknown reservation ACK refuse. This is **not cross-run durable
CAS**. The smallest practical future operational bridge is one explicitly
approved protected environment run/attempt1 and exact dedicated publish job,
single invocation of reviewed code, no retries/reruns or second authority
after unknown outcome, owner-controlled maintenance window, complete observable
writer census. Cross-run durability and actual one-invocation platform
authority are unverified. No permanent claim ref implemented. If durable
cross-run reservation is insisted on, a protected create-only Git ref is a
separate design, extra authorized permanent write and rules/trigger proof;
ordinary 422 is not an unambiguous conflict. Do not weaken protection.
The actual trust, identity, reservation and one-time owner risk-approval
bridges remain HOLD. A future owner-approved canonical receipt delivery
may use temporary nonsecret protected-environment input checked against exact
approval comment digest, or separately reviewed bounded canonical JSON in
approval comment; neither is configured.

Both inactive downstream jobs now explicitly refuse rerun attempts; no new
flags/permissions or active workflow. Root observed fork-main is default;
recheck current default equals exact release SHA at every gate. Workflow diffs
relative to default can require Workflows:write, which GITHUB_TOKEN cannot
receive. Keep narrow existing token design, never bypass denied access or
broaden credentials without separate approval and demonstrated need.

Operational sequence requires separate approval for original receipt producer
job permissions and workflow activation, then one valid new version-only
release commit, exact successful original CI/build/attest/publish, exact signed
served baseline receipt and original attested TAR bytes independently verified.
Do not fabricate historical .118 receipt, rebuild or re-sign TAR, change Pages
or automatically rollback. Owner approves exact canonical receipt digest for
one downstream run and limited window only, after independently verifying scope
and observable writer inventory. Hard exclusive gate is not relaxed by current
candidate. In a later separately approved implementation, reobserve authority
and state before each max-three release mutation: create exact draft, upload
original TAR, publish exact ID. Before upload require terminal draft-inclusive
census with exact empty draft. Before publish require same draft/asset IDs,
terminal census and actual downloaded bytes matching original TAR digest/size.
After publish require exact immutable release, exact tag commit, matching
census, same asset ID and downloaded bytes twice. Existing exact immutable
release returns read-only zero-write result. Any mismatch, ambiguous ACK or
expired authorization HOLD; no auto-retry/recreate/overwrite/delete/rollback.
If Pages succeeds but receipt fails, stop and reconcile; no repeated deploy.

Rerun Linux Node24: `node --test test/release-github-releases.test.js`.
Existing 4096 admission worlds FP/FN0 and 45 source +22 workflow mutants;
new actual fake REST executor positive, read-only exact replay, 74 independent
negative controls, one concurrent reservation, all three uncertain mutation
ACKs and late expiry/source/competitor refusals, five actual executor and
three actual approval-source mutants. Same-length changed draft bytes
refuse before PATCH; omission mutation permits fake PATCH and final verification
still fails, distinguishing prepublish safety from postpublish readback.
Synthetic positive executes exactly 60 approval GETs; no global wire limit
claimed. Hosted approval API behavior and live authority/worker identity are
unverified; native Windows/full formal NOT RUN on this candidate. Prior formal
registry refusal not retried. No provider calls or real release writes.

Official refs: [release API](https://docs.github.com/en/rest/releases/releases),
[immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases),
[tag rules](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets),
[approval history](https://docs.github.com/en/rest/actions/workflow-runs#get-the-review-history-for-a-workflow-run),
[environment protection](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments),
[reruns](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs),
[workflow_run](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run),
[create reference](https://docs.github.com/en/rest/git/refs#create-a-reference).

## V5 Windows CI portability correction

Hosted Windows CI on PR #114 HEAD
`440011c597dbd8ec38ad9f80798fd25cbe49d97e`, run 52654461676/job
162947409386, reported three checker failures: source mutation anchor
with CRLF, inactive workflow static text comparison with CRLF, and
`resource` module absent on Windows. V5 changes checker source-text
normalization only (`CRLF -> LF`, not lone CR, spaces, actual artifact
bytes/digest or verifier input). All 19 policy actual mutant anchor
counts are independently checked after CRLF conversion; static original
workflow reconstruction is checked for mixed line endings plus actual
semantic and trailing-space negative controls. The real hosted receipt
verifier lazily requires POSIX `resource` inside its fixed invoker. V6
independent review identified that V5 main still accessed request paths and
bytes before the invoker. V6 uses the same limiter guard in main immediately
after the hosted context check, before any request/transport path, file, token
or subprocess access, and repeats it inside the invoker. Existing RLIMIT_FSIZE
and preexec bounds unchanged. Three literal valid-context entry negatives
(non-POSIX, missing resource, missing limiter), a positive synthetic path-seam
control and an actual entry-guard omission mutation verify this ordering; no
actual gh execution. V5 native receipts below are historical, not V6 hosted proof.
Portable synthetic ZIP/certificate parsing is not a hosted gh execution.

Native Windows source-only 24-file verified CRLF synthetic witness,
archive SHA-256
`4afe728d3e6c70e3fbca3a0d667a8418fcee7eb039b7a99ebc8529ad952f64ed`,
Node 26.13.0/Python 3.12.0: all formerly failing checkers exit0:
`node verification/release-github-releases/check-policy.mjs`,
`node verification/release-github-releases/check-receipt-run.mjs`,
`python -B verification/release-github-releases/check-receipt-transport.py`
and corresponding `python -O -B` (byte-identical receipts).
Local native Node26 is not hosted Node24 acceptance. Linux Node24.24.0,
Python3.12.16 exact LF and actual separately materialized CRLF witness
also passed all four commands. 4096 original admission worlds FP/FN0,
all 19 actual policy mutants, two receipt-run mutants, five CRLF controls,
three transport mutants and 18 negative transport cases including two
unsupported-limiter controls. Normal/-O receipt parity retained.
Full formal denial not retried; exact hosted V5 CI and actual hosted
receipt/gh/Pages/release remain NOT RUN. No active workflow, version,
production, remote or original Windows checkout change.

## V4 prepare-entry guard correction

Independent V3 review found that invalid hosted context could reach source,
REST and receipt adapters before the later prepareObservation validation.
The actual runPrepare entry now invokes validateHostedContext(env, 'prepare')
before all source reads, reader factory construction, verifier construction
or receipt resolution; CLI still uses fixed defaults. Local synthetic
dependency seams are not workflow inputs. The checker exercises 12 invalid
contexts (repository, numeric repo ID, event, ref, attempt, runner, workflow,
job, activation, run ID, source SHA and token): all six independent source/
factory/REST/receipt/verifier/bridge counters remain zero. A legitimate
synthetic context reaches all six before its intentional sentinel, and the
actual source mutant omitting the early guard reaches them with the wrong
repository. Zero bounded FP/FN; no real calls or credentials. V3 archive
and current active release workflow remain untouched; exclusive writer and
hosted receipt acceptance remain HOLD, full formal denial not retried.

## Receipt phase (inactive candidate; current result, supersedes V2 HOLD details)

V2 source snapshot remains frozen at tree
`784ca30ea4188affb8d0489f7f8fc9a8d909a936`. This separate phase implements
a receipt producer, receipt-only official attestation verifier, and
independent original run/attachment read and handoff adapter. The actual
original workflow and application TAR verifier are byte-identical. The two
alternate workflow files remain outside `.github/workflows`. Real hosted
GitHub attestation/transport, permissions and provider behavior are NOT RUN.

- `original-release-with-receipt.staged.yml`: exact original current
  workflow except job-wide `attestations: write` (includes read) and
  `id-token: write` in publish, plus three receipt-only steps after the
  previously verified publisher command. These are job-wide permission
  increases, not step-scoped protections; separately review/approve.
  No Cloudflare token is passed to receipt steps; no existing deploy command
  changes and no new attestation of the original TAR. The separate JSON
  is constructed only after original publisher step success, exact protected
  source/run/attempt, original immutable artifact identity and REST job
  observation. Pinned existing attest/upload actions apply only to JSON.
- New receipt failure after Pages succeeds can make the overall original run
  fail; this is a HOLD for GitHub Releases, not evidence that Pages failed.
  Never blindly retry or roll back Pages because receipt creation, signing or
  upload failed; reconcile independently. Existing 15-minute publish job
  timeout is unchanged and adequacy for added steps is NOT RUN.
- Independent reader requires exactly two artifacts, original and receipt,
  complete distinct IDs and exact run/source/digests/sizes, no expired or
  duplicate/extra items, exact successful 3-job census and four named
  publisher/receipt steps, stable re-read. Only after validating the full
  census does the existing single-original-artifact verifier receive a
  projection of the one original artifact. Original integrity checks are
  unchanged. Retention 1 day and provider deletion/expiry are not permanent
  durability guarantees; missing attachment or attestation HOLDs.
- `verify-receipt-transport.py` checks ZIP digest/size, exactly one bounded
  regular JSON file, pinned `gh 2.108.0` executable, exact receipt-only argv,
  verified subject digest, original protected repository/source/signer
  workflow/ref/run/attempt/cert/hosted runner. CLI's attestation evidence
  does not cryptographically prove job ID. Signed receipt stated job IDs are
  compared against independent REST observations. No raw credential logging.
  This is a separate verifier because existing pinned TAR verifier rejects
  non-TAR subjects.
- `release-github-release-with-receipt.staged.yml` selects exact receipt
  attachment ID independently in prepare and publish, uses pinned
  download-artifact with skip-decompress+digest-mismatch error, then rechecks
  authenticated receipt ID, transport and receipt digest, original inner TAR
  subject digest, and version planner/dual CI. Explicit map fixes former
  hyphenated GITHUB_OUTPUT versus underscore downstream alias mismatch.
  Existing V2 generated staged workflow is retained unchanged for historical
  proof; it is not the receipt-aware candidate.
- The staged real writer now refuses `EXCLUSIVE_WRITER_UNVERIFIED` even
  after receipt/subject verification. Complete exclusive-writer authority
  and real provider census/conditional behavior remain separate prerequisites.
  No tag, release, credential, API paid call, workflow installation or flag
  activation. Historical 0.14.118 receipt existence is not inferred;
  only future actual authenticated receipts may be used, never fabricated.

Official references: [artifact attestations](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations),
[workflow permissions](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax),
[immutable artifact versions and retention](https://docs.github.com/en/actions/tutorials/store-and-share-data).

Focused verification `node --test test/release-github-releases.test.js`:
9/9 exit0; retained original 4096 bounded admission worlds FP/FN0,
38 prior source mutants + 5 new actual producer/transport mutants,
22 workflow controls; new actual producer, reader and original-artifact
projection positives, 18 reason negatives; exact receipt ZIP/certificate
parser 1 positive, 16 negatives, 3 mutants, normal/-O byte-identical.
Exact inactive original workflow delta, explicit handoff aliases and
3 pinned exact-ID download steps checked. All provider calls modeled only.
The prior full 356/356 result remains V1 historical; full formal denied
registry scope and not retried.

Separate approval required for: original job-wide permission change and
receipt step addition/source review; actual free hosted synthetic isolated
acceptance of receipt production/download/attestation, workflow/lane
permissions, exact source and observed provider metadata; exclusive writer
policy; then activation and one real release by dedicated version-only
commit after all existing gates. No production deployment change inherent
to this source-only receipt phase.

## Current correction and activation HOLD (supersedes baseline descriptions below)

The former nearest version allocation is **not** publication evidence. The
staged default now walks bounded first-parent version allocations and reads
complete exact original-workflow run and job records. A definitive failed
publish is skipped; missing/incomplete/duplicate/unknown attempts, identity
mismatch, nonterminal states and census changes stop with HOLD. A complete
successful build/attest/publish receipt identifies the latest historical
successful original workflow, not the actual served Pages baseline. Rollback
or uncertain failed publication may change what was served; only original
durable served-baseline evidence can resolve that distinction. The staged
real prepare entry point refuses `SERVED_BASELINE_UNVERIFIED`; no hosted
activation authorized. Injected synthetic prepare witnesses below remain
tests, not production authority. Historic receipts and original artifact bytes
are unchanged.

`served-baseline-receipt.mjs` defines an offline strict canonical receipt
contract, requiring a *separate trusted attestation verifier observation*,
not a receipt self-claim or raw Boolean. The mock proof accepts an older
actual served baseline while rejecting source/run/attempt/build/publish job,
artifact/transport/subject, origin, signer digest/ref, repository, runner,
noncanonical JSON, duplicate keys, oversized and unverified evidence. It
does not implement signing, actual attestation verification, download,
or production integration. The existing version planner must still prove
baseline first-parent ancestry and exact version after such verification.
No historical run can be assigned a receipt that was never retained.

### Proposed future durable receipt (separate owner approval required)

1. The existing original build/publish workflow remains authoritative. After
   verified original publication, construct canonical bounded
   `served-baseline-receipt.json` from exact prior served baseline output that
   the original publisher validated, source/tree/version, current run/attempt,
   exact build and publish job IDs, original immutable artifact ID and
   transport/subject digests. Source values must come from trusted workflow
   output and exact independently observed GitHub identities, not mutable
   user input. This receipt must only exist for successful original publish;
   no retrospective manufacture.
2. Retain receipt as separate immutable attachment and independently attest
   its exact bytes from the reviewed original workflow/ref with pinned
   official action/verifier and minimal separately approved permissions.
   Never rebuild, alter or re-sign the application's existing
   `manga-static.tar`. A new attachment implies adjusting existing exact
   single-artifact observation only in separately reviewed staged source to
   permit exactly the one original transport plus the one receipt, never
   extra assets; original subject byte identity and attestation gates remain.
   The exact provider support for run/subject authentication and artifact
   immutability must be verified before activation. A job ID remains REST
   correlation unless an independently authenticated job claim is available.
3. Both downstream prepare and publish independently re-observe the original
   exact successful run and attachment, authenticate pinned attestation,
   validate the canonical contract against exact source/transport/subject,
   and pass the verified served baseline to the existing planner. Recheck
   exact receipt identity/digest through the handoff. Any absent, stale,
   incomplete, mismatched or unauthenticated receipt HOLD. The historical
   success observer remains useful as independent context, not proof of
   served state; receipt may legitimately name an older successful baseline.
4. Requires explicit owner approval for original workflow source/permissions,
   receipt attachment/attestation, exact staged read adapter and real isolated
   synthetic hosted acceptance before enabling the GitHub Releases workflow
   or creating any release/tag. Existing Cloudflare/Pages deployment settings
   and original application artifact unchanged. No provider/production test
   or new workflow activation was performed.

### Attestation evidence schema correction

`verified-attested-subject-v2` distinguishes the top-level
`observedSignerJobId` from cryptographic `attestation` fields. The Python
bridge accepts it as a separate correlation value from the existing REST job
observation; changing that supplied ID cannot alter authenticated attestation
facts. The composition boundary compares the correlation to the independently
observed exact original-run job ID and rejects a mismatch before policy
admission. Policy also rejects a forged signer job field inside the
attestation object. The signed application subject, existing original
workflow/attestation and artifact remain unchanged. The future baseline
receipt contract similarly correlates signed stated build/publish IDs with
independent REST observations; it does not claim the authenticating signer
actually ran inside a particular job unless independently verified.

The focused corrected wrapper passed 7/7. The independent original 4096
world admission model remains unchanged (FP/FN zero); two additional signer
correlation negative reason controls and two actual guard omission mutants
passed (36 policy negative controls, 19 policy mutants, 12 bridge negatives).
A synthetic Python second valid supplied REST ID yields identical
cryptographic attestation facts, and normal/-O receipts are byte-identical.
Full 356/356 result refers to the prior staged version; this narrow revision
reran only the targeted wrapper. Full formal remains blocked; no registry
retry. No actual hosted/production acceptance.

### Source-only cloud verification receipt

Exact public fork-main clone baseline
`95d88a5aa15b357d1a6cb23a2ce6ee750fe5f68d`; 19 explicitly allowed readable
staged source/test/doc/package files copied from Windows into disposable
cloud tree. Not a native exact Windows checkout, no original write/reset.
Node 24.24.0 / Python 3.12.16. Original wrapper 6/6, corrected wrapper 7/7;
4096 admission worlds, zero bounded FP/FN, 30 historical + 8 new actual source
mutants killed, 22 workflow mutations rejected. Historical observer two
positive controls, nine negatives, three new mutants; actual default two
served-baseline HOLD controls (including intervening failed publish).
Receipt contract one positive rollback-older fixture, 31 negative controls,
three actual source mutants, bounded FP/FN zero. Normal/-O original Python
bridge receipts byte-identical in wrapper. Full `node --test` (exact npm test
script) passed **356/356**, exit 0. Reproducible targeted command
`node --test test/release-github-releases.test.js`. Full
`npm run verify:formal` **BLOCKED / no result**: approval system reported
that attempted execution would contact registry.npmjs.org contrary to offline
scope, no retry or bypass. Actual hosted, provider and native Windows clean
checkout checks remain NOT RUN; no production activation or remote mutation.

## Intended routine flow (future, conditional on missing receipt and writer gates)

1. An existing protected `fork-main` push of an exact
   `chore(release): bump version to X.Y.Z` commit runs the existing
   `.github/workflows/release-attestation.yml` workflow. Its `build` job builds
   and retains the single `manga-static.tar` subject; its `attest` job attests
   that exact inner TAR; its `publish` job must also complete successfully
   (the artifact-first Pages deployment remains authoritative). Both main CI
   lanes (Ubuntu and Windows) must already have succeeded on that exact commit.
2. After that existing release workflow run completes successfully, the staged
   `release-github-release.yml` workflow (a `workflow_run` listener) runs a
   read-only `prepare` job. `prepare` independently reuses the existing release
   planner qualification, dual exact push-CI checks, protected-branch check and
   original run/artifact binding. Because the existing Pages publisher has
   already completed, the post-publish public origin cannot reconstruct the
   actual previously served source. The historical successful original workflow
   observer is context only; prepare must obtain an authenticated original-run
   served-baseline receipt and re-verify it through the existing planner.
   Until this separate adapter exists, the real prepare entry point HOLDs.
3. The separate `publish` job is restricted to the
   `manga-release-github-releases` environment and is the only job with
   `contents: write`. It downloads the exact same-run artifact without
   extraction, independently repeats all source/version/baseline/CI/run/artifact
   observations and verifies the handoff. It reuses the existing deterministic
   ZIP/canonical-TAR/source-inventory inspection and official pinned
   `gh attestation verify` boundary. No application build, `npm ci`, candidate
   execution or new attestation occurs.
4. The release transaction first observes the exact tag, release-by-tag and a
   complete bounded release census. If one exact published release already
   exists, it is re-verified and returned as `already-published-verified` with
   zero writes. If nothing exists, it creates one disabled visibility draft at
   the exact source SHA, uploads the exact attested `manga-static.tar`, verifies
   the draft and its single asset digest, publishes the release once, then
   re-observes tag ref, release record, asset metadata and downloaded asset
   bytes.
5. Any mismatch, unknown response, partial state, stale observation, failed
   write, concurrent change or unexpected condition returns `HOLD` with a fixed
   bounded reason and nonzero exit. The adapter never retries, deletes,
   overwrites, force-updates or rolls back a GitHub release/tag.

## Exact release contract

For an exact version-only commit with source SHA `S`, tree `T`, version `V`,
actual served baseline from the authenticated original-run receipt,
qualified against the existing first-parent planner ledger, Ubuntu CI
`run/attempt/job` and Windows CI `run/attempt/job`:

- **Tag:** `vV` (exactly one leading `v`, no suffix), created by GitHub at the
  exact commit `S`; the published tag ref must be a commit ref with
  `object.sha === S`. A tag that already exists elsewhere fails closed.
- **Release name:** `Manga Translator V`.
- **Asset:** exactly one asset named `manga-static.tar`, byte-for-byte the
  existing attested inner TAR. No rebuild, no checksum sidecar, no extra asset.
- **Asset digest/size:** GitHub's asset `digest` metadata must be
  `sha256:<subject SHA-256>` and `size` must equal the exact TAR byte length.
  The adapter also downloads the published asset through the fixed API redirect
  and independently checks its bytes, size and SHA-256 against the attested
  subject.
- **Baseline semantics:** `S0`/`V0` must come from an authenticated original-run
  receipt of the actual prior Pages-served source validated by the original
  publisher, then re-qualified against the exact first-parent planner ledger.
  The nearest allocated version and latest historical successful release
  workflow are distinct historical observations; neither proves served state
  after rollback or failed publication. GitHub REST does not expose original
  job outputs, so no past missing receipt can be reconstructed; HOLD.
- **Deterministic body:**

  ```text
  Manga Translator V

  Version: V
  Release commit SHA: S
  Source tree SHA: T
  Ubuntu CI: run <id>, attempt 1, job <id>
  Windows CI: run <id>, attempt 1, job <id>
  Release workflow run: <id>, attempt 1
  Build job: <id>
  Attest job: <id>
  Attested artifact ID: <id>
  Artifact transport SHA-256: <64 hex>
  Attested subject SHA-256: <64 hex>
  Attested subject: manga-static.tar (<bytes> bytes)
  Baseline commit SHA: <S0>
  Baseline version: V0
  ```

  No generated release notes, prerelease flag, extra text or user-controlled
  input is accepted.
- **Required evidence before any write:** repository identity
  `1469579118` / `altsun/manga-translator` / public; protected `fork-main` push
  event attempt 1; exact version-only subject and committed version files;
  authenticated original served-baseline receipt and existing first-parent
  planner ledger qualification with that exact baseline;
  successful Ubuntu and Windows latest push CI with distinct exact run/job
  identities; completed successful original release workflow run with exact
  successful build/attest/publish job census; exact single artifact ID, name,
  size and transport digest; exact source inventory/canonical TAR/subject
  digest and official attestation binding source, tree, ref, workflow, hosted
  runner, issuer, predicate and original run ID; exact signer job separately
  correlated through the independent REST census, not cryptographically bound
  by the current attestation verifier.

## Fail-closed, idempotency and concurrency

The pure policy and one-shot transaction are in `policy.mjs`; the fixed REST
adapter is in `github-release-adapter.mjs`:

- **Absent state:** only `tag absent`, `release-by-tag absent` and a complete
  census with no matching release/draft enters the write path. A draft-only
  census entry, tag-only, release-only, duplicate or incomplete census is a
  `HOLD`.
- **Existing exact state:** requires exact tag commit, published non-prerelease
  release with exact name/body/target commit and exactly one exact asset whose
  metadata and downloaded bytes match. A second observation must still agree.
  No writes occur. Any mismatch is a `HOLD`.
- **One publication:** transaction operation order is fixed as
  `createDraft` -> `uploadAsset` -> `publish`. A fault at any phase stops
  immediately; later writes are never attempted. There is no retry path,
  timeout retry, delete path, update path or automatic rollback. An unknown
  create/upload/publish result leaves whatever partial state exists and stops;
  the next invocation refuses ambiguous state until an owner explicitly
  reconciles it outside this implementation.
- **Concurrency:** the workflow has a fixed non-cancelling concurrency group
  `manga-github-release`; the transaction claims one adapter attempt with a
  `WeakSet` after the first observation and rechecks before the first write.
  The GitHub API has no atomic compare-and-swap for release creation/tag
  creation, so exclusive writer remains an operational requirement. Two
  simultaneous invocations against one adapter produce exactly one publication
  sequence and one refusal (covered by tests). A competing external actor can
  still create state between observations; the provider's uniqueness/error
  response is treated as HOLD and is never retried.
- **Bounded diagnostics:** errors include only fixed phase/category/reason
  codes. Raw provider responses, HTTP bodies, headers, URLs with secrets,
  subprocess stderr, environment values and credentials are never emitted
  through the transaction result; every CLI catch emits only a fixed
  `PUBLISH_ENTRY`/`PREPARE_ENTRY` phase and fixed reason code, never raw error
  text, provider output, paths, tokens or environment.
- **Assumption to review live:** the complete release census assumes the
  authenticated write token can see draft releases in the releases list; a
  hidden draft could otherwise make an abandoned partial draft look absent.
  This is documented as a live acceptance blocker, not proven by offline
  fixtures.

## Reuse map and files

Added under `verification/release-github-releases/`:

| File | Purpose |
| --- | --- |
| `baseline.mjs` | Bounded first-parent allocation history and complete fixed REST observations of historical successful original workflow; not served-baseline proof. Offline tests use mocks. |
| `policy.mjs` | Pure admission, deterministic release metadata, release-state classification, one-shot idempotent transaction and bounded holds. |
| `github-release-adapter.mjs` | Fixed `api.github.com`/`uploads.github.com` REST adapter: exact hosts/paths/methods, no redirects for API calls, bounded JSON/binary reads, separate token-free signed asset download, no candidate code. |
| `source-run.mjs` | Reuses existing `observeBuildArtifact` against the completed original release run after exact three-job census validation. |
| `hosted-lib.mjs` | Hosted context validation, clean exact checkout check, reuse of existing qualification/CI/original-run observations and handoff verification. |
| `prepare-github-release.mjs` | Read-only prepare job entrypoint. |
| `publish-github-release.mjs` | Final verify-and-publish entrypoint; metadata-only, no build/sign. |
| `verify-attested-subject.py` | Reuses existing `prior-baseline.py`, `inspect-subject.py`, `prepare-runtime.py` pinned `gh` invoker and official attestation verifier; returns normalized receipt and writes the verified subject to private scratch only after verification. |
| `generate-workflow.mjs` / `release-github-release.yml` | Deterministic staged workflow candidate outside `.github/workflows`. |
| `check-policy.mjs`, `check-adapter.mjs`, `check-baseline.mjs`, `check-workflow.mjs`, `check-attested-subject.py` | Offline formal verification, oracle, controls, fixtures and mutations. |

Reused unchanged existing automation includes:
`scripts/prepare-release.mjs` (via existing qualification),
  `verification/release-auto-publisher/controller.mjs`
  (`qualifyAutomaticBuild`), `release-attestation-workflow/candidate-qualification.mjs`,
  `release-attestation-workflow/signer-ci-binding.mjs` (`recheckSignerCi`),
`release-attestation-workflow/live-artifact-binding.mjs`
(`observeBuildArtifact`), `release-attestation-workflow/official-github-read.mjs`
(fixed GitHub read), `release-auto-publisher/install-gh.py` (pinned gh archive
and binary SHA-256), `release-auto-publisher/prior-baseline.py` (literal
historic source inventory and exact attestation verifier),
`release-auto-publisher/inspect-subject.py`, and
`release-attestation-workflow/pack.py`.

No existing application source, version fields, active workflow, Cloudflare
configuration, ruleset, or Agent Ops file is changed. `package.json` only adds
the new offline Node checks to `verify:formal`; its version fields are
untouched. `docs/release-version.md` gains only a documentation pointer.

## Least privilege and pinned dependencies

Staged workflow policy:

- Trigger: only `workflow_run` completed for the exact existing workflow name
  `Release artifact provenance (automatic candidate)`, branch `fork-main`;
  `github.repository_id == '1469579118'`, public repository, original event
  `push`, original `head_branch` `fork-main`, original `head_repository.id`
  exact, original path `.github/workflows/release-attestation.yml`, original
  `run_attempt == 1`, original `conclusion == 'success'`, repository variable
  `MANGA_RELEASE_GITHUB_RELEASE_ENABLED == 'true'`. No `push`,
  `pull_request`, `workflow_dispatch`, schedule or arbitrary input trigger.
- Top-level `permissions: contents: read`.
- `prepare`: `contents: read`, `actions: read` only; no write permission, no
  token for gh, no artifact upload.
- `publish`: `contents: write`, `actions: read`, `attestations: read` only;
  environment `manga-release-github-releases`; no secrets, no `id-token`, no
  Cloudflare token/API, no package install or application build. The automatic
  `github.token` is passed only to the pinned artifact-download action (needed
  to fetch the exact original-run artifact with `run-id`) and the final
  verification/publish step via env; checkout uses
  `persist-credentials: false`; setup-node disables cache; artifact download
  uses exact `artifact-ids`, `run-id`, `skip-decompress: true` and
  `digest-mismatch: error`. (As with any GitHub job, the checkout action itself
  is a pinned trusted action in the write-permission job; the job executes only
  exact protected commit code and pinned actions, and no PR/fork code.)
- Exactly these action pins are used:
  `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1`,
  `actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38`,
  `actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333`.
- `gh` is installed credential-free with the existing pinned installer
  (`gh 2.108.0` archive SHA-256 `09e70fd9...`, binary SHA-256
  `2b97bfda...`) and its binary digest is rechecked before attestation
  verification. The fixed adapter accepts only exact repository release/tag
  hosts and paths with `credentials: 'omit'`, bounded responses, no API
  redirects, and a token-free GET for the validated signed asset download host.
- No secret, Cloudflare credential or environment secret is required. The
  environment is intended to have no secrets.

## One-time activation runbook (not performed here)

Do not activate from this local patch. Future owner-approved activation needs
all of the following separately:

1. **Prerequisite evidence:** confirm the existing protected artifact-first
   workflow (`release-attestation.yml`) is configured as approved and its exact
   `fork-main` version-only push run completes successfully with successful
   `build`, `attest` and `publish` jobs, both main CI lanes passing and one
   retained `release-attestation-subject` artifact. Because this staged
   publisher waits for a successful original release workflow run, an existing
   Pages publisher failure, skipped publish job or disabled production
   environment blocks GitHub Releases too (fail-closed); resolve that with
   separate owner authorization rather than bypassing it or rebuilding.
2. **One-time environment:** create/verify GitHub environment
   `manga-release-github-releases`, restricted to branch `fork-main`, no tag
   deployments, no PR credential access, and no secrets. Set its environment
   variable `MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED=true`. Confirm the
   environment has no required-reviewer bypass or unexpected secret.
3. **Repository flag:** only after review, set repository variable
   `MANGA_RELEASE_GITHUB_RELEASE_ENABLED=true`. Until then the staged job
   condition is false and no release mutation is possible.
4. **Install staged workflow:** a separate reviewed change copies the generated
   `release-github-release.yml` into
   `.github/workflows/release-github-release.yml` (the fixed
   `GITHUB_WORKFLOW_REF` check expects that exact path) and records exact-HEAD
   independent review, CI, environment verification and owner approval. Do not
   rename it without updating and re-verifying `hosted-lib.mjs`.
5. **Pre-activation checks:** run the offline checks below on the exact final
   commit, compare `generate-workflow.mjs --check`, confirm no application
   version change and no branch/ruleset/Cloudflare change. The first hosted
   release remains a separate owner acceptance; its actual tag/asset/body and
   environment protection are **NOT RUN** by this local patch.
6. **Do not** create a routine per-release manual environment approval; the
   dedicated reviewed version-only release commit is the routine intent, while
   automatic publication remains disabled until the above flags/environment are
   independently approved.

### Exact acceptance checklist (all boxes separate and currently NOT satisfied live)

1. **Offline evidence on exact reviewed tree:** run the offline commands
   under [Offline verification](#offline-verification) in normal and Python
   `-O` mode on the exact reviewed source tree; confirm `0` surviving mutants,
   zero oracle false positives/negatives, `generate-workflow.mjs --check`,
   `check-baseline.mjs` real-Git positive/negative controls, and byte-identical
   Python receipts. Record exact tool versions, exit codes, results and limits.
2. **Owner and independent review:** exact-HEAD independent L4 review
   (currently unavailable; do not self-review or claim review was performed),
   owner approval of this staged fileset, the baseline derivation semantics,
   rollout and rollback plan, and confirmation that the staged workflow remains
   outside `.github/workflows` until activation. Existing shared-rule checks
   and provenance requirements remain separate; an unrelated agent-ops branch
   or its unrun provenance positive fixture cannot count as manga review or
   provenance evidence.
3. **Prerequisite artifact-first run:** confirm the existing
   `release-attestation.yml` is configured as approved, protected `fork-main`
   push attempt 1 succeeds in both main CI lanes, and its original run has
   exact successful `build`, `attest` and `publish` jobs, one retained
   `release-attestation-subject` artifact, exact transport/subject/attestation
   evidence and Pages publication success. Failure, skipped or incomplete
   producer jobs keep GitHub Releases blocked.
4. **One-time environment and flags:** environment
   `manga-release-github-releases` exists restricted to `fork-main`, no tags/PR
   credential access, no unexpected secrets or reviewer bypass, environment
   variable `MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED=true`; repository
   variable `MANGA_RELEASE_GITHUB_RELEASE_ENABLED` remains unset/false until
   the separately reviewed activation change installs the exact generated
   workflow at `.github/workflows/release-github-release.yml`.
5. **Activation review:** compare the installed workflow byte-for-byte with
   `generate-workflow.mjs --check`, confirm no application/version/Cloudflare/
   ruleset change, confirm no manual dispatch or PR trigger, confirm
   `manga-release-github-releases` protection and the exact repository flag
   value, and record the exact activation commit/PR and independent review.
6. **First hosted release acceptance (owner-authorized, not run here):**
   after a new reviewed version-only `fork-main` commit triggers the existing
   release workflow, verify the staged run sees exact source/tree/version,
   independently authenticated original served-baseline receipt, dual CI, original
   run/job/artifact, pinned `gh 2.108.0` attestation verification, and either
   publishes once or verifies an already-published exact release with zero
   writes. Inspect GitHub tag `vV` at `S`, release name/body exactness, single
   `manga-static.tar` asset digest/size and downloaded SHA-256, no draft/extra
   asset, environment/run logs without raw provider/credential/path leakage,
   and record the actual release URL/IDs. Re-observe canonical Pages artifact
   unchanged separately; GitHub Releases does not replace it.
7. **Activation HOLD:** actual authenticated original served-baseline receipt
   adapter is not installed; no historical inference/owner exception can turn
   allocation or historical workflow success into served evidence. Complete
   census and exclusive writer authority must be verified separately before
   any live write. No workflow activation until these gates pass.

### Safe rollback and reconciliation plan

- **Before activation (current state):** no live state, tag, release,
  environment, variable, Cloudflare or production change exists from this
  patch. Keep `.github/workflows/release-github-release.yml` absent and keep
  both release flags unset/false. Removing or amending this local patch
  requires no production rollback; unrelated repository changes remain
  untouched.
- **To stop future publication after activation:** set repository variable
  `MANGA_RELEASE_GITHUB_RELEASE_ENABLED=false` (or remove it) and the
  environment production flag false through the separately approved owner
  process; keep the existing artifact-first Pages workflow/deployment as the
  release source of truth. Do not alter versions to bypass a refusal.
- **Workflow disablement:** a later separately reviewed owner-approved change
  may remove `.github/workflows/release-github-release.yml`; the implementation
  itself never deletes releases/tags and never force-updates refs.
- **After a HOLD or partial transaction:** do not blindly rerun, delete,
  recreate, edit or force-update a tag/release/asset. Stop writers, record
  exact tag/draft/release/asset/run/CI/transport/subject identities and the
  bounded HOLD phase/reason, keep Pages production unchanged, and obtain
  explicit owner authorization for any manual reconciliation. A partial draft
  or tag-only state remains HOLD until reconciled outside this implementation.
- **If an exact release was already published:** `executeGithubRelease`
  re-verifies it with zero writes when invoked through the tested boundary;
  hosted workflow rerun attempt constraints remain fail-closed. Do not use
  manual API writes to bypass reviewed checks.

### HOLD and manual reconciliation

Any HOLD leaves state untouched and requires an owner decision outside the
publisher. Never rerun the same workflow blindly, delete/recreate a tag or
release, force-update refs, overwrite an asset, change a version to get past a
refusal, or bypass an environment/ruleset protection. Inspect the exact tag,
draft/published release, asset ID/digest/bytes, original run and CI evidence,
record the finding, and authorize any corrective action separately.

## Offline verification

Run from the repository root (all fixtures are synthetic; no network, real
credential, real tag, release, Cloudflare, production data or paid API):

```sh
node verification/release-github-releases/generate-workflow.mjs --check
node verification/release-github-releases/check-policy.mjs
node verification/release-github-releases/check-adapter.mjs
node verification/release-github-releases/check-baseline.mjs
node verification/release-github-releases/check-workflow.mjs
python -B verification/release-github-releases/check-attested-subject.py
python -B -O verification/release-github-releases/check-attested-subject.py
node test/release-github-releases.test.js
```

`node --test test/release-github-releases.test.js` is the normal CI wrapper
form. The two Python commands must print byte-identical JSON receipts. In a
confined environment where the Node test runner cannot spawn its child process,
run the checkers directly as above; report that limitation rather than treating
a skipped/failed spawn as PASS.

### Local observed evidence

On local Node `v24.22.1`, Python `3.12.0`, Git `2.45.2.windows.1` on Windows,
the direct checks above produced:

- Policy: **4,096** admission worlds, **1 accepted / 4,095 refused**, false
  positives **0**, false negatives **0**; **34** negative controls, **3**
  positive controls, **14** transaction/fault cases; **17/17** policy source
  mutants killed, **0 surviving**.
- Fixed adapter: **2** positive transaction/idempotency runs with synthetic
  REST server, **16** transport/credential/bounds controls, secret-leak control
  passed; **4/4** adapter source mutants killed, **0 surviving**.
- Previous-release baseline (`check-baseline.mjs`): **1** real disposable-Git
  positive baseline and **1** default-`prepareObservation` integration positive
  with global `fetch` forbidden, **8** negative controls (wrong subject,
  bundled change, version jump, inconsistent version fields, no previous
  release, HEAD/source mismatch, invalid input, and prepare failure mapping);
  **4/4** baseline source mutants killed, **0 surviving**.
- Staged workflow/handoff/original-run: exact generated YAML, **22** workflow
  mutations rejected, **2** prepare positive observations, **11** prepare
  negatives, **11** bridge-composition negatives, **11** original-run controls
  (including skipped original `publish` rejection), **5** exact pinned action
  references.
- Attested-subject Python bridge: **1** positive exact subject/attestation
  verification, **17** negative controls (including wrong digests, source/tree,
  version, run, transport layout, committed bytes, self-hosted runner, wrong
  signer workflow/digest/ref/repository, noncanonical TAR, missing member and
  existing subject destination); **5/5** bridge source mutants killed, **0
  surviving**; normal and `-O` receipts byte-identical; all checker checks use
  explicit `need()` failures rather than removable `assert` statements.
- Full repository `npm test`, hosted Ubuntu/Windows CI, real `gh attestation
  verify`, real Git source inventory, real GitHub API/tag/release/asset writes,
  environment protection observation, independent exact-HEAD review and owner
  acceptance are **NOT RUN** here. No production or Cloudflare request was
  made.
- Confined-sandbox limits: `node --test test/release-github-releases.test.js`
  cannot spawn its child through the Windows sandbox (`spawn EPERM`), while
  direct `node test/release-github-releases.test.js` passes **6/6**; Python
  normal/`-O` receipts are byte-identical (SHA-256
  `33b1516100d7bcc641b1aa041dc333e1da740f042f4d56b97f67de3eea5b98c3`).
  `npm run verify:formal` passes its first Node-runtime check and then stops at
  existing `verification/formal/check-fork-metadata.mjs` because Node child
  `git ls-files` uses a sandbox-blocked pipe (`spawnSync git EPERM`); several
  existing release/preflight/version checks hit the same sandbox spawn-pipe
  boundary. Those are environment NOT RUN/blocked results, not PASS and not
  failures of this patch. Existing relevant tests whose checks do not need
  sandbox-blocked pipes passed directly (for example release-auto workflow,
  publisher, live-publisher, signer-scheduling, reader-identity, transport,
  diagnostics matrix, manual-asset-confirmation and Pages protocol suites).

### Formal specification, oracle and controls

**Formalizable invariants modeled:**

- **I1 (Source/version gate):** a release request is admitted only when the
  exact public repository, protected `fork-main` push attempt 1, exact source
  SHA/tree, exact `chore(release): bump version to V` subject, exact V, valid
  authenticated original served-baseline receipt (not historical allocation or
  post-Pages-publish public origin), version-only first-parent planner
  qualification, exact distinct dual CI receipts and independent CI recheck
  all agree. Real staged prepare HOLDs without the separate receipt adapter.
- **I2 (Artifact/attestation gate):** admitted subject bytes must have the
  exact declared size and SHA-256, canonical/source-inventory flags, and
  attestation bound to exact repository/source/tree/ref/workflow/run/signer
  digest/hosted runner/issuer/predicate/subject. The signer job ID is only a
  separate independently observed REST correlation; it is not certified by
  the current cryptographic verifier.
- **I3 (Release state exclusivity):** only the unique absent state or unique
  exact published state is admissible; tag/release/census disagreement,
  mismatch, duplicates, drafts, incomplete census or wrong asset bytes fail
  closed.
- **I4 (Single-publication transaction):** mutation sequence is exactly the
  literal ordered list `createDraft`, `uploadAsset`, `publish`; existing exact
  publication performs zero writes; any fault/state change stops with no later
  write; no retry/delete/update/rollback operation exists.
- **I5 (Observation/transport boundary):** fixed hosts/paths/methods, exact
  status, no API redirects, bounded bodies, credential only on fixed API calls,
  no credential on signed asset download, fixed bounded diagnostics.

**Independent oracle derivation (not implementation output):** the checkers
define a literal valid fixture and independently written expected metadata
template, body string, release-state examples, literal operation order/prefix
oracle for fault phases, and a stateful synthetic GitHub REST server whose
response/request assertions are written from the documented provider contract.
Expected admission is the truth table “all 12 independent validity predicates
true”; expected writes are the independent prefix of the literal operation
order for each fault location. Python expected TAR/archive/attestation
certificates and literals are constructed in the checker, not taken from
observed bridge output. Baseline expected commit SHAs/versions are the
independently authored commits in disposable real-Git histories, not derived
from the helper's output; the prepare integration forbids network fetch.
Shared assumptions include the fixed repository/source constants, synthetic
SemVer/SHA values and the documented GitHub REST schema; common failure sources
are hosted schema drift, provider permission behavior, real `gh` certificate
output changes, hidden draft visibility, Git history/rollback divergence,
baseline-labelling semantics and fixture schema gaps. These bounded fixtures
are not a proof of GitHub's service, provider atomicity, production
configuration or every possible JSON value.

**Non-vacuity:** witnesses exercise the accepted all-valid world, the absent
publication path reaching all three writes, the exact-existing idempotent path
with zero writes, concurrent claim outcome, and reachable failure paths at each
phase (`observe`, `createDraft`, `uploadAsset`, `observeDraft`, `publish`,
`observe` final) including before/after provider mutation; a valid real-Git
release history and default prepare path; and reachable baseline failure paths
(no previous release, malformed prior commit, HEAD mismatch, network-forbidden
prepare rejection). This proves the guards/antecedents are reachable and the
modeled behavior is meaningful; it does not prove unmodeled external actors are
absent.

**Positive/negative controls:** known-valid inputs/fixtures are accepted and
known-invalid single-field mutations are rejected with the intended fixed code;
a crash, unrelated error or skipped check is not counted as a successful
control. The 4,096-world admission table has zero false positives and zero
false negatives; the 17 bridge negative controls, 34 policy release/input
negatives, 8 baseline negatives and 11 original-run controls cover the listed
boundary families.

**Mutation controls:** actual source text replacements are applied to temporary
copies of `policy.mjs`, `github-release-adapter.mjs`, `baseline.mjs` and
`verify-attested-subject.py`; each mutant is executed against an independent
witness that distinguishes it from the original. All 17 policy, 4 adapter,
4 baseline and 5 Python bridge mutants were killed; **0 surviving**. The 22
staged-workflow static mutations were all rejected. This is bounded mutation
testing of the named guards, not proof that other unmutated lines are correct.

**Limits:** the finite model covers the enumerated predicates and transaction
fault locations, not arbitrary input values or unbounded time; the synthetic
REST server models the fixed API contract, not GitHub's actual service or
authentication; the Python bridge uses real parser/verifier code with synthetic
source/invoker data, not real Git/gh/network; the baseline helper uses real
disposable Git history on the local platform, not a hosted checkout or the
Pages service; no live GitHub release/tag, attestation verification,
environment protection or production state was observed. GitHub REST does not
expose original job outputs, so the previous Pages-served baseline verified by
the original publisher is not independently re-observed after publication;
baseline semantics and rollback/failed-publish divergence remain explicit live
acceptance limits. Offline evidence never authorizes publication, merging,
configuration changes or production deployment.

### Proposed receipt-only installation and owner read-only observation

See [owner-observation.md](owner-observation.md) for the separate local
receipt-only original workflow installation and staged read-only owner
acceptance proposal, its exact baseline, verification, permissions and
approval boundaries. The dormant GitHub Releases writer remains hard HOLD.
Historical inactive receipts above describe their original frozen candidates,
not current hosted acceptance.
