# AGENTS.md

## Mandatory rules

### Bump the version only for code or test changes

- A commit that changes code or tests must include a version bump in the same commit, even if it also changes documentation or agent instructions.
- Do not bump the version for documentation-only or agent-instructions-only changes. This includes changes to this file.
- Increase the PATCH version by default (for example, `0.14.24` → `0.14.25`). Increase MINOR or MAJOR only when the change or the user's request warrants it.
- Keep `package.json` (`version`) and `src/version.js` (`APP_VERSION`) synchronized to the same SemVer value.
