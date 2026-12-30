"""Verify the exact retained attested subject without rebuilding or executing it.

This bridge reuses the existing release-auto-publisher source inventory,
canonical TAR inspector, pinned gh executable boundary and exact official
attestation verifier. It returns normalized evidence only; publication remains
a separate decision in the Node policy/transaction boundary.
"""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
PUBLISHER = HERE.parent / "release-auto-publisher"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


prior = load("github_release_prior", PUBLISHER / "prior-baseline.py")
inspect = load("github_release_inspect", PUBLISHER / "inspect-subject.py")

need = prior.need
sha = prior.digest
MAX_TRANSPORT = 34 * 1024 * 1024
MAX_REQUEST = 512 * 1024
REPOSITORY_ID = 1469579118
RELEASE_WORKFLOW = ".github/workflows/release-attestation.yml"


class BridgeError(ValueError):
    """Fixed, bounded offline refusal; never embeds raw external data."""


def bounded_bytes(path, limit):
    path = Path(path)
    info = path.lstat()
    need(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and
         0 < info.st_size <= limit and path.resolve() == path,
         "Invalid bounded regular file")
    with path.open("rb") as handle:
        data = handle.read(limit + 1)
    need(len(data) == info.st_size, "Bounded file changed while read")
    return data


def verify_subject(source, expected):
    """Verify an already-read transport against exact source and attestation.

    `source` must provide `.source`, `.tree`, `.candidate` and `.inventory()`.
    `invoke` is the reviewed `gh attestation verify` boundary. This function
    performs no network or Git operation itself.
    """
    need(type(expected) is dict, "Invalid verification request")
    source_sha = expected.get("sourceSha")
    source_tree = expected.get("sourceTree")
    version_expected = expected.get("version")
    run_id = expected.get("runId")
    observed_signer_job_id = expected.get("observedSignerJobId")
    transport_sha = expected.get("transportSha")
    subject_sha_expected = expected.get("subjectSha")
    transport = expected.get("transport")
    invoke = expected.get("invoke")
    need(prior.oid(source_sha) and prior.oid(source_tree) and
         source.source == source_sha and source.tree == source_tree and
         source.candidate is None, "Wrong exact source identity")
    need(type(version_expected) is str and
         re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)",
                      version_expected) is not None, "Invalid expected version")
    need(type(run_id) is int and 0 < run_id <= 9007199254740991 and
         type(observed_signer_job_id) is int and 0 < observed_signer_job_id <= 9007199254740991,
         "Invalid exact run or observed REST signer job identity")
    need(type(transport) is bytes and 0 < len(transport) <= MAX_TRANSPORT and
         isinstance(transport_sha, str) and
         re.fullmatch(r"[a-f0-9]{64}", transport_sha) is not None and
         sha(transport) == transport_sha, "Wrong exact transport identity")
    need(callable(invoke), "Missing exact attestation verifier boundary")

    version, committed, vendor = source.inventory()
    need(version == version_expected, "Committed version differs from expected release")
    need(committed.get("src/version.js") ==
         f'export const APP_VERSION = "{version_expected}";\n'.encode(),
         "Committed version stamp mismatch")

    with zipfile.ZipFile(io.BytesIO(transport)) as archive:
        files = archive.infolist()
        need(len(files) == 1 and files[0].filename == "manga-static.tar" and
             not files[0].is_dir() and
             0 < files[0].file_size <= MAX_TRANSPORT and
             (files[0].external_attr >> 16 & 0o170000) in (0, stat.S_IFREG),
             "Invalid retained transport layout")
        with archive.open(files[0]) as handle:
            subject = handle.read(MAX_TRANSPORT + 1)
        need(len(subject) == files[0].file_size and 0 < len(subject) <= MAX_TRANSPORT,
             "Transport subject size mismatch")
    subject_sha = sha(subject)
    need(subject_sha_expected is None or subject_sha_expected == subject_sha,
         "Subject digest does not match expected digest")
    expected_members = sorted(set(committed) | set(vendor))
    entries = inspect.inspect(subject, expected_members, subject_sha)
    need(all(entries[name] == value for name, value in committed.items()),
         "Attested archive differs from committed source")
    need(set(entries) == set(expected_members),
         "Attested archive inventory mismatch")

    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "manga-static.tar"
        with path.open("xb") as handle:
            handle.write(subject)
        verified_sha, verified_run = prior.verify_attestation(
            path, source_sha, invoke, run_id)
    need(verified_sha == subject_sha and verified_run == run_id,
         "Verified attestation subject or run mismatch")
    subject_path = expected.get("subjectPath")
    if subject_path is not None:
        subject_path = Path(subject_path)
        need(subject_path.name == "manga-static.tar" and
             not subject_path.exists() and subject_path.is_absolute(),
             "Invalid verified subject destination")
        with subject_path.open("xb") as handle:
            handle.write(subject)
            handle.flush()
            os.fsync(handle.fileno())

    return {
        "result": "verified-attested-subject-v2",
        "sourceSha": source_sha,
        "sourceTree": source_tree,
        "version": version,
        "runId": run_id,
        "attempt": 1,
        "repositoryId": REPOSITORY_ID,
        "transportSha": transport_sha,
        "subjectSha": subject_sha,
        "subjectSize": len(subject),
        "memberCount": len(entries),
        "canonicalTarVerified": True,
        "sourceInventoryVerified": True,
        # Correlation input from the independent REST observer, not a signed
        # signer-job claim. The verifier authenticates the subject and run.
        "observedSignerJobId": observed_signer_job_id,
        "attestation": {
            "verified": True,
            "verifier": "gh-attestation-verify-v1",
            "runId": verified_run,
            "attempt": 1,
            "repositoryId": REPOSITORY_ID,
            "sourceSha": source_sha,
            "sourceTree": source_tree,
            "subjectSha": verified_sha,
            "signerWorkflow": RELEASE_WORKFLOW,
            "signerDigest": source_sha,
            "sourceRef": "refs/heads/fork-main",
            "githubHosted": True,
            "issuer": "https://token.actions.githubusercontent.com",
            "predicateType": "https://slsa.dev/provenance/v1",
            "subjectName": "manga-static.tar",
        },
        "publicationApproved": False,
    }


