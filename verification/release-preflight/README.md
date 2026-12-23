# Read-only release preflight

This L3 verification adds admission checks for a future protected release
workflow. It does **not** create a release, allocate a version, mint or store
credentials, move a Git ref, contact a service or change a deployment. Leave
`release-pages` locked until the writer and the provider cutover are reviewed
and proven separately. Expected transport is a trusted read-only GitHub caller;
the CLI validates scope and consistency, not the origin of arbitrary JSON.

## Lifecycle and input

1. Query the live Pages project (not the sandbox) to verify the currently
   deployed immutable commit SHA. Keep its receipt outside the checkout.
   Inspect the latest `fork-main` tip. If the served commit is already that
   tip, there is no pending version to allocate; do not invent a baseline.
2. Use the [existing release runbook](../../docs/release-version.md) to prepare
   and review the separate version-only commit. Normal PRs do not bump version.
   After the release commit lands, require that exact candidate's ordinary
   **push** CI on `fork-main`; PR CI and sandbox deployments are not substitutes.
3. Gather these JSON objects directly from GitHub's authenticated read-only REST
   endpoints for `altsun/manga-translator` (repository ID `1469579118`).
   Supply the **candidate SHA**, not a ref name:

   | JSON key | GitHub REST evidence |
   | --- | --- |
   | `runsBeforeJobs` | List runs of workflow ID `452272213` (`.github/workflows/ci.yml`), filtering `branch=fork-main`, `event=push`, `head_sha=CANDIDATE_SHA`, `per_page=100`. |
   | `attemptJobs` | List jobs for the selected `run_id` **and** `run_attempt`, not the generic job list. Pick greatest workflow `run_number` without filtering by conclusion. |
   | `runsAfterJobs` | Repeat the same run list after reading the jobs. |
   | `branch` | GET `branches/fork-main` after collecting CI evidence. |

   Preserve the response `total_count` fields. The contract intentionally
   rejects incomplete, oversized, duplicate and ambiguous lists, a non-current
   tip, a superseded attempt, or a missing/extra/unsuccessful build job. Do not
   supply a hand-edited repair to a failed receipt. A future workflow schema
   change (including multiple CI jobs) requires review of this bound contract.
4. In a trusted, clean checkout at the candidate, run:

   ```sh
   node scripts/release-preflight.mjs RELEASED_SHA CANDIDATE_SHA /outside-checkout/receipt.json
   ```

   Add the verified immutable cutover SHA as the final positional argument
   only for the legacy rollback case in the original runbook.
   `verified-snapshot-only` means the supplied CI snapshot matches the
   version-only Git change; it is not authorization or proof of a deployment.
5. Any future writer must independently re-read **both** live deployment
   baseline and `fork-main` before and again immediately prior to a permitted
   update, and recheck newest workflow run/attempt, target branch and approval.
   A missing/changed observation cancels admission. Serialize publishers and
   use exact expected old ref + non-force fast-forward. A local check cannot
   make GitHub and Cloudflare reads atomic or prevent a UI, API or concurrent
   actor from changing a remote service after the last observation.

## Verification and scope

Run `node verification/release-preflight/check.mjs` and the existing
`node verification/release-version/check.mjs`. No network, credentials or
real project content is required.

- The finite safety model forms the Boolean intersection of 13 independent
  abstract evidence domains. Invoke the implementation at every one of
  8,192 combinations; the derived sole admissible combination (all evidence
  domains true) is accepted. This demonstrates reachable accept and reject
  paths, not coverage of all JSON values.
- The append-history model uses the final appended state's outcome as the
  oracle for 27 three-run histories, permutes listed row order and confirms
  that successful older runs do not authorize release.
- 13 targeted rejection controls, 7 detected mutation counterexamples and
  4 real Git/CLI witnesses exercise scope, job/run binding, stale evidence,
  a non-release commit with green CI, valid version-only admission, and
  unchanged dirty checkout on refusal. The oracle and parser share only
  provider semantics and synthetic identity constants; fixture SHA and receipts
  are independently supplied, not derived from verifier output.
- **Limits:** no authenticated token exchange, GitHub workflow execution,
  app write, ruleset change, Cloudflare action, or release. A read-only
  schema replay of the public `d86dc1d` push CI matched run `51122342329`,
  attempt `1`, job `157870989609`; that replay confirms receipt shape only,
  and `d86dc1d` is **not** a version-only release candidate.

The optional [offline provider receipt binder](../release-provider-receipt/README.md)
compares separately collected production-origin, served-deployment and release-ref
observations with the same exact CI receipt. It is a local comparison, not publication.
