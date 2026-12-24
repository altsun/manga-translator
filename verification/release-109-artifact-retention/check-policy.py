"""Offline static policy, trust-input checks, and a real local artifact fixture."""

import copy
import importlib.util
from itertools import product
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory

import yaml

if not __debug__:
    raise SystemExit("Assertions are required for this offline verifier")

FOLDER = Path(__file__).resolve().parent
WORKFLOW = FOLDER.parents[1] / ".github/workflows/release-109-artifact-retention.yml"


class StrictLoader(yaml.BaseLoader):
    def construct_mapping(self, node, deep=False):
        out = {}
        for key, value in node.value:
            k = self.construct_object(key, deep=deep)
            if k in out:
                raise ValueError(f"Duplicate workflow key: {k}")
            out[k] = self.construct_object(value, deep=deep)
        return out


def load(source):
    if any(isinstance(token, (yaml.AliasToken, yaml.AnchorToken, yaml.TagToken))
           for token in yaml.scan(source)):
        raise ValueError("Workflow anchors, aliases and custom tags are outside scope")
    return yaml.load(source, Loader=StrictLoader)


spec = importlib.util.spec_from_file_location("retention_contract", FOLDER / "retain.py")
retention = importlib.util.module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(retention)

SOURCE = "96bb8170966ce3062b6455a82a6588fea373320b"
BASE = "a0ad391874b9251fb6f2cb9652bef464ab4d6cbc"
OWNER = 23631165
REPO = "altsun/manga-translator"
REPO_ID = 1469579118
HEAD = "mana/public-artifact-109-once-20261223"
CHECKOUT = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
SETUP = "actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38"
UPLOAD = "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a"


def static_contract(document):
    # Allowed semantic shape; independent of workflow text formatting and YAML typing.
    assert set(document) == {"name", "on", "permissions", "jobs"}
    assert document["on"] == {"pull_request": {
        "branches": ["fork-main"], "types": ["opened"],
        "paths": [".github/workflows/release-109-artifact-retention.yml"],
    }}
    assert document["permissions"] == {"contents": "read"}
    assert set(document["jobs"]) == {"retain-109"}
    job = document["jobs"]["retain-109"]
    assert set(job) == {"if", "runs-on", "timeout-minutes", "steps"}
    assert job["runs-on"] == "ubuntu-24.04" and job["timeout-minutes"] == "8"
    guards = job["if"].strip().split(" && ")
    expected = {
        "github.event_name == 'pull_request'",
        "github.event.action == 'opened'",
        "github.run_attempt == 1",
        "github.repository_id == '1469579118'",
        "github.event.repository.private == false",
        "github.event.pull_request.user.id == 23631165",
        "github.event.pull_request.head.repo.id == 1469579118",
        "github.event.pull_request.base.repo.id == 1469579118",
        "github.event.pull_request.base.ref == 'fork-main'",
        f"github.event.pull_request.base.sha == '{BASE}'",
        f"github.event.pull_request.head.ref == '{HEAD}'",
    }
    assert len(guards) == len(expected) and set(guards) == expected
    a, b, c, setup, build, upload = job["steps"]
    for step, folder, ref in [(a, "policy", "${{ github.event.pull_request.head.sha }}"),
                              (b, "stage-a", SOURCE), (c, "stage-b", SOURCE)]:
        assert set(step) == {"name", "uses", "with"} and step["uses"] == CHECKOUT
        assert step["with"] == {"ref": ref, "path": folder,
                                "persist-credentials": "false", "set-safe-directory": "false"}
    assert set(setup) == {"name", "uses", "with"} and setup["uses"] == SETUP
    assert setup["with"] == {"node-version": "24.22.3", "package-manager-cache": "false"}
    assert set(build) == {"name", "run"}
    assert build["run"] == "python3 policy/verification/release-109-artifact-retention/retain.py"
    assert set(upload) == {"name", "uses", "with"} and upload["uses"] == UPLOAD
    assert upload["with"] == {
        "name": "manga-translator-0.14.109-verification-only",
        "path": "evidence-109/manga-static.tar\nevidence-109/manifest.json\nevidence-109/verification.json\n",
        "retention-days": "1", "if-no-files-found": "error", "include-hidden-files": "false",
        "overwrite": "false", "archive": "true",
    }


