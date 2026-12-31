# Draft-only GitHub Release asset transfer (disconnected L4 prototype)

Baseline: 6d10090990193ba7c846a8fde7657925e2313aab. User intent is to stop
manually transferring release assets, not to silently grant tag creation,
publication, release edits or deployment rights. The existing active Pages
artifact-first flow, immutable releases, version-only commit rules, and
staged publish-github-release.mjs EXCLUSIVE_WRITER_UNVERIFIED hard HOLD are
unchanged. No credential, live provider execution, workflow installation,
settings change, activation, upload, tag, publish, rollback or network call
is performed by this directory.

## Supported native route and remaining hard gates

GitHub has an official [release asset upload endpoint](https://docs.github.com/en/rest/releases/assets)
and [job-scoped GITHUB_TOKEN permissions](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).
An upload uses the existing draft release ID and fixed asset name with
Contents write permission. Contents write applies to the whole repository,
not to a single release object; it is not a provider-enforced one-draft
token. The existing fixed REST adapter already supports exact bytes, HTTP
201, bounded observations and digest readback. Do not replace it with a
third-party action or another credential. Duplicate-name rejection and
uncertain upload failures do not provide atomic compare-and-write.
[Immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)
lock tags/assets after publication; upload must occur while an exact draft
is mutable. Already-published immutable v0.14.119 is not a target: public
release ID 503589588, asset ID 970229885, 1,269,760 bytes, SHA-256
e50c9177b691caa81455edce8a605b69a5545d20e53e385700e6f992ac94a5e2, tag
commit bcbac4650862ab39b94381d4c1464b69995e3118 (observed read-only).

Proposed separately reviewed hosted design, **not installed**:

1. Reuse the staged downstream workflow_run from the exact successful
   protected fork-main release-attestation workflow. The repository default
   branch is fork-main. The upstream build, attest, publish and served
   receipt remain required; exact commit/tree, first-parent release ledger,
   both CI lanes and original run/job/attempt/artifact transport and
   attestation re-observations are mandatory. No rebuild or re-signing.
   A draft-created release event cannot start this workflow: [GitHub event
   documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)
   explicitly excludes draft creation/edit/delete. Do not use published
   events, which are too late for immutable assets, or repeat a previously
   refused dispatch. If the sanctioned workflow_run route is unavailable,
   HOLD; do not switch credential or event routes.
2. Keep preparation read-only (contents/actions/attestations read). Use
   exact existing prepare/subject bridge, validate source/tree/workflow,
   artifact transport and attested TAR bytes, never execute an archive.
   The independently observed existing owner-created draft ID and exact
   protected lightweight tag/source commit must be bound to a short-lived
   approval receipt, with full immutable byte digest, original and downstream
   run/attempt/job, owner, environment and writer identity, operation
   upload-only. No new tag, draft creation or release-publication right.
   A draft targeting only a mutable branch name is conservatively refused;
   exact source SHA and tag commit must both match.
3. Only a separately approved environment-protected final upload job may
   request contents:write (actions:read, attestations:read; no Pages
   credential, package install, id-token write, other write scopes or
   checkout credential persistence). Use the existing pinned workflow
   actions/rest adapter, exact protected run attempt1, fixed one-run
   concurrency, independent authority observation, meaningful one-use
   reservation for repository/draft/tag, and owner approval bound to this
   actual run, job and digest. No live trust bridge or durable CAS exists
   yet. GitHub does not exclude other push-capable release writers; unless
   a supported authoritative exclusion exists, the owner must separately
   accept residual external-writer risk for **this exact release**. Previously
   approved one-off release windows cannot authorize future uploads. No
   provider-enforced sole-writer claim.
4. Read exact draft by ID, tag, all matching release rows and complete asset
   list twice; verify no partial/extra/mismatched file. A byte-verified exact
   already attached asset is read-only success. Before the single upload
   recheck owner scope, reservation and empty draft; use verified unchanged
   TAR bytes. If successful, read back the exact ID/digest/size and
   downloaded bytes twice under same authority. Reject concurrent or
   changing metadata, draft/tag/source identity, partial and ambiguous
   objects and expired/changed approval. 422/502/timeout/HOLD stops without
   retry, asset deletion/replacement, release edit, tag mutation or rollback.
   A recovery/inspection decision must be separately approved. No automatic
   release publication or Pages mutation; owner can later decide publish
   after exact verified asset readback.

## Rerunnable bounded proof

    node verification/release-draft-upload/check.mjs

The controller accepts only injected synthetic observations and validates
the existing exact release policy input. Its offline adapter has no
network transport. The independent literal oracle enumerates 512 binary
worlds over independently specified owner/writer identity, binding, risk,
scope, expiry, tag, census and draft discriminators; only the all-valid tuple
can upload once. Windows and Linux Node24.22.3: FP/FN 0/0, 17 additional
controls (already exact attached, wrong CI/attestation, malformed/partial
draft state, bad scope/claim/approval, before/after concurrent writer,
transient changed readback, duplicate 422, uncertain 502 that actually
attached, repeated invocation) and 11/11 actual controller mutations
rejected. Positive first upload and already attached witness reachability.
A false or absent approval does not constitute authorization. Outputs always
mark syntheticOnly=true, publicationApproved=false, hardExclusive=false.

Limits: fixture trust is injected and process-local; no live authority,
durable reservation, provider atomicity, protected workflow activation,
GitHub token acceptance or hosted readback has been established. The
checked-in release adapter deliberately expects no tag when creating its own
draft; the proposed existing-draft observer must separately verify an
already present lightweight tag before wiring this prototype. Recorded
public .119 evidence is historical immutable release metadata, not a
permission or new upload authorization. On provider denial, stop rather
than retry, use alternate credentials or change workflow settings. Actual
hosted acceptance requires explicit separate authorization and a new
approved release candidate, not rerunning a denied pilot.

## Inactive native wiring V2

The proposal now contains upload-only.staged.yml outside .github/workflows,
with the existing workflow_run source and exact prepare/publish job names
(the latter preserves the existing strict hosted-context and approval job
identity; it performs no publication). The new enable flag is separate,
both jobs preserve all previous gates, and the final job alone requests
contents:write, actions:read, attestations:read with the existing environment.
There is no id-token permission, Pages secret, manual dispatch or alternative
credential. The existing active/staged workflow files themselves remain
unchanged. The actual publish entry's existing read-only qualification and
subject bridge are factored as prepareVerifiedReleaseInput; runPublish still
hard HOLDs before its adapter transaction.

The fixed native REST adapter now has an existing-draft observer bound to
an independently observed existing lightweight tag, exact source/draft ID
and deterministic name/body, complete release/asset census, and byte digest
readback. It uses the existing uploadAsset method, not another provider,
network origin, or writer. The disconnected executable inert integration
adapts this real adapter to the synthetic transaction controller; six native
transport histories exercise the actual fixed POST with exact TAR bytes,
already-attached no-write, 422/502 HOLD, wrong tag and wrong downloaded bytes.
No real provider is contacted.

The canonical upload-only manifest requires exact origination, artifact,
both CI lanes, served receipt, independently configured owner/writer/environment
and actual downstream run/attempt/job, short issue/expiry, nonce and a single
uploadAsset operation. Its SHA-256 approval marker is distinct from the older
create/upload/publish maintenance-window receipt. The read-only native
approval observer binds the exact run/jobs/one approval row twice and rejects
the prior, broader marker. The entry is disabled without the new flag; even
after exact subject verification and exact observed approval it explicitly
HOLDs DRAFT_UPLOAD_WRITER_AND_DURABLE_CLAIM_UNVERIFIED before any write. Real
writer identity and durable reservation are still unsupported. Do not infer
either from workflow environment values or approval history; independently
configured IDs must match service observations. The exact downstream job ID
and manifest must be bound for the actual run; obtaining them through the
sanctioned environment window rather than guessing or mutating workflow
permissions is a remaining activation task. Canonical manifest delivery
must preserve the exact newline/bytes; unknown handling HOLDs.

Rerun check.mjs on Windows/Linux Node24.22.3. In addition to the 512 worlds,
17 controls and 11/11 mutants above, the V2 inert native integration passes
6 transport histories, 18 canonical manifest refusals, 2 native approval
controls, disabled-entry control and fixed staged workflow permission checks.
Existing full adapter synthetic check also passed (including legacy window,
pagination, and discriminator controls); no existing publication permission
or hard HOLD was weakened. No hosted acceptance can be claimed until a
separately approved supported durable writer authorization bridge exists.

## V3 authority fence and native grant boundary

The controller now freezes the four designated positive safe-integer authority
IDs before any approval observation. Every fresh approval must match those
fixed IDs, and each observation checks that the trusted identity itself did
not drift. The clock must return positive safe-integer milliseconds in
nondecreasing order; the approval issue and expiry must be positive, and the
last claim read and immediate prewrite fence must still be within the exact
approval window. The initial approval binding and claim ID are captured,
rather than trusting a mutable reference. Clock regressions or coordinated
owner/writer/environment/workflow drift before the write yield HOLD with
zero writes; a postwrite observation fault yields HOLD after one attempted
write, never a retry.

The independent literal oracle has 512 worlds with FP/FN 0/0, 29 additional
controls and 16/16 controller omission mutants rejected on Windows/Linux.
The explicit earlier coordinated owner-ID drift implementation is also
rejected by its literal negative witness (a separate compound mutation).
V2 native inert transport and disabled-entry evidence remains unchanged.

GitHub publicly documents required reviewers for public repository
[deployment environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
and its [workflow run approval history endpoint](https://docs.github.com/en/rest/actions/workflow-runs#get-the-review-history-for-a-workflow-run).
The existing inactive native entry can read this history with Actions read:
the exact comment digest, owner, environment, workflow, run, attempt 1,
job, artifact and existing draft grant are checked. A reviewer-approved native
job can scope a grant to one run and attempt; a rerun or another run cannot
reuse that manifest. This is not a durable global reservation or
provider-enforced exclusive writer identity. No automatic mutation should
be admitted until an authoritative writer/claim bridge is proven, or an
explicitly reviewed and approved alternative residual-risk policy is adopted
for the particular release, without claiming provider CAS. Same-owner
trigger/review requires express approval. No prior one-off approval applies
to future releases. The hard live HOLD remains unchanged.

## Current-base V3 integration preflight (design only)

The same nine-path V3 source was transplanted onto the accepted CodeQL
correction base 40633d00608ca0d94e38a89a5a371179581a7f6a. The original
6d100909 baseline proof is retained; the 22 changed paths between those
commits have no overlap with the nine-path candidate. No active workflow,
version or architecture changes are introduced by this transplant.

Prefer an immutable read-only prepare-job manifest artifact over a large
review comment or a variable that might change after dispatch. Proposed
next-stage interface, not implemented here:

* The exact successful original protected release source (for example a
  legitimate future version bump, not a replay of v0.14.119) must include
  the independently reviewed inactive implementation before qualification.
  The downstream workflow_run uses the default-branch workflow revision;
  require that this exact reviewed workflow revision and source SHA are
  bound to the approval and source. If they diverge, HOLD rather than
  checking out or executing a different revision. Reuse the original
  attested TAR, original build/attest/publish and served receipt, both CI
  jobs, exact draft ID and immutable tag target. No rebuild or re-sign.
* A read-only prepare job constructs canonical manifest bytes using the
  independently configured owner, environment, writer and workflow IDs,
  independently observed run/attempt=1/job, and exact original artifact
  and release data. The final waiting job must already be identifiable
  from the fixed Actions jobs endpoint; a missing or ambiguous waiting
  job is HOLD, not a guessed ID or a new dispatch. A bounded staged
  read-only preflight must first verify actual native availability of
  that job ID, exact environment and owner review history.
* Prepare stores that exact manifest as a separate immutable artifact
  with the existing pinned artifact action; outputs its artifact ID,
  transport digest and canonical manifest digest. Avoid self-reference:
  the manifest does not include its own artifact ID. The final job
  independently verifies exact run/attempt and unique artifact identity
  and digest, then reads only its bounded canonical manifest bytes. It
  must prove output, artifact metadata, downloaded bytes and approval
  digest agree; reject duplicate/expired/mismatched artifacts, unknown
  size or missing metadata. Do not execute or extract arbitrary artifact
  contents. The owner sees the exact digest and approves the existing
  environment once using the digest-only marker. No manual upload or
  mutable manifest variable is needed. If actual provider chronology
  makes this handshake impossible, retain HOLD and redesign before
  activation. No setting or authorization is inferred from docs alone.
* The shared Agent Ops reservation design is repository-local: one
  fixed metadata branch and reviewed pinned genesis per consumer;
  exact current head and append-only chain, one canonical immutable
  new event per reservation/terminal commit. Use official GraphQL
  createCommitOnBranch with expectedHeadOid, never force. The stable
  claim key is the SHA-256 of canonical [repositoryId,draftId,tag],
  independent of run or nonce. The reservation event also binds exact
  manifest digest, nonce, run/attempt/job, owner/environment/workflow,
  writer identity, subject bytes digest/size and artifact and CI IDs.
  Only a definitely acknowledged NEW compare-and-append winner,
  independently read back as the same commit/event/claim ID in the
  complete chain, may continue. Existing RESERVED, ambiguous response,
  conflicting head, malformed chain or denied token are HOLD (no
  retry or takeover). Recheck original claim absence of terminal event
  under the unchanged approval before the one upload. After exact
  verified attachment, append terminal evidence of exact asset ID,
  size, digest and byte verification; an uncertain failure or crash
  preserves RESERVED and needs separately approved recovery.
* The protected final environment job uses only existing per-job
  repository installation GITHUB_TOKEN with contents write, actions
  read and attestations read, no credential for another repo or shared
  ledger. The ledger is cooperative exclusion between compliant
  writers, not a provider-enforced exclusive release CAS. GitHub
  branch/ruleset protection and actual token append authority must
  separately be verified; denied protection is HOLD, not a reason to
  relax it. The owner must explicitly accept remaining external writer
  risk for this exact release, and native writer identity must be
  established rather than guessed from its job actor or variables.
  No reusable blanket authority. The existing live hard HOLD remains.

The above design is coordinated with the Agent Ops ledger work; no duplicate
ledger implementation, active workflow installation, provider access,
permission, configuration, tag, publish or version mutation is included.
