# Exact-head CI observation (read-only)

This L3 adapter projects **completed, independently obtained** GitHub REST
observations into the existing #51 Ubuntu and #65 Windows CI readers. Its
public replay was collected on 24 Dec 2026 UTC from repository ID 1469579118:
`GET /branches/fork-main` before and after, the exact SHA `push` run listing
(`head_sha`, `event=push`, `per_page=100`) before and after the exact run
attempt job listings, and `GET /git/commits/{sha}`. Only the necessary public
fields are retained. A source whose branch moved, is not protected, or whose
commit/tree differ is rejected. Incomplete pagination fails closed; never
use a truncated snapshot. Other workflow IDs cannot satisfy either required
CI lane. The two live run IDs and job IDs must be distinct, with latest
attempt and exact source binding enforced by the existing readers.

The real replay is for the **non-release** source after #69, commit
`736b81195fdefb3c086ee18d38033eaa5325d327`, tree
`0108efcf6bb5efb8972b4971f139b94c0c92d7e3`:
[Ubuntu](https://github.com/altsun/manga-translator/actions/runs/51475010945/job/159073388520)
and [Windows](https://github.com/altsun/manga-translator/actions/runs/51475011019/job/159073388962)
exact push, attempt 1, both successful. The subject is a verification commit,
not the exact release subject. Even a release-shaped subject does **not**
establish release eligibility, provider state or authority. The adapter
always returns `releaseApproved/signingApproved/publicationApproved: false`.
No change is made to the staged workflow activation barriers, app version,
current production or repository rules. This read-only code has no network
client, credentials or side effects. A trusted caller must obtain and
bracket fresh official observations; persisted JSON can only be replayed as
historical evidence and is not independently authenticated by the module.

## Evidence

```sh
node verification/release-attestation-workflow/check-ci-observation.mjs
```

Node 24.24.0, isolated Linux, exit 0: exact actual public CI replay plus
256 structural worlds (one accepted), nine targeted rejection controls and
one release-shaped input with all authority outputs false. Independent
expected CI identities are explicitly labeled from the exact live job logs
and branch observation before executing the module, not derived from it.
No live signing, new hosted workflow invocation, production or private
records used. Future activation still requires the actual eligible release
commit and the existing version/rollback/provider checks, an independently
verified isolated owner-approval environment, same-run build-artifact binding,
actual provenance and independent consumer verification. This is a bounded
observation validator, not a complete release admission or publisher.
