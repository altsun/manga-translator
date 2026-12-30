"""Offline synthetic positive/negative controls for the attested-subject bridge.

Runs with normal Python and `-O` without network, Git, gh execution, real
release content or credentials. The verifier's real zip/TAR/source/attestation
logic is executed; only Git source inventory and the reviewed gh subprocess
boundary are synthetic fixtures.
"""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import types
import zipfile

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location(
    "github_release_verify", HERE / "verify-attested-subject.py")
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


def need(ok, message):
    if not ok:
        raise RuntimeError(message)

SOURCE_SHA = "1" * 40
SOURCE_TREE = "2" * 40
VERSION = "7.8.9"
RUN_ID = 12345
SIGNER_JOB_ID = 222
WORKFLOW = "altsun/manga-translator/.github/workflows/release-attestation.yml"
SOURCE_REF = "refs/heads/fork-main"


def sha(data):
    return hashlib.sha256(data).hexdigest()


COMMITTED = {
    "index.html": b"<!doctype html><title>synthetic</title>",
    "_headers": b"/*\n  Cross-Origin-Opener-Policy: same-origin\n",
    "src/version.js": f'export const APP_VERSION = "{VERSION}";\n'.encode(),
    "src/build-info.js": f'export const BUILD_COMMIT = "{SOURCE_SHA}";\n'.encode(),
}
VENDOR = ("vendor/synthetic-1.0.0-file.js",)
ENTRIES = {
    **COMMITTED,
    VENDOR[0]: b"synthetic vendor bytes",
}


class SyntheticSource:
    def __init__(self, version=VERSION, committed=None, tree=SOURCE_TREE):
        self.source = SOURCE_SHA
        self.tree = tree
        self.candidate = None
        self._version = version
        self._committed = committed if committed is not None else COMMITTED
        self._vendor = VENDOR

    def inventory(self):
        return self._version, self._committed, self._vendor


def certificate_result(subject_sha, run_id=RUN_ID, runner="github-hosted",
                       signer_workflow=WORKFLOW, signer_digest=SOURCE_SHA,
                       source_ref=SOURCE_REF, repository_id="1469579118"):
    invocation = (
        f"https://github.com/altsun/manga-translator/actions/runs/{run_id}/attempts/1")
    payload = [{
        "verificationResult": {
            "signature": {
                "certificate": {
                    "runInvocationURI": invocation,
                    "runnerEnvironment": runner,
                    "sourceRepositoryIdentifier": repository_id,
                    "sourceRepositoryDigest": signer_digest,
                    "buildSignerDigest": signer_digest,
                    "sourceRepositoryRef": source_ref,
                    "buildSignerURI": "https://github.com/" + signer_workflow + "@" + source_ref,
                }
            },
            "statement": {
                "predicateType": "https://slsa.dev/provenance/v1",
                "subject": [{
                    "name": "manga-static.tar",
                    "digest": {"sha256": subject_sha},
                }],
                "predicate": {
                    "runDetails": {
                        "metadata": {"invocationId": invocation}
                    }
                },
            },
        }
    }]
    return json.dumps(payload).encode()


def fake_invoke(subject=ENTRIES, **kwargs):
    subject = (bridge.prior.pack.pack(subject)
               if isinstance(subject, dict) else subject)
    actual_sha = sha(subject)
    output = certificate_result(actual_sha, **kwargs)

    def invoke(args):
        need(args[:2] == ["attestation", "verify"], "attestation argv prefix mismatch")
        need(args[2] == "manga-static.tar" or Path(args[2]).name == "manga-static.tar",
             "attestation subject argv mismatch")
        need("--deny-self-hosted-runners" in args, "missing hosted-runner refusal flag")
        return subprocess.CompletedProcess(args, 0, output, b"")

    return invoke


def build_transport(subject, extra_member=False, member_name="manga-static.tar"):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        info = zipfile.ZipInfo(member_name, date_time=(1980, 1, 1, 0, 0, 0))
        info.external_attr = 0o100644 << 16
        archive.writestr(info, subject)
        if extra_member:
            extra = zipfile.ZipInfo("extra.txt", date_time=(1980, 1, 1, 0, 0, 0))
            extra.external_attr = 0o100644 << 16
            archive.writestr(extra, b"extra")
    return buffer.getvalue()


def build_subject(entries=ENTRIES):
    return bridge.prior.pack.pack({name: entries[name] for name in sorted(entries)})


