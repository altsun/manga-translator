# Sandbox split-ruleset exercise, one time

Only the exact `release-rehearsal-20261223` controller push in
`altsun/manga-translator` can reach the owner-reviewed
`manga-release-rehearsal` environment. The workflow replaces the old controller
job, rather than adding a second concurrent approval job. No production ref,
provider API, Cloudflare action, reusable writer, force update, deletion,
alternate identity, secret output, or rule change is part of this exercise.

Before any hosted run, the owner approval refers to the reviewed exact
controller tree and the independently read-back active target rules,
including bypass actors (controller base `a006f551a21600ae5a75cc0faa2ae6722e34a32d`):

- Exact sandbox ref `refs/heads/release-ruleset-rehearsal-20261223` starts absent.
- 30298598 as read at `2026-12-23T07:06:30.152Z`: active, creation/update only,
  upstream fetch/merge disabled, sole Integration 6354500 with authorization
  scoped to this ruleset. No other bypass actor.
- 30298496 as read at `2026-12-23T07:05:02.919Z`: active, empty bypass list,
  deletion and non-fast-forward blocked, required original GitHub Actions
  check named `Unit, verification, and static build` with integration 15368,
  enforced on creation. No integrity bypass, including the writer itself.

The ordinary read token reobserves repository, main, controller, advertised
target, exact rules, effective active rules and update timestamps. If GitHub
redacts bypass actors from that read token, the trial relies on the owner's
full audited snapshot for those fields and reports that limitation. Omission
does not mean empty. Any visible discrepancy, unverifiable rule scope,
unrecognized API shape or changed timestamp stops. Timestamps must use exact
millisecond precision with an explicit timezone; values with truncated or
extra fractional digits are refused before date parsing. The policy observation
and Git ref update are not cross-service atomic.

The immutable approved positives have distinct historical fork-main push
checks: seed `e11cae145f6131ea6f9a9f4c2d1c98623d63436c` (run 51265012304,
attempt 1, job 158355916307) and update
`a15c7b3c1b50c5e19a058772a2f3f0aa52d27d7d` (run 51267761530, attempt 1,
job 158364928039). They are checked as historical exact push events with
current latest attempt and verified linked check-run, not fake current
fork-main receipts for the seed. The observed current main must separately be
a15. The exact harmless plain-text sandbox negative
`1eb3ea7bccfa0e1c787a35d05a72185af8046cfa` has approved tree
`6c41ca94759159bfa5e510ca6ff393f970a11d5b` and sole parent a15. Its one allowed change is the addition of non-executable
regular blob `verification/sandbox-ruleset-rehearsal/untested-control.txt`
(Git mode 100644; not a workflow, symlink, gitlink or executable). The
previous generic docs-only classifier rejected this approved fixture; exact
path/type is checked before any push, with a sanitized error on mismatch. It must lack
all checks/statuses and be obtainable by normal Git fetch with the read token.
If it cannot be fetched by exact SHA, stop before any push, without creating
an alternate branch or changing permissions.

After the read probe and owner gate, the pinned GitHub App token action
uses only the existing single-repo Contents-write installation token with
post-job revocation. The runner checks installation identity/scope. Git uses
only the fixed HTTPS remote and a per-command temporary hook that compares
the actual advertised old OID. On the exact scratch ref it tries, once each:
create from an absent (zero-OID) state to the checked seed, non-force
fast-forward to checked a15, then a normal non-force request to advance to
the unchecked docs descendant. Expected: the first two updates show the
exact advertised SHAs; the third returns GitHub GH013 for the exact ref and
named required check, with no other remote error or listed violation, and exactly one Git
porcelain record for the pinned raw negative OID and exact destination ref.
There must be no status/CI evidence,
and the exact a15 ref unchanged. Transport, auth, hook and unrelated policy
errors never count as a successful negative. A successful negative write
is a failed trial, not permission to restore or rewrite it. Any ambiguous
or partial outcome stops; inspect the scratch ref independently, no retry.

## Offline proof and live limitations

Run `node verification/release-ruleset-controller/check.mjs` and
`python3 verification/release-promotion/check-sandbox-workflow.py`
(the latter requires PyYAML). The controlled 4,096 Boolean combinations
admit the sole independently labeled known-good receipt, and targeted
checks cover exact timestamp redaction, missing/effective rule differences,
isolated negative classification, exact single added file/type, and stale
exact-old Git control. The four
native Git witnesses prove absent creation, stale absent refusal, ordinary
fast-forward, and the exact raw-OID source rendering for a rejected update
on disposable repositories; they do not emulate GitHub's policy
engine. The protected hosted trial cannot establish refusal for another
App/owner, failure of unchecked branch creation, or deletion/force enforcement
because it does not try those cases. It does not grant production approval or
prove any rules outside the exact sandbox ref.
