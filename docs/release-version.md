# Release versions on fork-main

Merge normal changes without editing version metadata. After one or more code
or test changes have merged, a verified batch receives one patch version in a
version-only `chore(release): bump version to X.Y.Z` commit. Docs-only and
agent-guidance-only changes do not produce a batch. A `README.md` under
`verification/` is documentation; executable checks and unfamiliar inputs
there still count as release changes. Use the build commit ID to
distinguish previews at the same version.

## Prepare and verify

1. Serialize release preparation: no second release PR while one is open.
   Record the SHA of the last **verified deployed** commit. At cutover, confirm
   that its source version agrees with `fork-main`; resolve older in-flight
   PRs with embedded version bumps instead of blindly incrementing again.
   After cutover, keep the served SHA distinct from the last version allocated
   on the first-parent history of `fork-main`. Every intervening bump is
   checked against the exact version-only squash contract (up to 128 commits
   from the served baseline); unknown changes fail closed. Record the final
   legacy commit (the first parent immediately before the checker was added)
   as an immutable cutover anchor. If a provider rollback serves a pre-cutover
   SHA, pass `--cutover CUTOVER_SHA` for both prepare and verify. The anchor
   starts only the version-allocation ledger: the old served SHA remains the
   deployment record and the reference for `batchPaths`. Confirm both SHAs
   independently; never invent receipt data or pass a newer deployed SHA to
   get past a refusal.
2. Fetch and record the current `fork-main` SHA. Verify normal CI passed on
   that exact SHA, then use a new clean worktree based on it. Run
   `node scripts/prepare-release.mjs RELEASED_SHA HEAD_SHA` for the read-only
   plan. Pass full immutable commit SHAs, not branch names.
3. If `next` is null, do not allocate another version. A non-null
   `retryCandidate` identifies the existing release to retry after checking
   its exact CI, branch eligibility and failed provider receipt. Otherwise rerun with `--write`, inspect
   the three-file diff, and create the dedicated chore commit in a normal PR.
   If a write fails, inspect the worktree before continuing. A reported rollback
   failure names files whose original bytes could not be restored or verified;
   discard that disposable worktree and start from the same clean HEAD.
   The tool writes version metadata only; it never commits, pushes, creates a
   tag or deploys. Upgrades other than PATCH are explicit release decisions.
4. If `fork-main` changes before release, recompute the batch from its new
   verified head. Don't merge a stale PR or force-update a release branch.
   Check exact candidate CI again before promoting. If Pages fails and a
   source fix is needed, keep the old served SHA. The next bump advances from
   the verified allocation, not the served version, and `batchPaths` still
   describes the net changes from the actual served SHA. A rollback likewise
   changes the served baseline, not the versions already allocated. Never
   rewrite the production branch to express a rollback.

## Cloudflare cutover (not enabled by this change)

The release PR and production promotion are separate. Before switching over,
verify the current Git integration and branch settings in Cloudflare. Seed a
dedicated production branch (for example `release-pages`) at the currently
verified deployed commit. Prevent the ordinary `fork-main` push path from
publishing to production, while preserving authorized previews. Verify this
setup on an isolated test Pages project before changing the live project.
After the cutover, fast-forward the production branch only to an approved,
CI-green chore release commit on `fork-main`. Never push application commits
directly onto the production branch. Verify the production deployment reports
the released commit and the expected version. If the provider cutover cannot
be confirmed, keep the release-only route disabled. No Cloudflare settings or
deployment credentials are changed by this repository patch. Use squash merge for the dedicated chore PR
and set its commit subject to exactly `chore(release): bump version to X.Y.Z`
(no appended PR number). In
a clean checkout of the exact merged candidate, run
`node scripts/prepare-release.mjs RELEASED_SHA CANDIDATE_SHA --verify`.
This refuses bundled files, mode changes, unexpected metadata edits or a stale
baseline. A verified tree alone is not proof that CI or Cloudflare passed.

[Cloudflare Pages branch controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/)

## Verification

Run `node verification/release-version/check.mjs` or `npm test`. The finite
model enumerates 4,096 file sets using an independent explicit path inventory.
It rejects five mutants: always release, never release, omit tests, include
all verification files, and exclude all Markdown. The CLI
control uses a disposable real Git history to witness docs-only, two merged
changes batched into one version, dry-run immutability, a stale head and
baseline, dirty worktree, inconsistent metadata and unchanged dependency
versions. Promotion controls pass the exact version-only bump and reject a
bundled doc or modified dependency. The real Git recovery fixture leaves
1.2.3 served after 1.2.4 is allocated: an unchanged tree offers retry only;
a source fix allocates 1.2.5, which verifies from both the older served SHA
and an independently selected 1.2.4 baseline. A separate legacy fixture
verifies that rollback before cutover uses the old served SHA without treating
an inline bump as a new-policy release. A wrong anchor fails closed. No provider
failure was induced. A separate finite write-failure model exhausts 29 states:
clean success and first/second/third-write failures, before or after partial writes,
with every combination of rollback failures for attempted destinations. It rejects
the original stop-at-first-restore-error behavior on failed second and third writes.
This verifies synchronous recovery within the model, not power loss or concurrent
worktree modifications. This checks classification and the version-write contract only.
CI receipt authentication, serialization across users, merge protection, and
Cloudflare promotion are external gates, not proven by this test.

