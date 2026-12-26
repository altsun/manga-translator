# AGENTS.md

## Mandatory rules

### Version is assigned in a dedicated release commit

- Normal PRs targeting `fork-main` do not change the application version, including PRs that change code or tests. Documentation and agent-guidance changes alone do not trigger a release.
- Batch merged code or test changes. Prepare the next release only after CI passes on the exact `fork-main` candidate. Use a separate `chore(release): bump version to X.Y.Z` commit. The release commit changes only `package.json`, `package-lock.json` and `src/version.js`; keep all four version fields synchronized.
- Increase PATCH by default; use MINOR or MAJOR only when explicitly planned. Do not bypass branch protection, force-push, release with stale evidence or infer deployed state from the version number.
- Follow [the artifact-first release runbook](docs/release-version.md). The reviewed version-only release commit is routine release intent; automatic publication remains disabled until the separately approved one-time repository flag and restricted production environment are configured. Keep Cloudflare Git production auto-deploy off; publish only the exact attested artifact after both main CI lanes pass. Unknown provider or rollback evidence must fail closed.