def static_negatives(workflow):
    faults = [
        lambda w,j: w["on"].update(push={}),
        lambda w,j: w["on"]["pull_request"]["types"].append("synchronize"),
        lambda w,j: w["permissions"].update({"id-token": "write"}),
        lambda w,j: w["permissions"].update({"contents": "write"}),
        lambda w,j: j.update(environment="production"),
        lambda w,j: j.update({"runs-on": "self-hosted"}),
        lambda w,j: j.update({"if": j["if"].replace("github.run_attempt == 1 && ", "")}),
        lambda w,j: j["steps"][0]["with"].update({"persist-credentials": "true"}),
        lambda w,j: j["steps"][1]["with"].update(ref=BASE),
        lambda w,j: j["steps"][3]["with"].update({"node-version": "24.x"}),
        lambda w,j: j["steps"][4].update(run="echo unverified"),
        lambda w,j: j["steps"].reverse(),
        lambda w,j: j["steps"][-1]["with"].update({"retention-days": "90"}),
        lambda w,j: j["steps"][-1]["with"].update(path="evidence-109/**"),
        lambda w,j: j["steps"][-1]["with"].update({"include-hidden-files": "true"}),
        lambda w,j: j["steps"][-1].update({"if": "always()"}),
        lambda w,j: j["steps"][-1].update(uses="actions/upload-artifact@v7"),
        lambda w,j: j["steps"][-1]["with"].update(overwrite="true"),
    ]
    for fault in faults:
        bad = copy.deepcopy(workflow)
        fault(bad, bad["jobs"]["retain-109"])
        try:
            static_contract(bad)
        except (AssertionError, KeyError, ValueError):
            continue
        raise AssertionError("Unsafe workflow variant survived")
    for bad_yaml in ("on: {}\non: {}\n", "a: &a x\nb: *a\n"):
        try:
            load(bad_yaml)
        except ValueError:
            continue
        raise AssertionError("Ambiguous YAML accepted")
    return len(faults) + 2


def event_controls():
    head_sha, merge_sha = "a" * 40, "c" * 40
    event = {"action": "opened", "repository": {"id": REPO_ID, "full_name": REPO, "private": False},
             "pull_request": {"user": {"id": OWNER}, "number": 900,
                              "base": {"repo": {"id": REPO_ID}, "ref": "fork-main", "sha": BASE},
                              "head": {"repo": {"id": REPO_ID}, "ref": HEAD, "sha": head_sha}}}
    env = {"GITHUB_EVENT_NAME": "pull_request", "GITHUB_RUN_ATTEMPT": "1",
           "RUNNER_ENVIRONMENT": "github-hosted", "GITHUB_REF": "refs/pull/900/merge",
           "GITHUB_WORKFLOW_REF": f"{REPO}/.github/workflows/release-109-artifact-retention.yml@refs/pull/900/merge",
           "GITHUB_WORKFLOW_SHA": merge_sha, "GITHUB_SHA": merge_sha, "GITHUB_RUN_ID": "999"}
    assert retention.context(event, env, head_sha)["workflowSha"] == merge_sha
    assert retention.context(event, env, head_sha)["workflowPrHead"] == head_sha
    head_ref = f"{REPO}/.github/workflows/release-109-artifact-retention.yml@refs/heads/{HEAD}"
    head_env = dict(env, GITHUB_WORKFLOW_REF=head_ref, GITHUB_WORKFLOW_SHA=head_sha)
    assert retention.context(event, head_env, head_sha)["workflowSha"] == head_sha
    faults = [
        lambda e,v: e.update(action="synchronize"),
        lambda e,v: v.update(GITHUB_RUN_ATTEMPT="2"),
        lambda e,v: e["repository"].update(private=True),
        lambda e,v: e["pull_request"]["head"]["repo"].update(id=41),
        lambda e,v: e["pull_request"]["base"].update(sha="d"*40),
        lambda e,v: e["pull_request"]["head"].update(ref="different-but-related"),
        lambda e,v: e["pull_request"]["head"].update(sha=SOURCE),
        lambda e,v: v.update(GITHUB_WORKFLOW_SHA=SOURCE),
        lambda e,v: v.update(GITHUB_WORKFLOW_SHA="b" * 40),
        lambda e,v: v.update(GITHUB_SHA=head_sha),
        lambda e,v: v.update(GITHUB_WORKFLOW_REF=f"{REPO}/.github/workflows/release-109-artifact-retention.yml@refs/heads/fork-main"),
    ]
    # Independent admission relation: one all-good fixture per documented ref
    # pairing. Conflicting provider fields and unrelated same-shape IDs are not proof.
    for branch_environment in (env, head_env):
        for bits in product((False,True), repeat=len(faults)):
            e, v = copy.deepcopy(event), dict(branch_environment)
            for bad, fault in zip(bits, faults):
                if bad:
                    fault(e,v)
            try:
                retention.context(e,v,head_sha)
                actual = True
            except ValueError:
                actual = False
            assert actual == (bits == (False,)*len(faults)), bits
    for other_env in (dict(env, GITHUB_WORKFLOW_SHA=head_sha),
                      dict(head_env, GITHUB_WORKFLOW_SHA=merge_sha)):
        try:
            retention.context(event, other_env, head_sha)
        except ValueError:
            continue
        raise AssertionError("A workflow ref reused the other ref's perfectly valid SHA")
    return 2 * 2 ** len(faults) + 2


