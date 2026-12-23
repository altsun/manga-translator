# Disposable version-only Pages exercise

This fixture exists only on the dedicated sandbox candidate branch. It creates
one eligible **test** change after the source baseline, not a product feature.
It must not merge back to fork-main.

- A source baseline: `a15c7b3c1b50c5e19a058772a2f3f0aa52d27d7d`, version `0.14.106`.
- S: sandbox-only CI and artifact fixture (this commit).
- B: one normal `chore(release): bump version to 0.14.107` commit, changing
  `package.json`, `package-lock.json`, and `src/version.js` only.

The uniquely scoped workflow verifies B from A with the existing version-only
planner, then runs unit/formal/staging checks and one complete app build.
Its artifact checker compares an independently supplied exact SHA and
version with the full public build module, app version, and isolation headers.
The expected public root excludes verifier inputs. The 32-world bounded
fixture admits one known-good state and rejects ID shortening, stale ID,
version, isolation header, and root changes, with four additional controls.
Run `node verification/sandbox-pages-release/check.mjs --proof` locally.

This job is **sandbox CI**, not a successful `fork-main` push CI receipt, an
approval through the provider binder, or a remote deployment. A real Pages
acceptance still needs separately authorized sandbox settings, a verified
baseline deployment ID, the candidate’s successful sandbox CI/approval,
full same-origin artifact identities, synthetic workspace checks, and a
provider rollback that leaves the Git ref untouched. Never rewind Git.