def parse_args(argv):
    if len(argv) != 4 or argv[0] != "--request" or argv[2] != "--binary-sha":
        raise BridgeError("Invalid fixed bridge arguments")
    path = Path(argv[1]).resolve()
    binary_sha = argv[3]
    if re.fullmatch(r"[a-f0-9]{64}", binary_sha) is None:
        raise BridgeError("Invalid pinned binary digest")
    return path, binary_sha


def owner_context(env):
    return (env.get("GITHUB_EVENT_NAME") == "workflow_run" and env.get("GITHUB_REF") == "refs/heads/fork-main" and
            env.get("GITHUB_JOB") == "owner-observe" and
            env.get("GITHUB_WORKFLOW_REF") == "altsun/manga-translator/.github/workflows/release-owner-observation.yml@refs/heads/fork-main" and
            env.get("MANGA_RELEASE_OWNER_OBSERVATION_ENABLED") == "true" and
            env.get("MANGA_RELEASE_RECEIPT_ENABLED") == "true" and
            env.get("MANGA_RELEASE_GITHUB_RELEASE_ENABLED") != "true")


def require_hosted_runtime():
    # The live pinned gh invoker requires POSIX resource limits. Context
    # rejection and portable parser fixtures do not import that runtime.
    need(os.name == "posix", "Unsupported hosted runtime")
    try:
        runtime = load("github_release_runtime", PUBLISHER / "prepare-runtime.py")
    except ImportError:
        raise BridgeError("Unsupported hosted runtime") from None
    limiter = getattr(runtime, "resource", None)
    need(callable(getattr(limiter, "setrlimit", None)) and hasattr(limiter, "RLIMIT_FSIZE"),
         "Unsupported hosted runtime")
    return runtime


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    env = os.environ
    env_sha = env.get("SOURCE_SHA")
    env_run = env.get("ORIGINAL_RUN_ID")
    need(env.get("GITHUB_REPOSITORY") == "altsun/manga-translator" and
         env.get("GITHUB_REPOSITORY_ID") == str(REPOSITORY_ID) and
         env.get("RUNNER_ENVIRONMENT") == "github-hosted" and
         env.get("GITHUB_RUN_ATTEMPT") == "1" and
         ((env.get("GITHUB_JOB") != "owner-observe" and env.get("MANGA_RELEASE_GITHUB_RELEASE_ENABLED") == "true") or
          owner_context(env)) and
         isinstance(env_sha, str) and prior.oid(env_sha) and
         isinstance(env_run, str) and
         re.fullmatch(r"[1-9][0-9]{0,15}", env_run) is not None and
         int(env_run) <= 9007199254740991 and
         isinstance(env.get("GH_TOKEN"), str) and 16 <= len(env["GH_TOKEN"]) <= 4096,
         "Unsupported hosted bridge context")
    runtime = require_hosted_runtime()
    request_path, binary_sha = parse_args(argv)
    runner = Path(env["RUNNER_TEMP"]).resolve()
    need(request_path.is_relative_to(runner) and
         request_path != runner, "Request outside runner scratch")
    request = json.loads(bounded_bytes(request_path, MAX_REQUEST).decode("utf-8"))
    need(type(request) is dict, "Malformed verification request")
    need(request.get("sourceSha") == env_sha and
         type(request.get("runId")) is int and request["runId"] == int(env_run),
         "Verification request differs from hosted source context")
    workspace = Path(env["GITHUB_WORKSPACE"]).resolve()
    need(workspace == Path.cwd().resolve(), "Wrong checked-out source root")
    transport_path = Path(request.get("transportPath", "")).resolve()
    need(transport_path.is_relative_to(runner), "Transport outside runner scratch")
    transport = bounded_bytes(transport_path, MAX_TRANSPORT)
    source = prior.Source(workspace, request.get("sourceSha"))
    need(source.git("rev-parse", "HEAD^{commit}").strip().decode() == env_sha and
         not source.git("status", "--porcelain=v1", "--untracked-files=all").strip(),
         "Workspace is not the exact clean source checkout")
    request = dict(request)
    if "subjectPath" in request:
        subject_path = Path(request["subjectPath"]).resolve()
        need(subject_path.is_relative_to(runner) and
             subject_path.name == "manga-static.tar" and
             subject_path.parent.is_dir() and
             not subject_path.exists(), "Invalid verified subject destination")
        request["subjectPath"] = str(subject_path)
    request["transport"] = transport
    request["invoke"] = runtime.gh_invoker(env, binary_sha)
    return verify_subject(source, request)


def run_bridge(argv=None, source_root=None):
    try:
        receipt = main(argv)
        print(json.dumps(receipt, sort_keys=True, separators=(",", ":")))
        return 0
    except Exception:
        print(json.dumps({
            "schema": "manga-github-release-bridge-v1",
            "result": "hold",
            "reason": "ATTESTED_SUBJECT_REFUSED",
        }, sort_keys=True, separators=(",", ":")), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(run_bridge())
