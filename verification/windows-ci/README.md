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

The executable specification uses a deliberately restricted canonical workflow profile. On the assumed GitHub Actions semantics (steps execute sequentially, omitted `if` uses `success()`, and step errors are not ignored), a green Windows job witnesses every required stage in the locked order. Independent cardinality oracle: a subset of distinct required stage indices contains all stages exactly when its size is eight. Enumerate all 256 stage subsets; the complete sequence is the one non-vacuous witness, and all 255 omissions must reject. Verify LF and CRLF positive controls and 14 targeted negative/mutation controls for bypass, wrong runner, job timeout, concurrency, altered triggers, permissions, pins, a disabled build and order. The profile is stricter than YAML and rejects other spellings rather than trying to interpret arbitrary YAML.

Offline with Node 24.24.0 against base `625728275351f0b7e4b2fcc804934d4ff06c9b84`: profile model, both line endings and all 14 controls PASS. An independent PyYAML 6.0.3 structured parse corroborated the two events, one job, eight ordered stages with no per-stage skip/override, credential policy and shared Node pin. This is a validation of the workflow description, not a proof of GitHub scheduling, the host image, shell/toolchain behavior, or runtime success. Hosted Windows/full suite/static build on this candidate: NOT RUN until a published PR's exact workflow run passes; keep that separate from static acceptance.
