# Node tooling policy evidence

Run on Node 24: `node verification/node-runtime/check.mjs`.
The Node version requirement applies to development and static-build tooling, not
to runtime use of the built app in a browser.

Risk: moderate; an incorrect floor can break installs/builds. Invariant: a
canonical stable version is supported exactly on the interval [24.0.0, 25.0.0).
The first coordinate determines this half-open interval under lexicographic
version order. This argument covers canonical nonnegative integer tuples; the
bounded model independently matches the implementation against 528 canonical
tuples (major 0–32; minor and patch in 0, 1, 24, 999). Hand-written malformed,
unsupported, and allowed inputs include both boundaries. Twenty targeted
mutations must fail on the intended assertion, including accidental admission of
Node 26, pin/manifest/lock divergence, bare CRs, and removal or duplication of
npm installation guards.

The checker accepts each of 16 equivalent LF/CRLF combinations across the four
tracked metadata files. It collapses only CRLF pairs and rejects lone CRs; the
actual Node version value is still strict. An independently indexed oracle
compares all 3,110 ordered combinations of up to four npm records (including
conflicting and repeated settings), with or without a final LF. No fallback
config or environment override is implied by this repository-file check.

This checks metadata and policy, not whether every v24 patch version or platform
can build the application. No hosted Pages environment or deployment is tested.
A configured provider-side override can still supersede the repository pin and
must be checked against actual preview build evidence before rollout.

Also run `python verification/ci-policy/check.py` (requires preinstalled PyYAML).
It maintains the existing event matrix and rejects the previous inline pin and
an unreviewed version-file route. The existing browser dependency verifier
also requires lifecycle scripts to stay disabled with strict engines enabled.
