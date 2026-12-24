# Historical 0.14.109 public artifact retention (verification only)

This one-shot experiment stores the deterministic **public static output** for
the already-allocated historical release commit
`96bb8170966ce3062b6455a82a6588fea373320b`, tree
`1c120af91fcbfc6daa095250bb64a06c6afccf1c`. The PR and its GitHub-generated
workflow context are separate from the built source. This is not current-tip
release nomination, provenance attestation, release publication, production
authorization, branch update or deployment. Existing ordinary checks and
rulesets are untouched; this job is not a merge gate or replacement for #65/#67.

## Entry and authority

Only the opened event of the owner-authored, same-repository
`mana/public-artifact-109-once-20261223` PR targeting the exact
`a0ad391874b9251fb6f2cb9652bef464ab4d6cbc` base can use this job,
and only its first GitHub run attempt. No pushes, dispatch, synchronization,
forks, other branches, application secrets, environment, OIDC, signing or
registry/repository write permissions. No remote refs are changed by the job.
The owner author is `altsun`, numeric ID 23631165. As with ordinary
[pull request workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request),
existing independent CI can also run on PR open; it is neither modified
nor duplicated by this job. This event fence limits the intended one run,
but cannot prevent a human deliberately closing this PR and opening a new
PR on the same branch against the same pinned base. Do not reuse the branch.
[GitHub's event and variable reference](https://docs.github.com/en/actions/reference/workflows-and-actions/variables)
defines the workflow SHA as the commit of the workflow file. This job accepts
only a workflow merge ref paired with the exact event merge SHA or the exact
PR head ref paired with the checked-out event head SHA. Another hash of the
right shape, a mismatched merge event or an unsupported provider mapping stops
the job; these checks do not attest provider runtime metadata.

The pinned checkout and Node actions match the repository's ordinary CI
pins. Two isolated clean checkouts build only the literal historical release
with Node 24.22.3, `npm ci --ignore-scripts --no-audit --no-fund` and the
exact lockfile whose package tarballs are public, integrity-locked npm
inputs. No credential is persisted by checkout or passed to package/build
subprocesses. Each npm invocation uses two distinct fresh private and empty
config files, never the caller's config or environment overrides. Actions'
automatic read-only checkout and runtime
artifact-service authorization are the only service access used here.
The earlier pinned MSI build receipt is the external reference, not data
self-reported by the same CI run. The job refuses any byte difference rather
than assuming portability across Windows/Linux or changing expectations.

- Source lock Git blob: `dbc628e5f7e653a5f4b0c7b794d5ee35d0259c19`.
- Canonical payload SHA-256:
  `2daed3d43d8519f918688c3130d8f86bfaa4d8c875b49f00abc98d013e446cbe`.
- File manifest SHA-256:
  `83b9224f293b7f10fdc59d9db5050f7ef7d9ffe3977dc4a9d59b65804505448a`.
- Inner TAR SHA-256:
  `37e0e5fa632a2929af1aae456d6c943bd9d5601bc01e0b04fcfd39f2be7bb799`.
- Manifest **file** SHA-256:
  `74ceddcd13b1b345c8e844c4806ed141d1bfce3a7d25d3802795b60679e88d5b`.

The reviewed prior outputs were 60 files, 1,166,211 payload bytes and a
1,212,416-byte canonical TAR. `pack-109.mjs` validates the public-only staged
inventory, exact Git blobs and installed vendor inputs, full SHA and version.
A separate `tarfile` reader checks actual inner archive bytes and recreates
the #65-compatible payload and file identities without extracting. The native
pinned builder logs are separate from this job's runtime metadata and are not
converted into signed provenance.

## Retention and cost boundary

One named Actions artifact retains precisely `manga-static.tar`,
`manifest.json` and `verification.json` for one day. Upload runs only
after both build comparisons, verified byte identities, and exact
three-file check succeed. No glob, source checkout, dependencies, secrets,
private .mtproj, logs or credentials are selected.
[`upload-artifact` v7.0.1](https://github.com/actions/upload-artifact/tree/043fb46d1a93c77aae656e7c1c64a875d1fc6a0a)
provides this ordinary retention operation. Its outer transport ZIP
and digest are **not** the inner TAR proof. Do not upload this output
elsewhere or infer eligibility for publication.

[GitHub's billing documentation](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
says standard hosted compute in public repositories is free; this job uses
a standard eight-minute-capped Ubuntu runner, not larger runners or a paid
API. Artifact storage is metered separately by GitHub; the short retention
and small single bundle constrain use but do not prove the account's balance
or a zero storage invoice. Do not increase retention, add artifacts or retry
a failed hosted attempt under this scope.

## Offline verification

`python3 verification/release-109-artifact-retention/check-policy.py`
requires POSIX, Node 24/npm and PyYAML **only for the offline policy check**, not the
hosted runner. The independent YAML structural oracle rejects 20 unsafe
mutations (extra triggers, privilege changes, unverified pin/output,
unguarded upload, broad retention and ambiguous YAML); 4,096 finite event
combinations have precisely two admissible worlds (one per supported ref
form), and two cross-form SHA substitutions are rejected. Actual npm
startup proves empty, distinct configs work and the single-file config mutant
fails without a network request. The checker executes the real local packaging and independent parser entry points with a synthetic fixture,
including refusal to relabel it as .109. It does not publish the
fixture. For actual inputs, those same entry points previously verified the
pinned MSI receipt; this candidate has not run on hosted CI and makes no
claim that the hosted artifact already exists or that deployment is permitted.
