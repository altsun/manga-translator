"""Verify the Actions workflow contract and its bounded event policy."""
from copy import deepcopy
from itertools import product
from pathlib import Path
from shlex import split
from subprocess import DEVNULL, run
from tempfile import TemporaryDirectory

import yaml

WORKFLOW = Path(__file__).resolve().parents[2] / ".github/workflows/ci.yml"
EXPECTED_EVENTS = {"pull_request", "push"}
DIAGNOSTIC_IF = "github.event_name == 'pull_request'"
DIAGNOSTIC_RUN = """# The PR merge checkout has the base as first parent. If it is missing,
# do not silently call the diagnostic verified.
set +e
git diff --quiet HEAD^1 HEAD -- verification/offline-page-check .github/workflows/ci.yml package.json package-lock.json
decision=$?
set -e
case "$decision" in
  0) echo 'Offline page diagnostic unchanged'; exit 0 ;;
  1) ;;
  *) exit "$decision" ;;
esac
pin=ff54c5c5c6ec8f2c33f99110f9c7a78c423d5bba
if ! git cat-file -e "$pin^{commit}"; then
  git fetch --no-tags --depth=1 origin "$pin"
fi
staging="$(mktemp -d)"
trap 'rm -rf -- "$staging"' EXIT
cp verification/offline-page-check/{build.mjs,core.js,diagnostic.js,check.mjs,check-chrome.mjs} "$staging/"
export MANGA_DIAGNOSTIC_REPO="$GITHUB_WORKSPACE"
cd "$staging"
node build.mjs
node check.mjs --write-synthetic-only
node check-chrome.mjs
"""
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
    DIAGNOSTIC_RUN,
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
            {"persist-credentials": False, "fetch-depth": 2},
        ),
        (
            setup,
            "actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38",
            {"node-version-file": ".node-version", "package-manager-cache": False},
        ),
    ]:
        assert set(step) == {"name", "uses", "with"}
        assert step["uses"] == action and step["with"] == inputs
    for step in runs:
        if step.get("run") == DIAGNOSTIC_RUN:
            assert set(step) == {"name", "if", "run"}
            assert step["if"] == DIAGNOSTIC_IF
            assert step["name"] == "Verify offline project diagnostic in Chrome (synthetic only)"
        else:
            assert set(step) in ({"name", "run"}, {"run"})
    assert [step["run"] for step in runs] == EXPECTED_RUNS
    return states


def verify_dependency_paths(config):
    """Execute the exact checked command on content-free temporary Git history."""
    steps = config["jobs"]["verify"]["steps"]
    diagnostic = next(step["run"] for step in steps if step.get("if") == DIAGNOSTIC_IF)
    gate = split(next(line for line in diagnostic.splitlines() if line.startswith("git diff ")))
    assert gate[:6] == ["git", "diff", "--quiet", "HEAD^1", "HEAD", "--"]

    # Expectations come from the dependency boundary, not from gate's pathspec.
    examples = [
        ("verification/offline-page-check/core.js", 1),
        (".github/workflows/ci.yml", 1),
        ("package.json", 1),
        ("package-lock.json", 1),
        ("docs/readme.md", 0),
        ("examples/package-lock.json", 0),
    ]
    with TemporaryDirectory() as directory:
        repo = Path(directory)
        def git(*args):
            run(["git", "-c", "user.name=CI Policy", "-c", "user.email=ci@example.invalid",
                 "-c", "commit.gpgsign=false", "-c", "core.hooksPath=.git/policy-no-hooks",
                 *args], cwd=repo, stdout=DEVNULL, stderr=DEVNULL, check=True)
        def commit(path, value):
            file = repo / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(value, encoding="utf-8")
            git("add", "--", path)
            git("commit", "-q", "-m", "synthetic path case")
        def decision(command):
            return run(command, cwd=repo, stdout=DEVNULL, stderr=DEVNULL, check=False).returncode

        git("init", "-q", "-b", "base", "--template=")
        commit("seed.txt", "synthetic seed")
        assert decision(gate) not in (0, 1), "missing first parent must not be treated as unchanged"
        for path, expected in examples:
            commit(path, "synthetic path witness")
            assert decision(gate) == expected, f"incorrect dependency gate for {path}"
            if path in ("package.json", "package-lock.json"):
                without = [word for word in gate if word != path]
                assert decision(without) == 0, "dependency-removal negative control did not isolate the omission"

        git("switch", "-q", "-c", "pr")
        commit("package-lock.json", "synthetic PR dependency")
        git("switch", "-q", "base")
        commit("docs/readme.md", "synthetic change already on base")
        git("merge", "-q", "--no-ff", "--no-edit", "pr")
        assert decision(gate) == 1, "PR merge must compare to first parent"
        second_parent = ["HEAD^2" if word == "HEAD^1" else word for word in gate]
        assert decision(second_parent) == 0, "second-parent substitution negative did not discriminate"
    return len(examples) + 3


def main():
    workflow = yaml.load(WORKFLOW.read_text(encoding="utf-8"), Loader=UniqueKeyLoader)
    cases = verify(workflow)
    path_cases = verify_dependency_paths(workflow)
    diagnostic_index = next(i for i,step in enumerate(workflow["jobs"]["verify"]["steps"])
                            if step.get("if") == DIAGNOSTIC_IF)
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
        lambda w: w["jobs"]["verify"]["steps"][0]["with"].update({"fetch-depth": 0}),
        lambda w: w["jobs"]["verify"]["steps"][diagnostic_index].pop("if"),
        lambda w: w["jobs"]["verify"]["steps"][diagnostic_index].update({"if": "always()"}),
        lambda w: w["jobs"]["verify"]["steps"][diagnostic_index].update({
            "run": DIAGNOSTIC_RUN.replace("HEAD^1 HEAD", "HEAD HEAD"),
        }),
        lambda w: w["jobs"]["verify"]["steps"][diagnostic_index].update({
            "run": DIAGNOSTIC_RUN.replace(" package.json", ""),
        }),
        lambda w: w["jobs"]["verify"]["steps"][diagnostic_index].update({
            "run": DIAGNOSTIC_RUN.replace(" package-lock.json", ""),
        }),
        lambda w: w["jobs"]["verify"]["steps"].pop(diagnostic_index),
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
    print(f"{cases} event/branch states, {path_cases} Git path cases, and {len(mutants)} policy mutants passed.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O: this checker requires assertions.")
    main()
