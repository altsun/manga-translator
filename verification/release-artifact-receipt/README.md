# Offline artifact-first release evidence prototype

**L3: release authorization evidence and artifact identity.** This is a
provider-neutral, read-only synthetic proof, not a publisher, signing
facility, GitHub/Sigstore attestation, live deployment decision or migration
plan. The existing release planner and [D/R/C provider binder](../release-provider-receipt/README.md)
are unchanged and still apply independently. No production environment,
configuration edit, preview, branch operation, provider credential or rollback
operation is supported. A normalized fixture intent other than
`inspect-forward-release-artifact` in `offline-artifact-fixture` is refused.

## Artifact and trust boundary

- Model one enumerated static output artifact rooted at its actual content
  root, with `index.html`, `_headers` and the independently approved direct
  `src/` / `vendor/` members. Pass entries with `kind: 'regular-file'` and
  materialized Node Buffers as `bytes`. Read a separate exact path inventory
  from the reviewed source/build policy, not from artifact metadata. Reject
  wrong root, unknown paths, duplicates (including case-fold aliases in the
  inventory), absolute/traversal paths, symlinks, nonregular/unsupported byte
  values, missing/extra entries and size abuse (128 paths, 8 MiB per file,
  32 MiB total). The boundary is normalized file snapshots, **not** a ZIP/TAR
  decoder or safe extractor. A later adapter must independently reject
  unsafe archive structure/links/multiformats before normalization; it may
  never silently flatten, deduplicate or omit. The fixture collector is
  only for its own private, stable directory and is not such an adapter.
- Compute two separate SHA-256 digests locally using sorted, exact
  ASCII path ordering. The payload digest starts with
  `manga-static-artifact-payload-v1\n` and then concatenates per-file
  `ASCII(pathLength:path:byteLength:)` followed by that file's exact bytes.
  The manifest digest starts with `manga-static-artifact-manifest-v1\n` and
  then JSON-encodes sorted `[path, byteLength, fileSHA256]` rows plus LF.
  This binds the file bytes and layout, including `_headers`; it is not a
  provider transport ZIP hash, name, compression recipe, or upload receipt.
  It cannot establish HTTP/CDN bytes, header semantics or browser behavior.
- `source` is normalized trusted Git observation with numeric repository,
  full commit and tree, expected paths, baseline SHA and independently
  observed strict descendant relation in the fixture. `proof` is a **test
  double** for an independently authenticated external verifier's result.
  It records the exact source, build checkout SHA and tree, both digests,
  the exact two workflow/run/attempt/job identities, and `verifiedAt`.
  JSON saying “verified-fixture” does not authenticate anything. Never
  produce those inputs from a candidate or accept arbitrary submitted JSON
  as trusted observations. This prototype intentionally has no attestation
  client, signature keys, runtime credential input, native artifact, signing
  service, cryptographic assurance claim or GitHub workflow mutation.
- `before` and `after` bracket explicit `approval`. Each contains normalized
  repository/environment/intent, baseline, revision, approval ID and
  `unused` state, observation time, and two official-shaped CI snapshots.
  The Ubuntu check reuses the existing release CI reader. Windows independently
  requires workflow ID `465186990`, path `.github/workflows/windows-ci.yml`,
  actual `push` to the exact `fork-main` SHA, latest complete successful
  run and job, and unchanged bracketed attempt. Both normalize branch
  repository provenance and exact source tree independently. The two
  workflow lanes must have distinct global run IDs and distinct job IDs
  in each observation; matching attempt numbers for separate runs are valid. No ties to
  PR CI, PR merge-ref source, older attempts, artifact names, or version UI.
  The existing live workflow publishes no staged `.hosting-dist` artifact
  receipt for this prototype; all observed fixture runs are synthetic.
- `approval` binds ID, environment, intent, exact source and digests, current
  baseline commit/tree, state revision, both exact CI identities, and creation
  and expiry time. Require proof and first observation strictly before the
  approval (proof may match first observation time), a second observation
  strictly afterwards, and a fresh, unexpired result. Unknown, revoked,
  consumed, changed or stale state fails closed. Replay of a previously
  consumed/retired approval is detected only if the independent state
  authority reports it. Repeating identical trusted “unused” observations
  intentionally repeats inspection; this module does not record or atomically
  consume state. Never use the output as a credential or a write permit.
- `rollback` is separate known-good *fixture evidence*, not rollback
  permission. It binds the separately normalized baseline SHA/tree and its
  expected paths, provides actual retained regular bytes distinct from the
  forward artifact, and covers the approval window. Missing, expired,
  same-byte, or changed prior bytes refuse. The claimed availability time is
  not proof of future retention or deployed baseline. An actual rollback
  intent requires its own approvals outside this prototype and is refused.

## Verification

Run `node verification/release-artifact-receipt/check.mjs` from the repository
root using Node 24. No external dependencies, fixtures, network or secrets.
On Linux the checker passed 16,384 Boolean authorization worlds (one accepts),
64 inventory worlds (unchanged and full label rotation preserve the set; only
unchanged matches the approved payload), 29 targeted receipt controls and
11 guard-removal mutants. Independent expected digests derive from a
separately authored ordered text tuple, not discovery or binder output.
Controls include actual private fixture directories, missing/extra files,
an actual symlink on Linux (synthetic type refusal on Windows), wrong CI
event, attempt/job and checkout mismatch, independent cross-lane run and
job ID collisions, a valid matching-attempt example, stale/replay metadata,
and missing/expired or changed rollback bytes. Expected fixture payload SHA-256:
`4f8275b06d70fd1c8975d49c03b15747cd947540c878b2baaab499bcdfb7bf4a`.
Expected file manifest SHA-256:
`079754eb7960221fcedfc8386eff212163288d819d926d57dc7accf55b8d6576`.

These are bounded offline claims, not verification of arbitrary archives,
trusted input provenance, current provider state, live transition safety,
checkout process custody, authenticated approval, real rollback readiness,
or rollout. Native Windows and hosted CI are not part of this run. Production
rules and approval remain unchanged; migration is out of scope.
