"""Independent exact-context controls at actual Python bridge entry points.
Only synthetic environment and intercepted paths; never invoke gh/network.
"""
import importlib.util
import json
import os
import sys
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def need(value):
    if not value:
        raise RuntimeError("owner bridge context literal oracle")


class Reached(Exception):
    pass


owner = {
    "GITHUB_REPOSITORY": "altsun/manga-translator",
    "GITHUB_REPOSITORY_ID": "1469579118",
    "GITHUB_EVENT_NAME": "workflow_run",
    "GITHUB_REF": "refs/heads/fork-main",
    "GITHUB_RUN_ATTEMPT": "1",
    "RUNNER_ENVIRONMENT": "github-hosted",
    "GITHUB_WORKFLOW_REF": "altsun/manga-translator/.github/workflows/release-owner-observation.yml@refs/heads/fork-main",
    "GITHUB_JOB": "owner-observe",
    "MANGA_RELEASE_OWNER_OBSERVATION_ENABLED": "true",
    "MANGA_RELEASE_RECEIPT_ENABLED": "true",
    "MANGA_RELEASE_GITHUB_RELEASE_ENABLED": "false",
    "SOURCE_SHA": "1" * 40,
    "ORIGINAL_RUN_ID": "301",
    "GH_TOKEN": "synthetic-token-0123456789",
}
mutations = [
    ("GITHUB_REPOSITORY", "other/repo"), ("GITHUB_REPOSITORY_ID", "7"),
    ("GITHUB_EVENT_NAME", "push"), ("GITHUB_REF", "refs/heads/main"),
    ("GITHUB_RUN_ATTEMPT", "2"), ("RUNNER_ENVIRONMENT", "self-hosted"),
    ("GITHUB_WORKFLOW_REF", "wrong"), ("GITHUB_JOB", "other"),
    ("MANGA_RELEASE_OWNER_OBSERVATION_ENABLED", "false"), ("MANGA_RELEASE_RECEIPT_ENABLED", "false"),
    ("MANGA_RELEASE_GITHUB_RELEASE_ENABLED", "true"),
]
negatives = positives = 0
for name, gate in (("verify-receipt-transport", "require_hosted_limiter"), ("verify-attested-subject", "parse_args")):
    m = load(name)
    def probe(env):
        with patch.dict(os.environ, env, clear=True), patch.object(sys, "argv", [name, "fixture"]),                 patch.object(m, gate, side_effect=Reached("synthetic boundary")) as sentinel:
            try:
                m.main()
            except Reached:
                need(sentinel.call_count == 1)
                return True
            except ValueError:
                need(sentinel.call_count == 0)
                return False
            raise RuntimeError("unexpected bridge result")
    need(probe(owner))
    positives += 1
    for key, value in mutations:
        need(not probe({**owner, key: value}))
        negatives += 1
    for key in ("MANGA_RELEASE_OWNER_OBSERVATION_ENABLED", "MANGA_RELEASE_RECEIPT_ENABLED", "GITHUB_WORKFLOW_REF"):
        missing = dict(owner)
        del missing[key]
        need(not probe(missing))
        negatives += 1
    # Owner mode is mutually exclusive with existing publication flag.
    need(not m.owner_context({**owner, "MANGA_RELEASE_GITHUB_RELEASE_ENABLED": "true"}))
    # Omission mutation of the owner mode predicate admits the non-owner flag.
    text = (ROOT / (name + ".py")).read_text()
    anchor = 'env.get("MANGA_RELEASE_OWNER_OBSERVATION_ENABLED") == "true"'
    need(text.count(anchor) == 1)
    namespace = {"__file__": str(ROOT / (name + ".py")), "__name__": "mutant"}
    exec(compile(text.replace(anchor, "True"), "<synthetic-mutant>", "exec"), namespace)
    need(namespace["owner_context"]({**owner, "MANGA_RELEASE_OWNER_OBSERVATION_ENABLED": "false"}))
print(json.dumps({"ownerBridgeEntryPositive": positives, "ownerBridgeEntryNegative": negatives,
                  "ownerContextMutants": 2, "providerCalls": 0}, sort_keys=True))
