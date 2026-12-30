# Original served receipt installation and owner-only observation (L4)

Exact local base `3a9adf43567cf9628b12f3f613d8930cb2593fa4`, tree
`0cb98dcec7592f5b2f25ab160f5745a65d465258`. This proposed local diff does not
allocate a version, alter Pages project/settings or activate GitHub Releases.

## Scope

The proposed active original release workflow is byte-identical to the
previously reviewed `original-release-with-receipt.staged.yml`: only the
existing publish job's attestations permission increases from read to write,
job-wide id-token write is added, and three success/explicit-flag guarded
receipt steps are appended after existing verified publication. The exact
pre-install active workflow normalized LF digest is
`5c1a71f77cd52f140c9a4f7558b21235f51125b8261a5a374344b99c1109130e`,
and the exact receipt-enabled source digest is
`c65bf1bdf0f9cd3e69533d923e47b729affbdcebbf386100a8e3457a93703848`.
The installation checker pins the prior bytes and verifies the active equals
reviewed staged candidate, retaining CRLF-only checkout normalization.
No build, signer, original TAR, ordinary publish/deploy command or Cloudflare
permissions change. Receipt steps are inert absent exact true receipt flag.
However the job-wide permission addition is effective if the existing publish
job runs, even with receipt flag false; explicit owner review/approval of this
scope is mandatory. Actual live flags/settings are UNKNOWN and untouched.
If the owner does not authorize job-wide permission widening, stop and
re-review a differently scoped job/census; do not substitute another credential.

A receipt is produced only by the genuine original successful publish path,
cryptographically attested separately, and retained alongside exact original
TAR transport by fixed ID, without overwrite. Both have one-day artifact
retention; no historical receipt synthesis, repeated build or signing of TAR.
If Pages succeeded but receipt creation, attestation or retention fails, the
consumer stays HOLD. Do not retry deployment or roll back solely for a
receipt failure.

The separate owner observer workflow remains staged **outside**
`.github/workflows`; neither the staged writer nor the observer is activated.
It has only contents/actions/attestations read and no secret, id-token or
writer permission. It requires its own exact reviewed workflow/ref, role,
hosted attempt 1, original successful push run/attempt 1 and explicit
MANGA_RELEASE_OWNER_OBSERVATION_ENABLED and MANGA_RELEASE_RECEIPT_ENABLED
true, with automated GitHub writer flag not true. Existing writer role and
hard exclusive-writer HOLD remain unchanged. Both Python read-only bridges
recognize this distinct owner role explicitly; no fake GITHUB_* context.
The owner observer selects exact two original-run artifacts, downloads
unchanged ZIPs, reobserves exact original run/CI/source and verifies both
original TAR and receipt using existing pinned official attestation bridges.
It uses the established actual release input policy and safe metadata output
only, reobserves the complete original receipt-run metadata after verification
(including job IDs), and emits a digest of the exact UTF-8 ordered JSON record
plus LF excluding the digest field. This digest is a nonauthorizing
observation, not an approval, signed owner receipt, or concurrency lock.
No raw token, TAR bytes, temporary path or private receipt bytes are output.
No release client is constructed by this observer; it reuses already-reviewed
read-only functions exported from the staged publisher module which keeps its
own hard HOLD.

## Verification

Run from root (installed Node/Python/Git, no dependency download):

```sh
node --test test/release-github-releases.test.js
node verification/release-github-releases/check-receipt-run.mjs
node verification/release-github-releases/check-workflow.mjs
python3 -B verification/release-github-releases/check-owner-bridge-context.py
python3 -O -B verification/release-github-releases/check-owner-bridge-context.py
```

Direct Linux focused wrapper 11/11 PASS (includes existing 4,096-state
admission oracle and actual policy, adapter, baseline, workflow, receipt and
transport controls). New owner observer: 2 positive entry scenarios,
14 literal zero-access invalid contexts, 13 artifact/receipt/handoff/readback
negatives, 8 staged workflow mutations and 4 actual observer source mutants.
Both Python bridge entry points: 2 reachable synthetic boundaries, 28 rejected
invalid contexts before path/provider access, 2 omission witnesses,
normal/-O byte-identical. Existing receipt reader/producer: 3 positives,
18 negatives, 2 mutants and CRLF controls pass with installed-mode parity.
Finite policy oracle FP/FN 0 within its existing 4,096-state domain; new
targeted synthetic controls are not a production accuracy estimate. Actual
provider signature, hosted permissions and live artifact transport are NOT RUN.
Full npm formal and native Windows acceptance NOT RUN; no package registry
or provider requests performed by these checks.

## Separate approvals and owner procedure

