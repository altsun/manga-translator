# GitHub Actions CI for the fork

The CI workflow runs one Ubuntu 24.04 job on Node 24 for pull requests
targeting `fork-main` and pushes to `fork-main`. Replaced runs on a ref
are canceled. It runs unit tests, formal verifiers, a synthetic cleanup
baseline and a development-only mask comparison in the runner’s Chrome,
and stages the static site. It does not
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
read-only job, checkout depth 2 and ordered command allowlist. The offline
diagnostic step requires the exact pull-request guard, merge-parent diff,
and pinned browser commands. Changes to the root npm manifest or lockfile
also run the diagnostic because it uses installed JSZip. Fifteen policy mutants reject
a wider target branch, `pull_request_target`, write permissions, retained
credentials, a missing verifier, a narrowed browser corpus, a comparison redirected to holdout, full checkout
history, a missing or widened diagnostic guard, bypassed change detection,
a missing diagnostic step or npm dependency input, and a publish step. An
independent temporary Git history exercises nine path/first-parent cases,
including each dependency-only change, unrelated files, a missing first
parent, and a merge where omitting the first-parent rule skips the check.

Run the checker offline with Python/PyYAML to reproduce all 80 states and
nine Git path cases and fifteen policy mutants (requires `git`).

This is a bounded configuration check, not a model of GitHub's event
delivery or Cloudflare. It does not establish browser rendering, actual
OCR, provider availability, or that GitHub Actions has been enabled for
the fork. The workflow run for the PR is separate acceptance evidence.
