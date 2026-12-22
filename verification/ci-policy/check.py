"""Verify the Actions workflow contract and its bounded event policy."""
from copy import deepcopy
from itertools import product
from pathlib import Path

import yaml

WORKFLOW = Path(__file__).resolve().parents[2] / ".github/workflows/ci.yml"
EXPECTED_EVENTS = {"pull_request", "push"}
EXPECTED_RUNS = [
    "npm ci --ignore-scripts --no-audit --no-fund",
    "npm test",
    "npm run verify:formal",
    "npm run verify:cleanup-browser -- --split all",
    "node verification/cleanup-baseline/check-line-mask.mjs\n"
    "node verification/cleanup-baseline/check-line-mask-mutations.mjs\n"
    "npm run verify:cleanup-browser -- --line-mask\n",
    "node verification/cleanup-baseline/check-segmentation-mask.mjs\n"
    "node verification/cleanup-baseline/check-segmentation-mask-mutations.mjs\n"
    "npm run verify:cleanup-browser -- --mask-compare\n",
    "npm run verify:cleanup-review",
    "npm run verify:cleanup-browser -- --workspace-page-ids",
    "npm run verify:controls",
    "node verification/ink-mask/check.mjs",
    "node verification/translation-display/check.mjs",
    "node verification/region-guides/check.mjs",
    "node verification/pages-hosting/check.mjs",
    "node scripts/prepare-pages.mjs",
]


class UniqueKeyLoader(yaml.SafeLoader):
    """Fail on a repeated key instead of silently switching CI policy."""

    def construct_mapping(self, node, deep=False):
        result = super().construct_mapping(node, deep=deep)
        assert len(result) == len(node.value), "duplicate YAML key"
        return result


def admitted(triggers, event, base, head):
    config = triggers.get(event)
    if config is None:
        return False
    branch = base if event == "pull_request" else head
    return branch in config["branches"]


def verify(config):
    assert set(config) == {"name", "on", "permissions", "concurrency", "jobs"}
    triggers = config["on"]
    assert set(triggers) == EXPECTED_EVENTS
    assert all(set(options) == {"branches"} for options in triggers.values())
    states = 0
    branches = ["fork-main", "main", "feature", "fork-main/child"]
    for event, base, head in product(
        ["pull_request", "push", "pull_request_target", "workflow_dispatch", "schedule"],
        branches,
        branches,
    ):
        expected = (event == "pull_request" and base == "fork-main") or (
            event == "push" and head == "fork-main"
        )
        assert admitted(triggers, event, base, head) == expected
        states += 1
    assert all(options["branches"] == ["fork-main"] for options in triggers.values())
    assert config["permissions"] == {"contents": "read"}
    assert config["concurrency"] == {
        "group": "ci-${{ github.ref }}", "cancel-in-progress": True
    }

    assert set(config["jobs"]) == {"verify"}
    job = config["jobs"]["verify"]
    assert set(job) == {"name", "runs-on", "timeout-minutes", "steps"}
    assert job["runs-on"] == "ubuntu-24.04" and job["timeout-minutes"] == 5
    checkout, setup, *runs = job["steps"]
    for step, action, inputs in [
        (
            checkout,
            "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
            {"persist-credentials": False},
        ),
        (
            setup,
            "actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38",
            {"node-version-file": ".node-version", "package-manager-cache": False},
        ),
    ]:
        assert set(step) == {"name", "uses", "with"}
        assert step["uses"] == action and step["with"] == inputs
    assert all(set(step) in ({"name", "run"}, {"run"}) for step in runs)
    assert [step["run"] for step in runs] == EXPECTED_RUNS
    return states


def main():
    workflow = yaml.load(WORKFLOW.read_text(encoding="utf-8"), Loader=UniqueKeyLoader)
    cases = verify(workflow)
    mutants = [
        lambda w: w["on"]["pull_request"]["branches"].append("main"),
        lambda w: w["on"].update({"pull_request_target": {"branches": ["fork-main"]}}),
        lambda w: w["permissions"].update({"contents": "write"}),
        lambda w: w["jobs"]["verify"]["steps"][0]["with"].update({"persist-credentials": True}),
        lambda w: w["jobs"]["verify"]["steps"][1].update({
            "with": {"node-version": "24", "package-manager-cache": False}
        }),
        lambda w: w["jobs"]["verify"]["steps"][1]["with"].update({
            "node-version-file": "unreviewed-node-version"
        }),
        lambda w: w["jobs"]["verify"]["steps"].pop(3),
        lambda w: w["jobs"]["verify"]["steps"][5].update({"run": "npm run verify:cleanup-browser -- --split dev"}),
        lambda w: w["jobs"]["verify"]["steps"][6].update({
            "run": w["jobs"]["verify"]["steps"][6]["run"].replace("--line-mask", "--split holdout"),
        }),
        lambda w: w["jobs"]["verify"]["steps"].pop(7),
        lambda w: w["jobs"]["verify"]["steps"].pop(8),
        lambda w: w["jobs"]["verify"]["steps"].pop(9),
        lambda w: w["jobs"]["verify"]["steps"][7].update({
            "run": w["jobs"]["verify"]["steps"][7]["run"].replace("--mask-compare", "--split all"),
        }),
        lambda w: w["jobs"]["verify"]["steps"][7].update({
            "run": w["jobs"]["verify"]["steps"][7]["run"].replace(
                "node verification/cleanup-baseline/check-segmentation-mask-mutations.mjs",
                "true",
            ),
        }),
        lambda w: w["jobs"]["verify"]["steps"][8].update({
            "run": "true",
        }),
        lambda w: w["jobs"]["verify"]["steps"][9].update({
            "run": "npm run verify:cleanup-browser -- --split all",
        }),
        lambda w: w["jobs"]["verify"]["steps"].append({"name": "Publish", "run": "deploy"}),
    ]
    for mutate in mutants:
        candidate = deepcopy(workflow)
        mutate(candidate)
        try:
            verify(candidate)
        except AssertionError:
            continue
        raise AssertionError("verifier accepted a mutated workflow")
    print(f"{cases} event/branch states and {len(mutants)} negative controls passed.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O: this checker requires assertions.")
    main()
