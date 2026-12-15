# AGENTS.md

## Mandatory rules

### Bump the version on every change

- Every change to any file in this repository (source code, documentation, configuration, or tests) must include a version bump in the same commit.
- Increase the PATCH version by default (for example, `0.13.1` -> `0.13.2`). Increase MINOR or MAJOR only when the change or the user's request warrants it.
- Keep `package.json` (`version`) and `src/version.js` (`APP_VERSION`) synchronized to the same SemVer value.
- Never commit a change without a version bump.
