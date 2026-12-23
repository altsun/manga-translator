# Isolated promotion rehearsal (no credential or deployment)

This L3 orchestration rehearsal is for the planned release-only branch. It adds
**no live publisher**, token generator, network transport, workflow permission
or deployment. The ordinary formal CI can run it without secrets. It exercises
the existing exact receipt and version-only validators together with synthetic
approval and credential callbacks and local Git compare-and-advance.

Run `node verification/release-promotion/check.mjs`. Expected: 128 bounded
admission worlds (one accepts); one real receipt-shape PR-only rejection
before a mock credential, local Git fast-forward, concurrent-reference and
non-fast-forward controls, plus one positive and three negative version-only
admission controls on a disposable real Git repository. The independent oracle
is the explicitly all-valid state, independently generated expected three-file
version delta, and actual Git reference observation. Run `node verification/release-promotion/check-mutations.mjs`: a copied valid verifier passes and three orchestration guard mutants are rejected by assertion failure. No private project inputs.

`receipts.json` is a minimal projection of public GitHub Actions receipts,
collected 2026-12-23: push 51226245811/attempt 1/job 158228243295
(SHA 5afaad0fb816299fc5002800ace8197937e98d4d) and PR 51240949834/attempt
1/job 158276985666 (SHA ec7492cd4f833aa485f3a681b93e3db5cc449994). Both have
a successful build job with the same name. For the models and local Git tests
only, the branch observation, receipt SHAs and selected attempt numbers are
explicit synthetic inputs. These are not deployable receipts.

A separate hosted rehearsal is required before production: an independently
protected environment and scoped publisher identity; exact live observations
before approval and again after approval; current protected ref and deployed
baseline; no force updates or bypass of the CI integrity rule; exact candidate
and provider receipt after a successful ref advance; rollback rehearsal. The
local compare-and-advance proves only the disposable Git behavior. It does not
prove that cloud providers expose an atomic cross-service transaction or that
a GitHub App identity can update the protected remote. It must not be deployed.