1. Only after exact review: approve this receipt-only installation PR and
   ordinary free CI. No version release or flags/config mutation. The owner
   observer is staged and the dormant writer is untouched.
2. Separately review and approve installing the staged read-only observer as
   its exact workflow (no write token) with explicit owner observer flag,
   verify protected branch, official owner/writer inventory, current production
   activation and actual served baseline via separately authorized legitimate
   read-only evidence. A subsequent exact version-only PR and existing Pages
   deployment require separate approval. The source/CI/receipt gates must
   actually pass; do not fabricate or backfill missing receipts.
3. On genuine successful original run and valid unchanged downloaded TAR,
   bind exact observer digest, source/tree/version/tag, dual CI, original
   workflow/run/attempt and job IDs, artifact IDs/transport and subject
   digest/size, receipt SHA, exact release name/body and one asset. Obtain
   separate owner acceptance of one short manual window and incomplete
   external writer inventory residual risk; otherwise HOLD. No hard-exclusive
   claim. Require immutable releases actually enabled and normal rules.
4. Read-only draft-inclusive release/tag/assets census before every
   irreversible step. Initially no tag/no release; existing partial state
   HOLD, exact existing immutable state read-only replay. No manual tag
   creation to bypass dormant policy (which expects exact commit target
   on final); if a differently signed tag is required, separately review
   and approve the contract. Permit exactly one owner-approved draft
   and one unchanged TAR upload, verify actual uploaded bytes against
   original digest, exact draft ID and target SHA. Reobserve source and
   evidence; require separate owner confirmation of that verified draft
   before one immutable publication. Verify exact published immutable=true,
   ref, release ID and downloaded asset bytes. Unknown ACK: observe safely,
   no repeat mutation, overwrite, clobber, repair, delete or rollback.
   Preserve original Pages architecture and evidence.

Manual owner action is separate legitimate authority, not a workaround of
the staged code's HOLD. Do not publish when any gate is absent or ambiguous.

Official GitHub guidance:
- https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository
- https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases
- https://docs.github.com/en/actions/concepts/security/artifact-attestations
- https://docs.github.com/en/actions/concepts/workflows-and-actions/workflow-artifacts

### Generator parity follow-up (PR #116)

Exact prior PR HEAD `7e258cd7c8032ba3fe7a55ef1a4dd1164a162b31` and
tree `91fa8de26c2b36a167737e26c4c123df2f90afa5`: hosted ordinary Linux
CI run 52669407935/job 162996740265 failed the existing
`test/release-auto-workflow.test.js` generated equality. Reproduced locally
with the existing `generate-candidate.mjs --check`: exit 1, exact error
`Dormant workflow generation drift`. The installed reviewed receipt workflow
had changed but its authoritative generator omitted the receipt-only delta.
No active workflow, permission, logic, version or setting is changed by this
follow-up. The old generator is preserved as `generateAutomaticBeforeReceipt`;
its exact original LF SHA-256 remains pinned above. The actual existing
`generateAutomaticCandidate` and CLI now independently generate the reviewed
receipt-inclusive active bytes from that historical function plus the exact
two publish permission lines and three guarded receipt steps. The installed
receipt-mode checker retains its independent stripped historical digest and
active-vs-reviewed-staged equality. No generator uses the active output as its
source.

Linux Node v24.24.0/Python 3.12.16, exact candidate:
- `node verification/release-auto-publisher/generate-candidate.mjs --check`:
  exit 0, exact active source digest unchanged
  `c65bf1bdf0f9cd3e69533d923e47b729affbdcebbf386100a8e3457a93703848`.
- `node --test test/release-auto-workflow.test.js`: 4/4, exit 0, original
  7 workflow mutation negatives retained, 6 new receipt mutation negatives and
  one actual generator omission mutant; pre-receipt function omission control
  fails active equality; both historical and approved active literal SHA-256
  checked, CRLF-only normalization retained. Existing Linux Python archive
  and certificate test still runs normal/-O and requires byte parity.
- `env -i PATH="$PATH" HOME=/tmp LC_ALL=C node --test`: full ordinary
  npm test entry, 360/360 passed, 0 fail/skip, exit 0. No package download.
  Includes installed receipt producer/reader/transport and owner observation
  checks, no live provider/production. Full npm formal and Windows-native
  acceptance are not claimed here.

### Windows portable owner context correction (PR #116)

