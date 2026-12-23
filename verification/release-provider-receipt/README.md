# Offline production receipt binder

Use the existing [release planner](../../docs/release-version.md), [CI
preflight](../release-preflight/README.md), and [local promotion rehearsal](../release-promotion/README.md).
This binder adds only the missing comparison of approved hosting evidence and
runtime metadata with the Git and CI evidence. It is **read-only**: no network
code, credential, settings change, ref update, deploy, rollback, or automatic
release approval. It does not change the version.

Three distinct positions matter:

- **D** = verified currently served production deployment ID and full source
  SHA, cross-checked against independent same-origin public build metadata
  and historical Git source version.
- **R** = exact current Git `refs/heads/release-pages` SHA, captured from the
  verified repository and later usable only as the expected old OID.
- **C** = current `fork-main` SHA of the version-only release candidate, with
  exact push CI. It must not equal R.

For ordinary release admission, require D = R. A rollback or a failed
previous promotion can leave D and R different. This binder stops in either
case even when a caller supplies a consistent divergent observation. It does
not reinterpret R as the served baseline, move R backwards, invent a new
version, or make another release candidate eligible. Keep the immutable
evidence and hand off for separately approved recovery.

## Normalized inputs and invocation

A trusted caller first obtains independent official GitHub and Pages
evidence and checks the app metadata on the expected production origin.
The approval identifies the exact authorized proposal, not merely a
version string. In a trusted, clean checkout of C with enough immutable
first-parent history, call the JavaScript module:

```js
import { verifyProviderBoundRelease } from './scripts/release-provider-receipt.mjs';
const result = verifyProviderBoundRelease(root, approval, before, after);
```

| Input | Fields |
| --- | --- |
| `approval` | Exact `projectId`, canonical HTTPS `origin`, `candidate` (C), `candidateVersion`, `targetOldSha` (R), `served: {id,sha,version}` (D), `ci: {runId,attempt,jobId}`; optional independently identified legacy `cutover` SHA. |
| Each observation's `project` | Verified provider `cloudflare-pages`, `id`, `origin`, linked numeric `repositoryId`, `productionBranch`, `productionBuildsEnabled`, and independent confirmation `forkMainProductionBuildsDisabled`. Unknown routing values are not true. |
| `served` | Immutable `id`, projectId, full `sha`, `environment: 'production'`, `status: 'success'` for the **currently served** production deployment. A newer failed build or arbitrary older deployment from a provider listing is not the served deployment. |
| `publicBuild` | Independently read `origin`, full `sha`, and `version` on that same origin. A short menu SHA, stale CDN response, unavailable metadata, preview origin, or guessed version is not sufficient. |
| `target`, `ci` | Exact numeric `repositoryId`, named release ref and old SHA from that repository (never a fork); original #51 exact push-CI observations (`branch`, `runsBeforeJobs`, `attemptJobs`, `runsAfterJobs`), plus exact normalized numeric `branch.repositoryId` from the branch observation's authenticated source context. The raw #51 parser contract is unchanged. |

Use independently authenticated, complete and fresh observations both
before approval and after approval, immediately before a later authorized
promotion. This module compares supplied values; it cannot authenticate JSON,
prove freshness/edge cache provenance or enforce the order of network reads. A
matching ref name or SHA alone does not prove repository identity.
It checks build/source identity, not that the deployed bytes are identical to
a CI artifact. No documented guarantee here makes GitHub and Cloudflare
observations atomic. Continue to require repository-owner approval and
protected non-force fast-forward with exact-old-OID, plus independent
post-push provider/production SHA, build and browser acceptance. The output
is a snapshot only and is never permission to create a release or cut over
production. No live provider receipt schema or setting is assumed by this
module; normalizing those official observations is separate acceptance work.

## Verification

Normal CI runs this checker through `npm run verify:formal`. To reproduce
just the release-specific checks from the repository root:

The native Git fixture and provider verifier use an owned empty temporary
global config (not a platform null device). The Git checks and child release
planner inherit no ambient Git overrides. The fixture includes an invalid
ambient config and confirms that exact-source verification is unchanged.
This is process isolation, not a change to the repository or provider policy.

```sh
node verification/release-provider-receipt/check.mjs
node verification/release-preflight/check.mjs
node verification/release-promotion/check.mjs
node verification/release-version/check.mjs
```

The independent singleton oracle admits only the authored all-valid state
of the 16-domain Boolean model (65,536 concrete comparisons). Fourteen targeted
controls include coherent rollback and failed-promotion divergence, newer
CI attempt, distinct same-SHA deployment, invalid origin and missing verified
identity, and same-name/same-SHA release ref and fork-main branch from the wrong repository. Seven guard-removal mutants must admit their corresponding rejected
counterexample. Five disposable Git witnesses cover version-only acceptance,
ordinary code rejection despite green CI, approved-version mismatch, a false
served version from both normalized data sources, and unchanged dirty checkout
on refusal. The model does not claim exhaustive JSON, Cloudflare, or production
behavior. No provider API or real App credential is required.
