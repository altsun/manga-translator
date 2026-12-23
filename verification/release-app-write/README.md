# One-time sandbox App write rehearsal

This is not a release, a version bump, or a Cloudflare cutover. The prior
read-only App authentication established installation identity and scope.
This follow-up permits only an explicit, one-time rehearsal:

| Evidence | Required identity |
| --- | --- |
| Repository | `altsun/manga-translator` (1469579118) |
| Workflow trigger | Push to `refs/heads/release-rehearsal-20261223` |
| Protected environment | `manga-release-rehearsal` with repository-owner approval |
| App | `altsun-manga-translator-release`, installation 196332016 |
| Only write target | `refs/heads/release-rehearsal-app-write-20261223` |
| Expected old target | `d86dc1d774f100fb1e88b1378051e120bdfefe95` |
| Approved candidate / fork-main tip | `5afaad0fb816299fc5002800ace8197937e98d4d` |
| Candidate CI | `51226245811`, attempt 1, job `158228243295` |

The existing offline checks still run on the controller before the protected
job. After approval, the ordinary workflow token (Contents and Actions read)
checks the controller's current SHA, source tip, target seed and exact push
CI. Only then is the single-repo App token minted with Contents write. Its
installation is rechecked without printing the credential. The App token
cannot read Actions and is not used for branch/CI reads or fetch. The pinned
token action handles post-job revocation.

The isolated repository fetches but never checks out the candidate. Fresh
evidence immediately before the push rejects superseded CI, scope changes
and controller changes. The per-command hook accepts exactly one update and
checks Git's actual advertised old target SHA. A non-force push alone would
accept some stale fast-forwards; with this hook, an earlier target change
fails locally and a concurrent update after advertisement is rejected by
the receiver's old-oid check. No installed hook is overwritten. The ordinary
token reobserves status after the push; if that observation fails, do not
reattempt. Inspect the actual sandbox ref first. Re-running the same workflow
run or targeting an already-updated branch cannot reauthorize the write.

Before any hosted run, independently reconfirm exact controller source and
branch permissions, required environment reviewer and no bypass, hosted
runner trust, installed App scope, and current external routing. In
particular, neither controller nor target may drive production deployment;
a remote push may affect external integrations not visible to this script.
The App's repository-level Contents permission is not itself branch-specific;
the protected workflow, isolated tool path, rulesets and reviewer matter.
Live GitHub/Cloudflare observations are not atomic. A controller/CI change at
the final instant or API delays can cause an indeterminate post-write receipt;
only the target's expected-old update is protected by the Git transaction.
No Cloudflare operation or production credential is invoked. Do not reuse
this hard-coded rehearsal workflow for publishing.

## Offline verification

Run:

```sh
node verification/release-app-write/check.mjs
python3 verification/release-promotion/check-sandbox-workflow.py
node verification/release-preflight/check.mjs
node verification/release-promotion/check.mjs
node verification/release-promotion/check-mutations.mjs
```

One approved fixture is reachable across 128 composed positive/negative
snapshot states. Exactly one workflow/approval world passes across 32 cases;
9 workflow mutants fail. The real Git oracle is the resulting immutable
remote-ref value in a disposable bare repo. Witnesses show exact approval
allows a normal fast-forward, wrong ref is rejected, a stale descendant is
rejected, the same stale descendant is accepted when the hook is absent, and
a competing write injected after advertisement remains intact while the
tested write is rejected. An inherited-variable control gives the fixture
a real external Git checkout; its complete tree stays byte-for-byte unchanged.
No real App write, webhook, secret, Cloudflare
routing or GitHub-hosted execution is part of this offline evidence.