Exact preceding PR `b09238ef562f20f97f83354d4f11c18dd07998ff`, tree
`5a88501aaf448ffe08d262696354cb11bdd56334`: Windows CI
52670169518/job 162999261440 failed the new owner bridge entry checker before
its interception seam, importing POSIX-only `resource` in
`prepare-runtime.py:15`. Reproduced on native Windows Python 3.12.0
with `python -B verification/release-github-releases/check-owner-bridge-context.py`,
exit 1, identical ModuleNotFoundError. This is not a transient provider fault.

The actual subject verifier now first admits exact hosted context, then
requires the real POSIX runtime and actual resource capability before parsing
a request path, Git reads or constructing its pinned gh invoker.
Unsupported platform, missing resource import or either required limiter
capability explicitly HOLD. Existing `prepare-runtime.py` bytes,
`resource.setrlimit(resource.RLIMIT_FSIZE, ...)` and its genuine supported
Linux verification are unchanged. The synthetic positive context probe
intercepts the runtime-admission boundary; it does not fabricate a hosted
runner, weaken the limiter, call gh, or skip the Windows test. The actual
unsupported native entry witness proves zero runtime loader/request path
access on Windows. POSIX native witness imports the real local runtime and
checks limiter capabilities without invoking gh.

Independent literal context tests remain 2 positive, 28 negative, 2 omission
mutants. Added real runtime-entry probes: 6 negative controls across unsupported
platform/import/missing capabilities, one supported synthetic seam, native
platform-specific witness (Windows additional rejection; POSIX additional
positive) and 2 actual omitted-guard mutation witnesses. Normal and `-O`
receipts must be byte-identical on each platform (platform-specific counts
are deliberately distinct). Linux Python 3.12.16 both modes exit 0:
runtimeNegative=6, runtimePositive=2, runtimeMutants=2; complete ordinary
`env -i PATH="$PATH" HOME=/tmp LC_ALL=C node --test` 360/360, zero fail/skip.
Native Windows post-fix acceptance is a separate exact-source supplemental
receipt; no actual hosted provider, original release, static build or full
formal claim from these tests. No active workflow, permissions, version,
package files, original Pages architecture or writer/flag change.

### Proposed read-only observer installation (no activation)

Exact fresh base `f99d8250e233ff42012bcbe6ed16484282706364`, tree
`510f55383ebeb0bbe81b89cc5098f8013da50155`. This local candidate copies
only the exact previously reviewed staged read-only observer verbatim into
`.github/workflows/release-owner-observation.yml`; both SHA-256
`594b457e9c1e4007d555632597dc62171aff6eece08d2c711c0f697e036cd2f6`.
The staged writer remains absent from active workflows and hard HOLD.
No original release workflow, runtime, permissions, version, package metadata,
Cloudflare or provider changes. The observer's only permissions remain read,
and it has no id-token or secrets. Fresh read-only setting observation: existing
Pages AUTOMATION flag true (unchanged); receipt, owner observation and GitHub
Release writer flags absent. These actual settings were read only and must be
reverified at any proposed merge/activation. No hosted workflow was executed
by this preparation.

Independent actual `check-workflow.mjs` compares installed bytes exactly to
the reviewed source and previously pinned digest, with physical CRLF-only
normalization (4 positive checkout variants, 8 negative absent/drift controls).
The exact installed job condition is projected into a closed literal 14-fact
Boolean model, evaluated independently for all 16,384 combinations:
1 admitted, FP/FN 0 in this bounded model, 14 omitted-condition witnesses.
A separate 27-world flag-value matrix uses absent/false/true for each of the
three flags (2 admit, all-absent refuses); this is not a complete model of
GitHub evaluation, workflow registration or authority. Existing 8 workflow and
4 actual observer source mutation controls are retained. No test removes
the prohibition on active writer. Actual owner observer, artifact and Python
entry/limiter controls remain unchanged.

Linux Node v24.24.0/Python 3.12.16: direct checker exit 0;
`env -i PATH="$PATH" HOME=/tmp LC_ALL=C node --test` 360/360,
0 fail/skip, exit 0, includes existing Python normal/-O parity,
original workflow parity, receipt and all targeted observer tests. No provider
or registry downloads; full npm formal/static hosting and native Windows
installation acceptance NOT RUN, hosted CI on any future exact PR remains
required.

Separate approval of this precise read-only installation PR + ordinary free
CI and merge gates is needed before publishing it. Installing before any
future exact version-only original release is necessary because
workflow_run completion is not retroactive. Both genuine original artifacts
have one-day retention. Flags remain absent during installation; separately
authorize read-only actual prior served baseline verification, exact temporary
receipt/observer flags, true version-only planner/version PR and existing
Pages auto-CD. Never infer served baseline from version numbers. Actual owner
observation and eventual manual immutable release require their own evidence
and explicit authority; no hard-CAS/writer proof or new release claimed here.