def request(transport, subject=None, **changes):
    subject = build_subject() if subject is None else subject
    values = {
        "sourceSha": SOURCE_SHA,
        "sourceTree": SOURCE_TREE,
        "version": VERSION,
        "runId": RUN_ID,
        "observedSignerJobId": SIGNER_JOB_ID,
        "transportSha": sha(transport),
        "subjectSha": sha(subject),
        "transport": transport,
        "invoke": fake_invoke(),
    }
    values.update(changes)
    return values


def reject(source, expected, message):
    try:
        bridge.verify_subject(source, expected)
    except Exception:
        return
    raise AssertionError("negative control accepted: " + message)


def main():
    subject = build_subject()
    transport = build_transport(subject)
    positive = bridge.verify_subject(SyntheticSource(), request(transport, subject))
    need(positive["result"] == "verified-attested-subject-v2", "positive result mismatch")
    need(positive["sourceSha"] == SOURCE_SHA, "positive source SHA mismatch")
    need(positive["sourceTree"] == SOURCE_TREE, "positive source tree mismatch")
    need(positive["version"] == VERSION, "positive version mismatch")
    need(positive["runId"] == RUN_ID, "positive run mismatch")
    need(positive["attempt"] == 1, "positive attempt mismatch")
    need(positive["subjectSha"] == sha(subject), "positive subject digest mismatch")
    need(positive["subjectSize"] == len(subject), "positive subject size mismatch")
    need(positive["memberCount"] == len(ENTRIES), "positive member count mismatch")
    need(positive["canonicalTarVerified"] is True, "positive canonical TAR flag mismatch")
    need(positive["sourceInventoryVerified"] is True, "positive source inventory flag mismatch")
    need(positive["attestation"]["verified"] is True, "positive attestation flag mismatch")
    need(positive["observedSignerJobId"] == SIGNER_JOB_ID, "positive observed signer job mismatch")
    need("signerJobId" not in positive["attestation"] and "observedSignerJobId" not in positive["attestation"],
         "attestation cannot assert REST signer job")
    same_attestation_different_job = bridge.verify_subject(
        SyntheticSource(), request(transport, subject, observedSignerJobId=SIGNER_JOB_ID+1))
    need(same_attestation_different_job["observedSignerJobId"] == SIGNER_JOB_ID+1 and
         same_attestation_different_job["attestation"] == positive["attestation"],
         "different supplied REST job must not alter cryptographic evidence")
    need(positive["attestation"]["sourceSha"] == SOURCE_SHA, "positive attestation source mismatch")
    need(positive["attestation"]["subjectSha"] == sha(subject), "positive attestation subject mismatch")
    need(positive["publicationApproved"] is False, "positive publication flag mismatch")

    negatives = 0

    def case(name, source, expected):
        nonlocal negatives
        reject(source, expected, name)
        negatives += 1

    case("wrong transport digest", SyntheticSource(),
         request(transport, subject, transportSha="9" * 64))
    case("wrong expected subject digest", SyntheticSource(),
         request(transport, subject, subjectSha="9" * 64))
    case("wrong source tree", SyntheticSource(),
         request(transport, subject, sourceTree="9" * 40))
    case("wrong expected version", SyntheticSource(),
         request(transport, subject, version="7.8.10"))
    case("expected run differs from verified run", SyntheticSource(),
         request(transport, subject, runId=99999))
    case("source inventory version differs", SyntheticSource(version="8.0.0"),
         request(transport, subject))
    changed_committed = dict(COMMITTED)
    changed_committed["index.html"] = b"different committed bytes"
    case("attested archive differs from committed source",
         SyntheticSource(committed=changed_committed), request(transport, subject))
    case("extra transport member", SyntheticSource(),
         request(build_transport(subject, extra_member=True), subject))
    case("wrong transport member name", SyntheticSource(),
         request(build_transport(subject, member_name="other.tar"), subject))
    case("attestation wrong runner", SyntheticSource(),
         request(transport, subject, invoke=fake_invoke(runner="self-hosted")))
    case("attestation wrong signer workflow", SyntheticSource(),
         request(transport, subject,
                 invoke=fake_invoke(signer_workflow="altsun/other/.github/workflows/x.yml")))
    case("attestation wrong signer digest", SyntheticSource(),
         request(transport, subject, invoke=fake_invoke(signer_digest="9" * 40)))
    case("attestation wrong source ref", SyntheticSource(),
         request(transport, subject, invoke=fake_invoke(source_ref="refs/heads/other")))
    case("attestation wrong repository id", SyntheticSource(),
         request(transport, subject, invoke=fake_invoke(repository_id="123")))
    case("noncanonical trailing tar byte", SyntheticSource(),
         request(transport, subject + b"\0", subjectSha=sha(subject + b"\0"),
                 invoke=fake_invoke(subject=subject + b"\0")))
    missing = dict(ENTRIES)
    missing.pop(VENDOR[0])
    case("missing archive member", SyntheticSource(),
         request(transport, build_subject(missing)))

    with tempfile.TemporaryDirectory() as directory:
        destination = Path(directory) / "manga-static.tar"
        receipt = bridge.verify_subject(
            SyntheticSource(), request(transport, subject, subjectPath=str(destination)))
        need(destination.read_bytes() == subject, "materialized subject differs")
        need(receipt["subjectSha"] == sha(subject), "materialized receipt digest differs")
        try:
            bridge.verify_subject(
                SyntheticSource(),
                request(transport, subject, subjectPath=str(destination)))
        except Exception:
            negatives += 1
        else:
            raise AssertionError("existing subject destination accepted")

    bridge_path = HERE / "verify-attested-subject.py"
    source_text = bridge_path.read_text(encoding="utf-8")

    def load_mutant(text):
        module = types.ModuleType("github_release_verify_mutant")
        module.__file__ = str(bridge_path)
        exec(compile(text, str(bridge_path), "exec"), module.__dict__)
        return module

    def outcome(module, source_value, expected):
        try:
            module.verify_subject(source_value, expected)
            return "accept"
        except Exception:
            return "reject"

    changed_committed = dict(COMMITTED)
    changed_committed["index.html"] = b"different committed bytes"
    changed_entries = dict(ENTRIES)
    changed_entries["index.html"] = b"different committed bytes"
    changed_transport = build_transport(build_subject(changed_entries))
    stamp_committed = dict(COMMITTED)
    stamp_committed["src/version.js"] = b'export const APP_VERSION = "7.8.8";\n'
    stamp_entries = dict(ENTRIES)
    stamp_entries["src/version.js"] = stamp_committed["src/version.js"]
    stamp_transport = build_transport(build_subject(stamp_entries))
    mutants = [
        ("expected subject digest guard omitted",
         "subject_sha_expected is None or subject_sha_expected == subject_sha",
         "True",
         SyntheticSource(),
         lambda: request(transport, subject, subjectSha="9" * 64)),
        ("transport digest guard omitted",
         "sha(transport) == transport_sha",
         "True",
         SyntheticSource(),
         lambda: request(transport, subject, transportSha="9" * 64)),
        ("committed archive bytes guard omitted",
         "all(entries[name] == value for name, value in committed.items())",
         "True",
         SyntheticSource(),
         lambda: request(changed_transport, build_subject(changed_entries),
                         invoke=fake_invoke(subject=changed_entries))),
        ("committed version stamp guard omitted",
         'committed.get("src/version.js") ==\n'
         '         f\'export const APP_VERSION = "{version_expected}";\\n\'.encode()',
         "True",
         SyntheticSource(committed=stamp_committed),
         lambda: request(stamp_transport, build_subject(stamp_entries),
                         invoke=fake_invoke(subject=stamp_entries))),
        ("source tree binding omitted",
         "source.source == source_sha and source.tree == source_tree and",
         "source.source == source_sha and True and",
         SyntheticSource(),
         lambda: request(transport, subject, sourceTree="9" * 40)),
    ]
    killed = 0
    survivors = []
    for name, before, after, source_value, expected_factory in mutants:
        need(source_text.count(before) == 1, "mutation anchor count: " + name)
        mutant = load_mutant(source_text.replace(before, after))
        original_outcome = outcome(bridge, source_value, expected_factory())
        mutated_outcome = outcome(mutant, source_value, expected_factory())
        need(original_outcome == "reject", "mutation original witness accepted: " + name)
        if original_outcome != mutated_outcome:
            killed += 1
        else:
            survivors.append(name)
    need(not survivors, "surviving bridge mutants: " + ", ".join(survivors))

    print(json.dumps({
        "scope": "synthetic exact attested subject verification; no Git, gh, network or publication",
        "positive": 1,
        "jobCorrelationNotAttested": True,
        "negative": negatives,
        "mutantsTotal": len(mutants),
        "mutantsKilled": killed,
        "survivingMutants": len(survivors),
        "subjectSha": sha(subject),
        "transportSha": sha(transport),
        "memberCount": len(ENTRIES),
        "optimizedSafe": True,
    }, sort_keys=True))


if __name__ == "__main__":
    main()
