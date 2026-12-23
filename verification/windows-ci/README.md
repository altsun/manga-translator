# Hosted Windows CI acceptance

Risk L3: this adds acceptance evidence for native Git and CRLF regressions; it must not change the existing Ubuntu/Chrome or production release gates.

## Contract and boundary

- GitHub-hosted `windows-2025`, one ten-minute job on normal pull requests to `fork-main` and pushes to `fork-main`. No path filters, manual dispatch, deployment, artifacts, time/skip overrides, secrets, persistent checkout credentials, or cross-workflow concurrency cancellation.
- Use the existing action SHA pins, the existing `.node-version` (24.22.3 at the base), and a locked npm install with scripts, audit, fund and setup-node package caching off. Run each command alone under Windows `cmd`. Git-backed checks use the host's Git for Windows with disposable test repositories.
- Run the native unit command (including the release-version child process), the full formal suite (including release-provider Git witnesses and LF/CRLF heart-mutation controls), the Pages Git-provenance verifier, and a local static build. No Chrome/model/cache benchmark is repeated on Windows. The unchanged Ubuntu workflow still covers its existing browser and release gates.
- This is a new, distinct workflow because the existing release-evidence verifier identifies the Ubuntu workflow and its build job, and the runtime verifier expects exactly one Node setup in that file. No branch-protection settings are changed. A repository administrator may separately require this Windows check after verifying its exact hosted run.
- The 10-minute job ceiling leaves room for setup, locked install and synthetic verification (previous native formal suite ~60s; release-version test ~33s on the tested machine). It does not override or suppress the test's own timeout, and those older timings do not predict hosted duration or billing. A separate timing PR should land first.

## Reproduce and interpret

From a checkout of the candidate, run:

```sh
node verification/windows-ci/check.mjs
```

The executable specification uses a deliberately restricted canonical workflow profile. On the assumed GitHub Actions semantics (steps execute sequentially, omitted `if` uses `success()`, and step errors are not ignored), a green Windows job witnesses every required stage in the locked order. Independent cardinality oracle: a subset of distinct required stage indices contains all stages exactly when its size is eight. Enumerate all 256 stage subsets; the complete sequence is the one non-vacuous witness, and all 255 omissions must reject. Verify LF and CRLF positive controls and 16 targeted negative/mutation controls for bypass, wrong runner, job timeout, concurrency, altered triggers, permissions, substitutions of both action SHA pins, a disabled build and order. The profile is stricter than YAML and rejects other spellings rather than trying to interpret arbitrary YAML.

Offline with Node 24.24.0 against base `625728275351f0b7e4b2fcc804934d4ff06c9b84`: profile model, both line endings and all 16 controls PASS. An independent PyYAML 6.0.3 structured parse corroborated the two events, one job, eight ordered stages with no per-stage skip/override, credential policy and shared Node pin. This is a validation of the workflow description, not a proof of GitHub scheduling, the host image, shell/toolchain behavior, or runtime success. Hosted Windows/full suite/static build on this candidate: NOT RUN until a published PR's exact workflow run passes; keep that separate from static acceptance.

## Hosted Windows failure investigation (23 Dec 2026)

Original #59 head `c508c1147f2763b84b5afc519504b9cc1881ef3a`, run
`51294627413`, job `158454159019`: locked install, Windows unit and full
formal stages passed; `npm run verify:pages` failed at the first clean
synthetic Git fixture, which reported a null build commit rather than its
expected full commit SHA. Static build was skipped. Hosted Node 24.22.3 and
Git 2.56.1.windows.2; the root cause is not yet established.

The diagnostic is verification-only. `traceFixtureGit` wraps the first
synthetic stage call and forwards the same receiver/arguments once,
returns/rethrows the identical result/error, restores the original builtin
binding even on exception, and cannot turn a null build stamp into success.
`checkObserver` contains success/error identity, observer-failure and
restoration controls. The diagnostic is emitted only when the existing
assertion or operation fails; it emits fixed phase labels and bounded counts,
booleans or error class, not raw Git output, config/environment values,
credentials or file paths. The existing Pages gate is not suppressed and
production staging source is unchanged.

Native MSI Node 24.22.1/Git 2.45.2.windows.1, exact integrated candidate tree
`3c6600e9de45b15e326c2f5e5c68c29e5482384a` against main
`0b4cd878359e78229b8565d4c7758973979d6724`: `node verification/windows-ci/check.mjs`
exit 0 (256 subsets, both LF and CRLF, 16 refusals including both SHA pins);
`npm.cmd run verify:pages` exit 0 (19 staging observations, 15 menu controls,
3 distinct commits, 4 rejected metadata mutations; observer controls pass).
Linux Node 24.24.0/Git 2.56.1 replay also passed. The MSI Git version differs
from the hosted failing runner; this is a diagnostic, not a claimed hosted
fix. Keep the actual gate required for the workflow to go green; inspect
only the bounded diagnostic line on the next exact free hosted run.
