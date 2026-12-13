# GitHub Actions CI for the fork

The CI workflow runs one Ubuntu 24.04 job on Node 24 for pull requests
targeting `fork-main` and pushes to `fork-main`. Replaced runs on a ref
are canceled. It runs unit tests, the ink-mask, translation-display and
hosting verifiers, then stages the actual static site. It neither uploads
nor deploys that output. It uses read-only repository permissions, no
persisted checkout token, no dependency install, and no OCR/API keys.
The fork's existing Cloudflare production integration is independent:
merging into `fork-main` may still trigger Cloudflare. Keep `main` for
upstream synchronization.

## Bounded policy verification

Run `python3 verification/ci-policy/check.py` with PyYAML 6 installed.
The checker parses the committed YAML, exhausts 80 event/base/head
combinations against the intended event policy, and asserts the exact
read-only job and ordered command allowlist. Six negative controls reject
a wider target branch, `pull_request_target`, write permissions, retained
credentials, a missing verifier, and a publish step.

All 80 states and six negative controls passed offline with Python/PyYAML.
The five product commands also passed locally on Node 24.24.0.

This is a bounded configuration check, not a model of GitHub's event
delivery or Cloudflare. It does not establish browser rendering, actual
OCR, provider availability, or that GitHub Actions has been enabled for
the fork. The workflow run for the PR is separate acceptance evidence.
