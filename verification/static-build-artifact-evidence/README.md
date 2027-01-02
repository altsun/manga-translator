# Static build verification artifact (one owner PR, not a release)

**Risk L3: artifact/evidence integrity.** No application, version, existing
CI, Release, Pages, CD, activation, credentials, secrets, attestation, or
permission changes. This is not the immutable `manga-static.tar` release asset
and must never be used as an authorized release input. The existing normal CI
builds static output but does not retain it; the historical 0.14.109 workflow
has its own immutable old base/branch scope. Neither is modified. The existing
release-attestation workflow remains version-path push-only on `fork-main`
(`package.json`, `package-lock.json`, `src/version.js`); none changes here.

The new workflow runs only on the initially opened, attempt-one, same-repo
owner-authored public PR for the fixed base and branch below. It uses existing
pinned checkout/setup-node/upload-artifact actions, `contents: read`, no
credential persistence, no environment, write permission, Release API or
manual/schedule trigger. It checks out the reviewed PR verifier and the exact
accepted **source** commit separately. Normal hosted `npm ci` uses the existing
lock, public npm registry and ignored scripts; no application runtime, browser,
model, real data or provider is invoked. The ordinary existing CI remains
applicable. No hosted run or storage transfer is claimed by this source proof.
The only intended new storage is one public-source verification artifact with
one-day retention; no spending or budget change. The PR-opened/path/exact-base
scope is intentionally one-time and not a general future artifact publisher.

- Owner ID `23631165`, repository `altsun/manga-translator` ID `1469579118`, public.
- Fixed PR head branch `mana/static-build-artifact-evidence-once-20270102`.
- Source/base `8b4adc3c22bc7cc9a24c760741aba03d0ae34d25`, tree
  `120f1a43e724df17a3d75fdd4b26154da48363c8`, lock blob
  `c753379324647d792ecf6dcdd4dbe15009c99f2e`, version 0.14.119, Node 24.22.3.

## Rerunnable verification

From the exact candidate source, in an isolated environment with existing
Python and PyYAML (only the offline YAML checker needs PyYAML; not a new project
dependency):

```sh
python -IB verification/static-build-artifact-evidence/check-policy.py
python -IBO verification/static-build-artifact-evidence/check-policy.py
python -IB verification/static-build-artifact-evidence/build.py --self-test
python -IBO verification/static-build-artifact-evidence/build.py --self-test
```

Independent literal workflow contract: exact triggers, reads-only permission,
fixed typed 14 guard predicates, pinned action refs, exact checkout/build
commands and explicit verification-only output paths. The strict YAML checker
rejects duplicate mapping keys, aliases, anchors and tags. Exhaust the typed
14-bit requirement space: 16,384 worlds, one complete admission, FP/FN 0/0,
14 omission witnesses, 16 workflow semantic mutants and three malformed YAML
negative controls. This is a bounded typed oracle on the exact parsed workflow,
not proof of GitHub expression evaluation, actor authenticity, current hosted
entitlement, job execution, or authorization. The actual hosted job context and
storage receipt must be independently observed after any authorized run.

Independent archive/stage controls: two literal archive positives, five distinct
archive negatives, one stage positive and two stage negatives, FP/FN 0/0; four
actual source omission mutants for archive bytes, mode, inventory and stage
content. No extraction to arbitrary paths; fixed source inventory, selected
seven existing vendor asset/notice digests, bounded stage and tar, deterministic
member order/mode/mtime/uid/gid, actual staged commit stamp, and exact byte
comparison. Output uses exclusive new directory/files, never overwrites an
existing artifact. Actual checks validate content, not a name or digest alone.

Observed offline controls, normal and optimized, each exit 0:

- Windows Python 3.12.0/PyYAML 6.0.5, both scripts/modes PASS.
- WSL Python 3.15.3/PyYAML 6.0.4, both scripts/modes PASS, isolated network
  namespace. WSL does not have exact Node 24.22.3, actual WSL build NOT RUN;
  no tool or dependency installation. No user source or data modified.

### Actual local build-only proof

For a disposable fresh workspace, an exact clean source checkout in sibling
`source/`, with the existing pinned browser package files already available and
no `.hosting-dist` or `evidence-static`, use the existing exact Node 24.22.3:

```sh
python -IB /path/to/reviewed/verification/static-build-artifact-evidence/build.py --local
```

This invokes only `node scripts/prepare-pages.mjs` twice from the exact source;
only a newly owned staging directory is replaced. All selected committed blobs
and vendor bytes are independently checked, including the exact local build
stamp equal to the current source commit. The local mode writes no hosted run
claim. Actual native Windows run exit 0/stderr empty, exact source clean after
build. Same-source output inventory 64 files, two identical builds, independent
archive member readback and separate file checksum readback PASS. Only the nine
previously verified local vendor inputs (manifests, browser files and notices)
were copied; no local npm install or external acquisition.

Local nonrelease output (not committed, not transferred/uploaded):

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `static-stage-verification-only.tar` | 1525760 | `6c539e647b2f235ca97668bc0760fe23a0b745447483124b787fbb6a338c6732` |
| `manifest.json` | 8277 | `13032259bde43bf25af51eca558891ca36bf822122285d48fa7aec4ede262bb6` |
| `receipt.json` | 374 | `ceb3438577d444ccf38ae1015dce9735eab1378e2095aff4d6fb055d18369f2a` |
| `SHA256SUMS` | 260 | `fb8f6c3c6398ba0fddb93980282ae0d76ee6686fa14c38656a2ea6d8edac2853` |

These bytes are a local build-only witness; the hosted receipt would contain
actual event/run/PR/head/base/workflow blob metadata, so its receipt/checksum
will differ. A later actual storage acceptance requires read-only independent
observation of the exact run/attempt/job/repo/PR/head, successful build/checks,
one expected artifact name/ID/retention/digest, and the retrieved inner
manifest/checksum/archive bytes only if separately authorized. Do not infer
release provenance from the artifact service digest, local digest, or receipt.
Any drift, missing, ambiguous or failed evidence is HOLD, not retry/dispatch.

**NOT RUN:** new hosted workflow, actual artifact storage/retrieval, actual
GitHub event semantics, full existing CI/browser or Linux static build, any
release attestation, Release API, tag, production/Pages or deployment. No UI
change, screenshot evidence not applicable. This experiment has no operational
release authority; it cannot resolve the separate publication/writer HOLD.
