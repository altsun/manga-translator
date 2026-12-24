"""One historical verification-only run. No credential, upload or deployment code."""

import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

REPO = "altsun/manga-translator"
REPO_ID = 1469579118
OWNER_ID = 23631165
BASE = "a0ad391874b9251fb6f2cb9652bef464ab4d6cbc"
HEAD_REF = "mana/public-artifact-109-once-20261223"
WORKFLOW = ".github/workflows/release-109-artifact-retention.yml"
SOURCE = "96bb8170966ce3062b6455a82a6588fea373320b"
TREE = "1c120af91fcbfc6daa095250bb64a06c6afccf1c"
LOCK = "dbc628e5f7e653a5f4b0c7b794d5ee35d0259c19"
NODE = "24.22.3"
PAYLOAD = "2daed3d43d8519f918688c3130d8f86bfaa4d8c875b49f00abc98d013e446cbe"
FILE_MANIFEST = "83b9224f293b7f10fdc59d9db5050f7ef7d9ffe3977dc4a9d59b65804505448a"
TAR = "37e0e5fa632a2929af1aae456d6c943bd9d5601bc01e0b04fcfd39f2be7bb799"
MANIFEST_FILE = "74ceddcd13b1b345c8e844c4806ed141d1bfce3a7d25d3802795b60679e88d5b"
TAR_BYTES = 1_212_416
PROOF_DIR = "evidence-109"


def demand(ok, reason):
    if not ok:
        raise ValueError(reason)


def oid(value):
    return isinstance(value, str) and bool(re.fullmatch(r"(?!0{40}$)[a-f0-9]{40}", value))


def numeric(value):
    return type(value) is int and value > 0


def context(event, env, policy_head):
    pull = event.get("pull_request") or {}
    repository = event.get("repository") or {}
    previous, head = pull.get("base") or {}, pull.get("head") or {}
    demand(event.get("action") == "opened" and env.get("GITHUB_EVENT_NAME") == "pull_request" and
           env.get("GITHUB_RUN_ATTEMPT") == "1" and env.get("RUNNER_ENVIRONMENT") == "github-hosted",
           "Unsupported PR event, attempt or runner")
    demand(repository.get("id") == REPO_ID and repository.get("full_name") == REPO and
           repository.get("private") is False and (pull.get("user") or {}).get("id") == OWNER_ID and
           (previous.get("repo") or {}).get("id") == REPO_ID and (head.get("repo") or {}).get("id") == REPO_ID,
           "Untrusted repository or PR author")
    demand(previous.get("ref") == "fork-main" and previous.get("sha") == BASE and
           head.get("ref") == HEAD_REF and oid(head.get("sha")) and policy_head == head["sha"] and
           head["sha"] not in (BASE, SOURCE) and numeric(pull.get("number")),
           "Wrong base, selected PR head or verification checkout")
    merge_ref = f"refs/pull/{pull['number']}/merge"
    workflow_ref = env.get("GITHUB_WORKFLOW_REF")
    workflow_sha = env.get("GITHUB_WORKFLOW_SHA")
    merge_sha = env.get("GITHUB_SHA")
    run_id = env.get("GITHUB_RUN_ID", "")
    merge_workflow = f"{REPO}/{WORKFLOW}@{merge_ref}"
    head_workflow = f"{REPO}/{WORKFLOW}@refs/heads/{HEAD_REF}"
    demand(env.get("GITHUB_REF") == merge_ref and oid(workflow_sha) and oid(merge_sha) and
           SOURCE not in (workflow_sha, merge_sha) and merge_sha not in (BASE, head["sha"]) and
           ((workflow_ref == merge_workflow and workflow_sha == merge_sha) or
            (workflow_ref == head_workflow and workflow_sha == head["sha"])) and
           bool(re.fullmatch(r"[1-9][0-9]{0,18}", run_id)),
           "Wrong or incomplete Actions workflow/run provenance")
    return {"pullRequest": pull["number"], "workflowPrHead": policy_head,
            "workflowBase": BASE, "workflowRef": workflow_ref, "workflowSha": workflow_sha,
            "eventMergeSha": merge_sha, "runId": run_id, "runAttempt": 1}


def capture(argv, cwd, env):
    try:
        return subprocess.run(argv, cwd=cwd, env=env, capture_output=True, text=True,
                              encoding="utf-8", check=True, timeout=35).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        raise ValueError(f"Unable to obtain {argv[0]} verification evidence") from None


def task(argv, cwd, env):
    # Only reviewed literal commands against the immutable historical source.
    try:
        subprocess.run(argv, cwd=cwd, env=env, check=True, timeout=95)
    except (OSError, subprocess.SubprocessError):
        raise ValueError(f"Offline verification workflow could not complete {argv[0]}") from None


