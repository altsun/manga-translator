# Staged attestation-only workflow (historical inert candidate)

The reviewed live-admission candidate is documented separately in [LIVE-ADMISSION.md](LIVE-ADMISSION.md). The historical file and verifier described below remain inert and unchanged.

This PR implements the next **offline** step of the #67 provenance contract.
The parseable `candidate.yml` is staged outside `.github/workflows`; neither
opening/merging this PR nor a push can execute it. Both jobs additionally
have explicit hard-failure activation barriers. This is NOT an enabled
workflow, a signing receipt, a migration to another production path, a
provider credential, or deployment permission. The historical `.109` #68
artifact remains verification-only; never relabel or attest it retrospectively.
No application version or existing workflow is changed.

## L3 scope and acceptance

- Only a protected `fork-main` push in this exact public repository would be
  eligible for a future activation. No pull-request, historical ref, dispatch,
  arbitrary candidate input, self-hosted runner, or retry is admitted.
- The checkout/build job would be read-only and use reviewed pinned actions.
  `pack.py` independently projects direct committed public source bytes,
  checks the exact Git checkout, version fields, fixed reviewed Node and
  dependency identities, and exact staged inventory; missing, extra,
  changed, nonregular, linked or oversized paths reject. Its fixed vendor
  layout must be reviewed again if dependencies change. The input is an
  already-staged clean isolated checkout; it is not a general file scanner.
- The staged handoff is one deterministic USTAR subject from the build job.
  The separate signer job would use only contents read, OIDC and attestation
  permission, no candidate checkout, no package install, no candidate code
  execution, no source push, publishing, provider calls or deployment. A
  same-run/first-attempt single artifact ID, explicit subject digest and
  transport digest are different identities; the inline inspector validates
  a bounded ZIP and a canonical sorted regular-file TAR without extracting
  arbitrary paths, and writes only the inspected subject in a fresh directory.
  The signer action is pinned and accepts only that exact path. The normalized
  build outputs are not independently authenticated receipts yet.
- Both activation barriers MUST remain until a new explicitly approved PR
  implements and verifies the live admission authority: exact source/tree,
  actual eligible version-only candidate and verified served baseline via
  existing release planner; exact latest Ubuntu/Windows **push** CI runs/jobs
  and attempts; exact original trusted build job ID and artifact-ID/run/attempt
  binding via official API; no stale/missing evidence; owner environment
  review and its real protection settings independently confirmed; independent
  consumer verification of the attestation and actual action semantics. A
  named environment alone is not evidence of approval protection. The
  workflow never changes `release-pages` rules, Cloudflare or the current
  production approval gate. No live signing is authorized by this PR.

## Reproduce

From repository root, on isolated Linux with Python 3 and PyYAML:

```sh
python3 -O verification/release-attestation-workflow/check.py
python3 verification/release-attestation-workflow/check.py
```

Author receipt on Linux, CPython 3.12.16, PyYAML 6.0.3, Git 2.56.1:
optimized test PASS, 3.725 s wall time; ordinary Python PASS, 3.235 s, exit 0; 256 structural policy worlds
with exactly one accepted row (8 single-bit guard mutations), 8 additional
schema/handoff controls, two explicit YAML refusal controls, 12 actual inline
ZIP/TAR/handoff process cases, and 9 real disposable Git projection cases. The independent oracle constructs
USTAR headers directly from POSIX byte offsets and padding, not `tarfile`
implementation output; the synthetic Git fixture labels its expected source
and the vendor byte projection before running the checker. The fixture separately enumerates all seven expected vendor paths; dropping
a required vendor mapping is detected. Both projections use the same reviewed
dependency layout assumption, not independent registry provenance. Content
pins bind the reviewed inline shell/Python, not proof of its semantics.
The positive handoff witness exercises actual staged inline code under `-O`;
no Python assertions are needed. Negative controls cover wrong IDs, attempt,
source, hash, extra ZIP file, trailing TAR bytes, wrong stamp and traversal
name; Git controls cover wrong source, changed, missing, extra and linked
members, wrong installed vendor identity, deleted vendor mapping and dirty checkout.

This bounded proof concerns staged structure and local normalized bytes, not
GitHub event trust, concurrent runner custody, actual ZIP transport or
Sigstore/OIDC verification. No real release candidate build, signed evidence,
protected environment, live transfer, deployment, or native Windows runner
was exercised. The POSIX-specific packer uses O_NONBLOCK and is only intended
for the proposed hosted Linux job. Do not treat this PR as passing release
admission or as a usable publication channel. Historical receipt #68 is not
changed. Future activation needs a separate implementation and review.

## Primary references

- [Artifact attestations for builds](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)
- [Pinned download-artifact v8.0.2 action contract](https://github.com/actions/download-artifact/blob/9000827ccba6bdab643e8b6fd33ac0654aef8333/action.yml)
- [Pinned attest v4.2.2](https://github.com/actions/attest/tree/1e69f48acb82d1966a394da916b4c1698aa569d6)
- [Release attestation design](../release-attestation-design/README.md)