def npm_config_controls():
    npm = shutil.which("npm")
    assert npm, "npm is required for the real startup test"
    old_env = {"PATH": os.environ["PATH"], "GITHUB_TOKEN": "fixture-token",
               "NODE_AUTH_TOKEN": "fixture-token", "GIT_DIR": "/unrelated",
               "NPM_CONFIG_REGISTRY": "https://example.invalid"}
    with TemporaryDirectory() as temp:
        root = Path(temp)
        checkout, scratch = root / "checkout", root / "private-home"
        checkout.mkdir()
        scratch.mkdir(mode=0o700)
        (scratch / ".npmrc").write_text("registry=https://example.invalid/\n", encoding="utf-8")
        clean = retention.child_env(old_env, scratch)
        assert set(clean).isdisjoint(old_env.keys() - {"PATH"})
        user, common = (Path(clean[k]) for k in ("NPM_CONFIG_USERCONFIG", "NPM_CONFIG_GLOBALCONFIG"))
        assert user != common and user.parent == common.parent == scratch
        for config in (user, common):
            assert stat.S_IMODE(config.stat().st_mode) == 0o600 and config.read_bytes() == b""
        command = [npm, "config", "get", "registry"]
        ok = subprocess.run(command, cwd=checkout, env=clean, capture_output=True, text=True,
                            timeout=25, check=True)
        assert ok.stdout.strip() == "https://registry.npmjs.org/"
        duplicate = dict(clean, NPM_CONFIG_GLOBALCONFIG=str(user))
        rejected = subprocess.run(command, cwd=checkout, env=duplicate, capture_output=True, text=True,
                                  timeout=25)
        assert rejected.returncode != 0 and "double-loading config" in rejected.stderr
        assert user.read_bytes() == common.read_bytes() == b""
        try:
            retention.child_env(old_env, scratch)
        except FileExistsError:
            pass
        else:
            raise AssertionError("Existing config path accepted")

def verify_local_fixture():
    node = shutil.which("node")
    assert node
    with TemporaryDirectory() as scratch:
        where = Path(scratch) / "fixture"
        run = subprocess.run([node, str(FOLDER / "pack-109.mjs"), "--self-test", str(where)],
                             capture_output=True, text=True, encoding="utf-8", check=True)
        assert json.loads(run.stdout)["result"] == "synthetic-replay-controls-passed"
        payload = "705c9adccc9e5a2f09123dedea3c787579389956f3dc131d72bfdf6b92ce636f"
        manifest = "e67fdb8bec2fe5fdf0e31cf2352441ae36ddbf50522580767de5c6ea4028b3b5"
        command = [sys.executable, str(FOLDER / "verify-109.py"), str(where), payload, manifest]
        ok = subprocess.run([*command, "--fixture"], capture_output=True, text=True, check=True)
        assert json.loads(ok.stdout)["archiveDigest"] == "aadc03a3fd7f04061a76c452793e700e87dccd0cf5ef16b5bc28edbe14088775"
        refusal = subprocess.run(command, capture_output=True, text=True)
        assert refusal.returncode != 0 and "Wrong release source" in refusal.stderr


if __name__ == "__main__":
    document = load(WORKFLOW.read_text(encoding="utf-8"))
    static_contract(document)
    negatives = static_negatives(document)
    cases = event_controls()
    npm_config_controls()
    verify_local_fixture()
    print(f"Retention policy: {negatives} unsafe workflow variants rejected; {cases} workflow receipt controls; "
          "real npm startup accepted distinct clean files and rejected duplicate configuration; genuine local synthetic TAR verified independently and refused as a real .109 artifact. "
          "No hosted job, artifact upload or deployment performed.")
