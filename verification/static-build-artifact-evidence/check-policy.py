"""Offline exact workflow policy oracle; requires an already available PyYAML."""
import copy
import itertools
import json
import re
from pathlib import Path

import yaml
from yaml.tokens import AliasToken, AnchorToken, TagToken

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github/workflows/static-build-artifact-evidence.yml"
BASE = "8b4adc3c22bc7cc9a24c760741aba03d0ae34d25"
BRANCH = "mana/static-build-artifact-evidence-once-20270102"
EXPECT = {
    "github.event_name": "pull_request", "github.event.action": "opened", "github.run_attempt": 1,
    "github.repository": "altsun/manga-translator", "github.repository_id": "1469579118",
    "github.event.repository.private": False, "github.actor_id": "23631165",
    "github.event.sender.id": 23631165, "github.event.pull_request.user.id": 23631165,
    "github.event.pull_request.head.repo.id": 1469579118, "github.event.pull_request.base.repo.id": 1469579118,
    "github.event.pull_request.base.ref": "fork-main", "github.event.pull_request.base.sha": BASE,
    "github.event.pull_request.head.ref": BRANCH,
}
CHECKOUT = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"
NODE = "actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38"
UPLOAD = "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a"


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


class UniqueLoader(yaml.SafeLoader):
    def construct_mapping(self, node, deep=False):
        keys = [self.construct_object(key, deep=deep) for key, _ in node.value]
        need(all(type(key) is str for key in keys) and len(set(keys)) == len(keys), "YAML mapping keys")
        return super().construct_mapping(node, deep=deep)


def load_workflow(raw):
    need(not any(isinstance(token, (AliasToken, AnchorToken, TagToken)) for token in yaml.scan(raw)),
         "YAML alias/anchor/tag")
    return yaml.load(raw, Loader=UniqueLoader)


def same(left, right):
    # JSON comparison preserves bool/int distinctions in parsed YAML.
    return json.dumps(left, sort_keys=True) == json.dumps(right, sort_keys=True)


def parse_guard(text):
    found = []
    for item in text.split("&&"):
        match = re.fullmatch(r"([a-z_.]+) == ('[^']+'|[0-9]+|false)", item.strip())
        need(match is not None, "guard syntax")
        key, raw = match.groups()
        value = raw[1:-1] if raw.startswith("'") else False if raw == "false" else int(raw)
        found.append((key, value))
    return found


def validate(workflow):
    need(set(workflow) == {"name", "on", "permissions", "jobs"}, "workflow fields")
    need(workflow["on"] == {"pull_request": {"branches": ["fork-main"], "types": ["opened"],
         "paths": [".github/workflows/static-build-artifact-evidence.yml"]}}, "trigger scope")
    need(workflow["permissions"] == {"contents": "read"}, "permissions")
    need(set(workflow["jobs"]) == {"retain"}, "job scope")
    job = workflow["jobs"]["retain"]
    need(set(job) == {"if", "runs-on", "timeout-minutes", "steps"} and
         job["runs-on"] == "ubuntu-24.04" and job["timeout-minutes"] == 5, "job fields")
    clauses = parse_guard(job["if"])
    need(len(clauses) == len(EXPECT) and same(dict(clauses), EXPECT), "guard scope")
    # This table is the independent expected action/command/path contract, not
    # generated from the actual workflow. Only cosmetic names are ignored.
    checkout_common = {"persist-credentials": False, "set-safe-directory": False, "fetch-depth": 1}
    expect_steps = [
        {"uses": CHECKOUT, "with": {"ref": "${{ github.event.pull_request.head.sha }}",
                                    "path": "policy", **checkout_common}},
        {"uses": CHECKOUT, "with": {"ref": BASE, "path": "source", **checkout_common}},
        {"uses": NODE, "with": {"node-version": "24.22.3", "package-manager-cache": False}},
        {"working-directory": "source", "run": "npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org/"},
        {"run": "python3 -B policy/verification/static-build-artifact-evidence/build.py --self-test"},
        {"run": "python3 -B policy/verification/static-build-artifact-evidence/build.py", "env": {
            "ARTIFACT_PR_HEAD": "${{ github.event.pull_request.head.sha }}",
            "ARTIFACT_PR_BASE": "${{ github.event.pull_request.base.sha }}",
            "ARTIFACT_PR_REF": "${{ github.event.pull_request.head.ref }}",
            "ARTIFACT_PR_ACTION": "${{ github.event.action }}",
            "ARTIFACT_PR_NUMBER": "${{ github.event.pull_request.number }}"}},
        {"uses": UPLOAD, "with": {"name": "manga-translator-static-build-verification-only",
            "path": "evidence-static/static-stage-verification-only.tar\nevidence-static/manifest.json\nevidence-static/receipt.json\nevidence-static/SHA256SUMS\n",
            "retention-days": 1, "if-no-files-found": "error", "include-hidden-files": False,
            "overwrite": False, "archive": True}},
    ]
    steps = [{k: v for k, v in step.items() if k != "name"} for step in job["steps"]]
    need(same(steps, expect_steps), "exact steps")
    return clauses


