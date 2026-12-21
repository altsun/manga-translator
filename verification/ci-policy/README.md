# GitHub Actions CI for the fork

The CI workflow runs one Ubuntu 24.04 job on Node 24 for pull requests
targeting `fork-main` and pushes to `fork-main`. Replaced runs on a ref
are canceled. It runs unit tests, formal verifiers, a synthetic cleanup
baseline and development-only line-aware and contrast-segmentation mask
comparisons in the runner’s Chrome, and stages the static site. It does not
upload or deploy the site. It installs the pinned npm lock without
lifecycle scripts and uses read-only permissions and no persisted checkout
token or OCR/API keys.
The fork's existing Cloudflare production integration is independent:
merging into `fork-main` may still trigger Cloudflare. Keep `main` for
upstream synchronization.

## Bounded policy verification

Run `python3 verification/ci-policy/check.py` with PyYAML 6 installed.
The checker parses the committed YAML, exhausts 80 event/base/head
combinations against the intended event policy, and asserts the exact
read-only job and ordered command allowlist. Twenty-two negative controls reject
a wider target branch, `pull_request_target`, write permissions, retained
credentials, a missing verifier, a narrowed browser corpus, a comparison
redirected to holdout, removed comparison steps, a baseline substitution, a
removed mutation control, a publish step, an unbounded checkout, or a missing, widened,
misdirected or weakened offline diagnostic step. An independent Git fixture checks
nine path and first-parent witnesses, including a missing parent and meaningful
interruptions when a required dependency path is removed from the gate.

Run the checker offline with Python/PyYAML to reproduce all 80 event/branch states, nine Git path cases and 22 rejected mutants.

This is a bounded configuration check, not a model of GitHub's event
delivery or Cloudflare. It does not establish browser rendering, actual
OCR, provider availability, or that GitHub Actions has been enabled for
the fork. The workflow run for the PR is separate acceptance evidence.

The workspace page-ID regression reuses the installed Chrome/ChromeDriver
runner on the existing event/branch policy; removing it or substituting the
unrelated cleanup benchmark is rejected by the workflow checker.
