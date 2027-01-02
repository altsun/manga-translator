# AGENTS.md

## Mandatory rules

### Version is assigned in a dedicated release commit

- Normal PRs targeting `fork-main` do not change the application version, including PRs that change code or tests. Documentation and agent-guidance changes alone do not trigger a release.
- Batch merged code or test changes. Prepare the next release only after CI passes on the exact `fork-main` candidate. Use a separate `chore(release): bump version to X.Y.Z` commit. The release commit changes only `package.json`, `package-lock.json` and `src/version.js`; keep all four version fields synchronized.
- Increase PATCH by default; use MINOR or MAJOR only when explicitly planned. Do not bypass branch protection, force-push, release with stale evidence or infer deployed state from the version number.
- Follow [the artifact-first release runbook](docs/release-version.md). The reviewed version-only release commit is routine release intent; automatic publication remains disabled until the separately approved one-time repository flag and restricted production environment are configured. Keep Cloudflare Git production auto-deploy off; publish only the exact attested artifact after both main CI lanes pass. Unknown provider or rollback evidence must fail closed.

## Shared verification and independent reviewer rule

Read and follow [the shared verification and independent reviewer policy](.agents/rules/shared/verification.md).

Pinned source: [Agent Ops canonical rule](https://github.com/altsun/agent-ops/blob/e67f67359ed0fd1329a8017057ea61b5b4279ed0/catalog/rules/core/verification.md).

Apply this guidance to the fork-owned `fork-main` branch. Preserve the existing version-only release rule, exact artifact provenance and historical receipts; guidance-only changes do not grant release or deployment authority.

## Reviewer designations

Generated from `catalog/agents.yaml`; edit that source, not this section.
Use the creating agent's stable `agent:<slug>` attribution as the key.

- Default for agents without an entry: `gpt-6.2-astra`.
- `deepseek` (DeepSeek): reviewer model `deepseek-flash`.
- `mana` (Mana): reviewer model `gpt-6.2-astra`.

Source: [Agent Ops reviewer registry](https://github.com/altsun/agent-ops/blob/16f31278cfba635fb4770d369ee252f9edb7d95c/catalog/agents.yaml).

## Shared agent-created pull request attribution rule

Read and follow [the shared PR attribution rule](.agents/rules/shared/pr-attribution.md).
Pinned source: [Agent Ops core Git rule, attribution section](https://github.com/altsun/agent-ops/blob/375b4d6ef149fd72670e6fec854d3d3aefab9951/catalog/rules/core/git.md#agent-created-pull-request-attribution).

This adopts only that section for the `fork-main` branch, preserving the existing verification pin and other guidance. See the [local provenance and adoption checks](verification/pr-attribution/README.md). Label presence is a declaration, not review, release, deployment or security authority; no historical relabeling or new write permission.

## Shared agent-created issue attribution rule

Read and follow [the shared issue attribution rule](.agents/rules/shared/issue-attribution.md).
For the preceding PR attribution requirements referenced by this issue rule, read [the existing shared PR attribution rule](.agents/rules/shared/pr-attribution.md).
Pinned source: [Agent Ops core Git rule, issue attribution section](https://github.com/altsun/agent-ops/blob/2415ba5ff57e52eb5e72416fa6374fae5c8cb8e7/catalog/rules/core/git.md#agent-created-issue-attribution).

This adopts only that section for the `fork-main` branch; existing PR attribution and all other policy pins remain unchanged.
See [local adoption verification](verification/issue-attribution/README.md) and [canonical offline issue checks](https://github.com/altsun/agent-ops/blob/2415ba5ff57e52eb5e72416fa6374fae5c8cb8e7/verification/issue-attribution/README.md).
No new issue, label, contributor, release or deployment authority is granted.

## Shared merge-commit and post-merge governance (Phase 1)

Read and follow [the shared merge and cleanup governance sections](.agents/rules/shared/merge-cleanup-governance.md).
This adoption applies only to the owner-controlled `fork-main` branch and its
reviewed PRs, not upstream Git history. Preserve all real refs and worktrees;
**no operational cleanup, automatic branch deletion, cleanup task, executor
or hook installation**. Phase 2 remains HOLD under Agent Ops #309; overall
#288 remains open. Repository merge settings and protected-branch rules require
separate authorized, verified changes; this file does not make or authorize them.
All existing attribution, verification and independent review rules remain in
effect. Preserve the version-only release rule and artifact-first runbook.
This guidance-only change grants no release, preview or production deployment
authority and does not change any application version.

Pinned canonical sections: [Merge commits](https://github.com/altsun/agent-ops/blob/320b1385ca3cde6140c07b17b60bebab3d491efb/catalog/rules/core/git.md#merge-commits-required)
and [Post-merge cleanup](https://github.com/altsun/agent-ops/blob/320b1385ca3cde6140c07b17b60bebab3d491efb/catalog/rules/core/git.md#post-merge-cleanup).
See the [offline adoption evidence](verification/shared-rule-merge-cleanup-adoption/README.md).