def child_env(env, scratch):
    # Do not forward Actions credentials, tokens, or unrelated environment to npm/build.
    keep = {"PATH", "LANG", "LC_ALL", "TZ", "TMPDIR"}
    allowed = {k: v for k, v in env.items() if k in keep}
    # npm requires distinct config sources. Create fresh regular files in the
    # owned scratch directory and fail if either path was populated already.
    for name in ("npm.user.rc", "npm.global.rc"):
        fd = os.open(scratch / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        os.close(fd)
    allowed.update(HOME=str(scratch), NPM_CONFIG_USERCONFIG=str(scratch / "npm.user.rc"),
                   NPM_CONFIG_GLOBALCONFIG=str(scratch / "npm.global.rc"), GIT_CONFIG_NOSYSTEM="1",
                   GIT_CONFIG_GLOBAL=os.devnull, GIT_TERMINAL_PROMPT="0",
                   GIT_OPTIONAL_LOCKS="0", NO_COLOR="1")
    return allowed


def job():
    root = Path.cwd()
    quiet = root / "verification-home-109"
    quiet.mkdir(mode=0o700)
    clean = child_env(os.environ, quiet)
    policy = root / "policy"
    policy_tools = policy / "verification/release-109-artifact-retention"

    def git(folder, *args):
        return capture(["git", "--no-replace-objects", "--no-optional-locks",
                        "-c", "core.fsmonitor=false", *args], folder, clean)

    event_path = Path(os.environ["GITHUB_EVENT_PATH"])
    with event_path.open("rb") as file:
        event_bytes = file.read(1024 * 1024 + 1)
    demand(len(event_bytes) <= 1024 * 1024, "Oversized PR event")
    info = context(json.loads(event_bytes), os.environ, git(policy, "rev-parse", "HEAD^{commit}"))
    demand(capture(["node", "--version"], root, clean) == f"v{NODE}", "Wrong Node runtime")
    npm = capture(["npm", "--version"], root, clean)
    demand(bool(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", npm)) and
           capture(["npm", "config", "get", "registry"], quiet, clean) == "https://registry.npmjs.org/",
           "Unexpected npm identity or registry configuration")
    for stage in ("stage-a", "stage-b"):
        folder = root / stage
        demand(git(folder, "rev-parse", "HEAD^{commit}") == SOURCE and
               git(folder, "rev-parse", "HEAD^{tree}") == TREE and
               not git(folder, "status", "--porcelain=v1", "--untracked-files=all") and
               (folder / ".node-version").read_bytes() == f"{NODE}\n".encode("ascii") and
               git(folder, "hash-object", "package-lock.json") == LOCK,
               "Historical checkout, pinned runtime file or dependency lock mismatch")
        lock = json.loads((folder / "package-lock.json").read_bytes())["packages"]
        demand(len(lock) == 27 and all(entry["resolved"].startswith("https://registry.npmjs.org/") and
                                     entry["integrity"].startswith("sha512-")
                                     for name, entry in lock.items() if name),
               "Only the reviewed locked public npm inputs are permitted")
        task(["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund",
              "--registry=https://registry.npmjs.org/"], folder, clean)
        capture(["npm", "ls", "--all", "--offline"], folder, clean)
        task(["npm", "run", "build"], folder, clean)

    bundle = root / PROOF_DIR
    task(["node", str(policy_tools / "pack-109.mjs"), "--pack", str(root / "stage-a"), str(root / "stage-b"),
          str(bundle), PAYLOAD, FILE_MANIFEST], root, clean)
    independent = json.loads(capture([sys.executable, str(policy_tools / "verify-109.py"), str(bundle),
                                      PAYLOAD, FILE_MANIFEST], root, clean))
    demand(independent == expected_verifier_result(),
           "Hosted member bytes or deterministic TAR differ from the pinned native receipt")
    demand(sorted(p.name for p in bundle.iterdir()) == ["manga-static.tar", "manifest.json"],
           "Unexpected pending retention inventory")
    proof = {"kind": "historical-artifact-verification-only", "releaseSource": SOURCE, "releaseTree": TREE,
             "releaseVersion": "0.14.109", "workflow": info, "builderNode": f"v{NODE}", "npm": npm,
             "independentTarVerification": independent}
    with (bundle / "verification.json").open("x", encoding="utf-8", newline="\n") as handle:
        json.dump(proof, handle, indent=2)
        handle.write("\n")
    demand(sorted(p.name for p in bundle.iterdir()) == ["manga-static.tar", "manifest.json", "verification.json"] and
           all(stat.S_ISREG(p.lstat().st_mode) and p.lstat().st_nlink == 1 for p in bundle.iterdir()) and
           hashlib.sha256((bundle / "manga-static.tar").read_bytes()).hexdigest() == TAR and
           hashlib.sha256((bundle / "manifest.json").read_bytes()).hexdigest() == MANIFEST_FILE,
           "Output is not the exact three verified regular files")
    print(json.dumps(proof))


def expected_verifier_result():
    return {"result": "local-offline-archive-verified-not-attested", "mode": "actual-local-stage",
            "archiveDigest": TAR, "archiveBytes": TAR_BYTES, "manifestFileSha256": MANIFEST_FILE,
            "payloadDigest": PAYLOAD, "manifestDigest": FILE_MANIFEST, "files": 60, "payloadBytes": 1166211}


if __name__ == "__main__":
    try:
        job()
    except (KeyError, OSError, ValueError) as error:
        sys.exit(str(error))
