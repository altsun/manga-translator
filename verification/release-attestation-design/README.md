# Offline-only GitHub build provenance design

This is a proposed **contract fixture**, not a GitHub workflow. It lives
outside `.github/workflows` and uses a deliberately non-executable JSON
shape with no `on`, Actions `jobs`, command, token, publisher, transport
implementation or deployment. It changes neither release routing, ordinary
CI, repository rulesets, Cloudflare, nor the version. No attestation was
made, uploaded or verified. The existing #65 fixture binder, release
planner and provider receipt gates are unchanged.

GitHub documents public repository support and recommends the current
[`actions/attest` interface](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations#generating-build-provenance-for-binaries)
for new work, rather than [the compatibility wrapper](https://github.com/actions/attest-build-provenance).
The proposed action pin resolves to [upstream v4.2.2](https://github.com/actions/attest/tree/1e69f48acb82d1966a394da916b4c1698aa569d6);
reviews of future action changes are separate. A successful artifact
attestation would be a repository-associated provenance record, **not**
release approval, a provider deployment receipt, or publication authority.

## Trust contract to assess before any implementation

- Only a protected, same-repository `push` to `refs/heads/fork-main` is
  contemplated. Repository numeric identity, visibility, ref and approved
  workflow path are fixed. Event SHA, current tip, trusted workflow revision
  and exact clean checkout SHA/tree must agree; independently check the lock
  bytes and the committed `.node-version` before running eligible packaging.
  No PR, fork, `pull_request_target`, caller-supplied ref, separate run or
  historical relabeling is admitted. The current design SHA is review
  context, not a new source for an older artifact. Only the existing
  version-only release gate could nominate a future candidate.
- Build on a GitHub-hosted Linux runner with **contents read only**, checkout
  credential persistence disabled and reviewed action pins. Require actual
  Node 24.22.3 when that is the approved source pin and an immutable locked
  dependency install with lifecycle scripts disabled. Ordinary Ubuntu and
  Windows checks remain separate prerequisites: exact candidate and distinct
  independently identified runs/jobs, current attempts only, completed success,
  not PR tests or a replacement attestation job. The normalized CI records in
  this fixture are synthetic and do not retrieve or authenticate run logs.
- The build owns the artifact bytes. For a real implementation a trusted
  handoff must carry the same-run, same-attempt build job and one exact
  artifact ID to the attestation stage. This design does **not** implement
  that transfer or assume it exists. The attester would use a separate
  GitHub-hosted job with owner review of the exact source and subject and
  only the official minimum `contents: read`, `id-token: write`,
  `attestations: write` permissions at that job. It must not checkout or
  execute candidate code; trusted inspection of the exact archive is an
  independent prerequisite. No generic subject discovery, globs, registry
  publishing, package write, ref writes or deploy capability. Event,
  repository/workflow SHA, hosted execution, same-run artifact identity and
  exact subject digest still need independent [consumer verification](https://cli.github.com/manual/gh_attestation_verify)
  before external reliance. The fixture only compares supplied assertions
  and cannot authenticate them or prove hosted environment protections.
- One explicit deterministic inner archive with an allowlisted static
  output root, including `index.html` and `_headers`, is the only
  possible subject. Verify per-file bytes from independent trusted staged
  source/vendor inventory, no private projects, source archives, keys,
  hidden input, symlinks, substitutions or extra files. The synthetic
  proof includes a deterministic USTAR archive with fixed metadata and
  checks path ordering, file types, checksum, padding, declared sizes and
  exact terminal blocks, reading in memory and never extracting it. Its
  SHA-256 is the attestation subject. #65's canonical uncompressed payload
  and ordered file-manifest hashes remain separate evidence. An eventual
  service's outer transport digest is not any of those identities and is
  not accepted as the subject; the fixture models that with a deliberately
  distinct synthetic value, not a real ZIP or hosted transfer. The small
  checked format is not a general production archive extractor or project
  data scanner.

At exact design source `3c2244411011bfcb69e3478fcaa5564770d34343`, the
existing [Ubuntu](https://github.com/altsun/manga-translator/actions/runs/51360076466/job/158677729500)
and [Windows](https://github.com/altsun/manga-translator/actions/runs/51360076439/job/158677729580)
jobs supplied Node 24.22.3/static-build evidence for that **exact** revision.
No build provenance or retained attestation subject is asserted for those
jobs. That evidence cannot relabel the independently built .109 archive
from `96bb8170966ce3062b6455a82a6588fea373320b` or upgrade its same-host
non-pinned Node receipt into pinned hosted provenance.

## Verification and approvals

Run `node verification/release-attestation-design/check.mjs` on Node 24.
This L3 synthetic verification exhausts 16,384 trust combinations with one
independently labeled all-good row, 28 targeted controls, 11 actual byte
archive negatives, and 10 guard-removal mutants. The independent #65 payload
and manifest oracle uses the authored sorted plain-text fixture rather than
derived parsed entries. Python's standard tar parser separately read the
6,144-byte USTAR on Linux as five regular members with fixed modes and metadata;
its independent SHA-256 was
`d74fc975dba34e64c9becc9a1192ff1cf19df536829d56be4d22bd255d4e4a43`.
The finite data model does not establish arbitrary GitHub semantics, genuine
OIDC identity, production artifact safety, runner carriage or snapshot
atomicity. No full hosted CI or real upload was performed for this fixture.

Review the exact contract, independent verifier/runner trust, retention and
exposure of the public-only archive, the precise native handoff design and
permissions, and the owner approval environment before asking to enable any
hosted build or attestation. Enabling a workflow, creating any actual
attestation record and production publication are separate decisions.
Production remains outside this work; previously denied controls are not
changed or bypassed.