def wrong(value):
    return not value if type(value) is bool else value + 1 if type(value) is int else "other"


def evaluate(clauses, values):
    return all(type(values.get(key)) is type(value) and values.get(key) == value for key, value in clauses)


def main():
    workflow = load_workflow(WORKFLOW.read_text(encoding="utf-8"))
    clauses = validate(workflow)
    keys = tuple(EXPECT)
    fp = fn = admitted = 0
    for bits in itertools.product((False, True), repeat=len(keys)):
        context = {key: EXPECT[key] if bit else wrong(EXPECT[key]) for key, bit in zip(keys, bits)}
        expected = sum(bits) == len(keys)  # independent complete requirement inventory
        actual = evaluate(clauses, context)
        fp += actual and not expected
        fn += expected and not actual
        admitted += actual
    need((fp, fn, admitted) == (0, 0, 1), "bounded guard oracle")
    killed = 0
    for key in keys:
        invalid = {**EXPECT, key: wrong(EXPECT[key])}
        need(not evaluate(clauses, invalid), "literal missing guard control")
        need(evaluate([pair for pair in clauses if pair[0] != key], invalid), "guard omission witness")
        killed += 1
    changes = [
        lambda w: w["on"].update(workflow_dispatch={}),
        lambda w: w["on"].update(pull_request_target=w["on"].pop("pull_request")),
        lambda w: w["permissions"].update(contents="write"),
        lambda w: w["permissions"].update(**{"id-token": "write"}),
        lambda w: w["jobs"]["retain"].update(environment="production"),
        lambda w: w["jobs"]["retain"].update(**{"runs-on": "self-hosted"}),
        lambda w: w["jobs"]["retain"].update(**{"if": w["jobs"]["retain"]["if"].split("&&", 1)[1]}),
        lambda w: w["jobs"]["retain"]["steps"][0]["with"].update(**{"persist-credentials": True}),
        lambda w: w["jobs"]["retain"]["steps"][1]["with"].update(ref="${{ github.event.pull_request.head.sha }}"),
        lambda w: w["jobs"]["retain"]["steps"][3].update(run="npm ci"),
        lambda w: w["jobs"]["retain"]["steps"][6]["with"].update(path="manga-static.tar"),
        lambda w: w["jobs"]["retain"]["steps"][6]["with"].update(**{"retention-days": 90}),
        lambda w: w["jobs"]["retain"]["steps"][6]["with"].update(overwrite=True),
        lambda w: w["jobs"]["retain"]["steps"][6].update(uses="actions/upload-artifact@v7"),
        lambda w: w["jobs"]["retain"]["steps"].append({"run": "echo synthetic"}),
    ]
    for change in changes:
        mutant = copy.deepcopy(workflow)
        change(mutant)
        try:
            validate(mutant)
        except ValueError:
            pass
        else:
            raise ValueError("workflow omission admitted")
    for raw in ("a: 1\na: 2\n", "a: &key 1\nb: *key\n", "a: !!str true\n"):
        try:
            load_workflow(raw)
        except ValueError:
            pass
        else:
            raise ValueError("ambiguous YAML admitted")
    variant = copy.deepcopy(workflow)
    variant["jobs"]["retain"]["if"] = variant["jobs"]["retain"]["if"].replace(
        "github.event.repository.private == false", "github.event.repository.private == 0")
    try:
        validate(variant)
    except ValueError:
        pass
    else:
        raise ValueError("typed guard variant admitted")
    print(json.dumps({"typed_guard_worlds": 2 ** len(keys), "admitted": admitted, "FP": fp, "FN": fn,
                      "guard_omission_witnesses": killed, "workflow_mutants_rejected": len(changes) + 1, "yaml_negatives": 3,
                      "actual_hosted_execution": "NOT_RUN", "authority": False}, sort_keys=True))


if __name__ == "__main__":
    main()