### Offline migration rehearsal

On the December 22 fork-main tree at `4f6f1bbb` (0.14.93), a clean
test integration of #43 preserved all four version fields. The older #41
branch began at 0.14.90. In the disposable merge, only
`package.json`, `package-lock.json` and `src/version.js` conflicted.
Resolving those three to the current integrated metadata kept the build ID
feature without rolling back package scripts or the application version.
Do not publish this resolution as a standalone version rollback: land the
policy first (or explicitly coordinate an equivalent migration).

The staged 0.14.93 build displayed the SHA of its own integration commit.
The first simulated version-only commit allocated 0.14.94; a failed publish
returned the same SHA for retry. On a simulated rollback to the previous
0.14.90 tree, the documented 0.14.93 cutover anchor let an intervening source
fix allocate 0.14.95. The repaired static build displayed the exact repaired
commit SHA. These were disposable commits, not assigned release versions.
No provider routing or live rollback was exercised. Run
`node verification/release-version/check.mjs` for the retained standalone
positive and fail-closed controls.

For the read-only CI and candidate snapshot gate, see the
[release preflight runbook](../verification/release-preflight/README.md).
This gate is not wired as a writer and does not authorize rollout.

### Historical allocation reconciliation: #62 (`0.14.108`)

The repository's [merged #62 receipt](https://github.com/altsun/manga-translator/pull/62)
records reviewed head `2317b06eca8c3163bdcf93f5371a73018e21ed41`,
base `2ff20ca201151794be767755872ada90123fddbb` and GitHub squash
`16477c630f29aa1b7ff108716c51c4828771e61c`. The squash and the reviewed
head have tree `ab6510168e258b93418047573c5800c02c30a53e`; the squash
has the single recorded base parent and changes only version metadata.
GitHub appended ` (#62)` to the immutable chore subject. Preserve the
published history: the planner counts that exact record as an allocated
version, not a verified deployment, retry candidate, or eligible promotion.
Its exact SHA, parent, tree, version and subject all must match, and the
existing three-path, no-mode-change and exact-field rules still apply.

Future promotions continue to require an unsuffixed chore subject and every
existing version, CI, provider and approval gate. Any other suffixed commit
is refused; the pinned exception is ledger-only, not a general subject
pattern or a user-supplied receipt. Git object replacement is disabled for
the planner's reads. The Git evidence bounds repository history by the full
recorded commit and tree; it does not authenticate a cloned repository's
origin (the separate receipt verifier checks the numeric provider identity).
This repair does not change app version
files, edit GitHub configuration, or alter the served deployment baseline.
Because this is implementation and verifier code, the normal planner can
include it in a later batch; any subsequent version-only release is a
separate decision.

`node verification/release-version/check.mjs` tests this with a 64-row
independent exact-tuple oracle, six omission mutants, five subject ambiguity
controls, and a real disposable Git history using a test-only substituted
pin. The real history witnesses include wrong PR subject, same tree with
different immutable commit, wrong parent/tree, bundled docs or dependency
edits, prior canonical allocation, adoption with no retry, direct candidate
refusal, rejection of a future copied suffix, Git replacement isolation,
and an ordinary successor allocation and retry. The fixture does not prove
hosted CI, provider artifact provenance, or production eligibility.

To stay within the existing Windows verification budget, repeated checks of
the same disposable Git graph reuse only successful read-only observations
with exact argument arrays, full immutable object IDs, canonical repository
path, and replacement objects disabled. The cache exists only in the
verification fixture (not in the release planner). HEAD, status, mutable
refs, errors, or other commands are not reused. The fixtures isolate system
and user Git configuration using a dedicated empty temporary file. Ten
representative cases compare entry-point status and output against an
uncached native CLI, and both Git replacement controls are uncached.

Native Windows acceptance (23 Dec 2026): on the exact historical squash,
unchanged planner and candidate verification both refused the suffixed
subject. The patched planner accepted it for the historical ledger only
(`allocated=16477c6...`, `.108`, `next=null`, `retryCandidate=null`), while
candidate verification still refused it. The optimized tested code tree
`db489930fea15cb0563a50db859503013f33e4eb` (local synthetic commit
`fe784ae6a9fe07c133b932e8439d6be2347f607d`) passed the unmodified
`node --test test/release-version.test.js` wrapper (2/2, 36.951 s;
Node 24.22.1 / Git 2.45.2.windows.1), within the 45 s Windows cap.
The descendant read-only planner returned `.109`, no retry candidate;
no allocation or deployment was performed. Linux instrumented verifier
passed in 13.740 s with 902 native Git calls versus 1,807 before. The
next change is documentation of this receipt only. Hosted CI and independent
exact-head review remain required. No production access or history rewrite.
