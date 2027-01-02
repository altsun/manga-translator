# Phase 1 merge and cleanup governance adoption

Risk L1: immutable policy-text identity with strict no-operational-authority
boundary. Only the owner-controlled Manga Translator fork-main branch is in
scope; upstream, release, runtime, scanner, deployment and real Git cleanup
are excluded. This adopts only "Merge commits (required)" and "Post-merge
cleanup" through the final content-line LF, excluding the single inter-section
blank line before "Source code provenance". Existing instructions and historical
pins/receipts remain byte-identical except the additive AGENTS.md section.
No package, lockfile, version, release runbook, workflow, hook or config change.

Exact base `f15681ed49aa6999c9d82b5b789990fb2537c58f`,
tree `3789c43bc3c6212dc339b542811433316ac66b31`, old AGENTS blob
`ce09e1900fdab7350a64e2ab21bf91e1fdc59822`.
Immutable Agent Ops canonical merge `320b1385ca3cde6140c07b17b60bebab3d491efb`,
tree `94807cef25676eba5d5a0988a5def1d8804041d7`, Git blob
`d7c3cc5ebf3db68f9d466c8846d085e8c331758b`, SHA-256
`ad552438bec7f1661040a639dfbf916ac9dcbb29dc763d37a4eb8e6f9c490212`.
The full 14,635-byte public source in canonical-git.md is verification input
only, not an additional adopted rule. Its exact 4,446-byte section excerpt
has SHA-256 `d854889acd1f950a5a92544c06860fb3f37f5723a807c17528c554b3b6b932ed`
and Git blob `3d56cd44ffcb3ba3b1b69d471dfd4b238d7f5049`.
Relative links in the byte-exact excerpt refer to canonical repository paths;
follow the immutable canonical links in AGENTS.md for canonical evidence.
Canonical merge and main ordinary CI 4/4 / CodeQL 3/3 were accepted before
preparation.

## Verification

Reuses the accepted Retry Policy Core V2 adoption checker, adapted only to
this exact base, prior AGENTS blob, fork-main scope and append text. Earlier
independent findings there exposed an exact-content wrong index mode and
a multi-parent commit accepted via first-parent checking; the V2 guard
requires all five ordinary 100644 stage-0 blobs and exactly one ordered
parent equal to BASE. No unrelated historical receipt is edited.

Replay in a clean exact-base candidate checkout after staging the five paths:

    python -I -B verification/shared-rule-merge-cleanup-adoption/check.py --staged
    python -I -B -O verification/shared-rule-merge-cleanup-adoption/check.py --staged

For an exact single-parent candidate commit replace --staged with its full
SHA. BASE and its first parent must be available; missing/shallow history
fails closed. Explicit errors survive optimized mode. The checker validates
exact base, new path additions and mode, old instructions, strict append,
full canonical Git blob and SHA-256, section boundaries and exact snapshot.
The independent 64-world identity oracle has one reachable valid admission,
seven literal safety witnesses, 15 reason-specific negatives and six actual
content predicate omission mutants. A unique disposable Git repository with
private index, read-only alternate source object store and unreferenced
synthetic commit objects checks actual mode/parent projection: two ordinary
positives, 25 exact negative witnesses and four actual metadata omissions.
No actual symlink checkout, branch/tag/hook change or deletion. This is
bounded local identity evidence, not proof of future live enforcement or
safe operational deletion.

## Narrow deployment preflight, 2027-01-02

Owner-controlled active public fork, protected fork-main, no open PRs at
observation. Exact effective PR-only baseline 30976205, strict required
quality gate 31047191 (integration 15368), default deletion/non-fast-forward
rule 29410403 and separate release/rehearsal/tag rules stay intact. Repository
merge/squash/rebase and automatic branch deletion were enabled; automerge
disabled. A separate authorized native settings action must keep merge true,
disable squash/rebase/automatic deletion and narrow only baseline PR merge
methods, with complete readback and no protection/bypass weakening.

Only five governance paths are introduced. The exact fork-main release
workflow .github/workflows/release-attestation.yml blob
`f67c186306c909e1cdc384a9ab69526eb1475b3f` triggers on push to fork-main
only for package.json, package-lock.json or src/version.js. None is changed.
Its read-only owner observer follows only successful release-workflow runs,
not ordinary CI. Existing Ubuntu/Windows CI (PR and fork-main push) has
contents:read and synthetic verification/static local build; ordinary CI
remains a distinct gate. Existing merge gate is review/check-only. OSV
path filters exclude these files, contributor caller manual-only, historical
retention restricted to exact unrelated PR path/base; complete current source
tree contains eight workflow files, no workflow is added or modified.
Three old workflow registry entries have no file in current fork-main source.

Read-only linked provider metadata observed both Cloudflare Pages projects
connected to this exact repository (production and rehearsal) with production
automatic deployments explicitly disabled and preview setting none. The
granular current fields supersede the deprecated coarse deployments flag.
Vercel exact repository-ID search yielded zero matches in the authorized
default scope and sole listed team. GitHub Pages disabled/absent, no external
current commit status and only existing Snyk webhook metadata observed.
No provider access credential, endpoint payload or private deployment data
is included. These are current scoped observations, not proof about unknown
external systems. Revalidate exact provider flags, source filters, open work,
main HEAD and owner scope before both publication and merge; stop on drift.
No production release, preview, tag, version change, deploy, paid call,
manual scanner, workflow dispatch or operational cleanup is authorized.

Phase 1 only. Retain all real refs and worktrees even if read-only dry-run
is ELIGIBLE and post-merge CI succeeds. Phase 2 (#309) remains HOLD; overall
#288 remains open. Guidance-only adoption does not grant any new operational
authority.

## Actual offline staged receipt

Native Windows CPython 3.12.0 / Git 2.45.2.windows.1 and existing WSL
Ubuntu-22.04 CPython 3.10.12 / Git 2.34.1 (unshare -Urn) replayed both
commands above. All four exited 0: 64 identity worlds / 1 admission /
FP 0 / FN 0, seven safety witnesses, 15 literal/boundary negatives, six
content omission mutants killed, two actual Git positives and 25 actual
metadata negatives, four metadata omission mutants killed, authority NONE.
Resulting AGENTS Git blob `4dcd5488fb417e21f5e164fcff9f5923b0c91e79`
preserves all prior instructions by exact byte-prefix equality. Exact same
canonical source/excerpt blobs as accepted RPC V2. Final staged diff check
exits 0, exactly five candidate paths and no existing release/version/lock/
workflow modifications. Canonical main acceptance references: ordinary
GitHub Actions run 53246810536 and CodeQL run 53246809964.
Full existing application CI is a separate gate and was not rerun locally
for this guidance-only change. No remote write, real cleanup, release,
production/preview deployment, or new runtime authority during preparation.
