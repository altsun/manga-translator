"""Independent exact-context controls at actual Python bridge entry points.
Only synthetic environment and intercepted paths; never invoke gh/network.
"""
import importlib.util
import json
import os
import sys
import types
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
for name, gate in (("verify-receipt-transport", "require_hosted_limiter"), ("verify-attested-subject", "require_hosted_runtime")):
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
# Actual subject entry must refuse unsupported runtime before request paths,
# source Git or provider calls, even for otherwise valid owner context.
subject = load("verify-attested-subject")
runtime_negative = runtime_positive = runtime_mutants = 0
def runtime_probe(module, platform, loader, expected_loader, expected_reason=None):
    global runtime_negative, runtime_positive
    with patch.dict(os.environ, owner, clear=True), patch.object(module.os, "name", platform), \
            patch.object(module, "load", side_effect=loader) as runtime_load, \
            patch.object(module, "parse_args", side_effect=Reached("request boundary")) as request:
        try:
            module.main([])
        except Reached:
            need(expected_reason is None and request.call_count == 1)
            runtime_positive += 1
        except ValueError as err:
            need(expected_reason is not None and str(err) == expected_reason and request.call_count == 0)
            runtime_negative += 1
        else:
            raise RuntimeError("unexpected runtime acceptance")
        need(runtime_load.call_count == expected_loader)
for platform in ("nt", "unsupported"):
    runtime_probe(subject, platform, RuntimeError("must not load runtime"), 0, "Unsupported hosted runtime")
def missing_loader(*args):
    raise ImportError("synthetic missing resource")
runtime_probe(subject, "posix", missing_loader, 1, "Unsupported hosted runtime")
runtime_probe(subject, "posix", lambda *args: types.SimpleNamespace(), 1, "Unsupported hosted runtime")
runtime_probe(subject, "posix", lambda *args: types.SimpleNamespace(resource=types.SimpleNamespace(RLIMIT_FSIZE=1)), 1, "Unsupported hosted runtime")
runtime_probe(subject, "posix", lambda *args: types.SimpleNamespace(resource=types.SimpleNamespace(setrlimit=lambda *a:None)), 1, "Unsupported hosted runtime")
runtime_probe(subject, "posix", lambda *args: types.SimpleNamespace(resource=types.SimpleNamespace(setrlimit=lambda *a:None,RLIMIT_FSIZE=1)), 1)
# Native platform witness: on Windows do not patch os.name, prove host refuses
# before runtime import/paths. On POSIX verify actual local runtime import and
# real resource module capabilities without invoking gh or opening request.
native_platform = os.name
if native_platform != "posix":
    with patch.dict(os.environ,owner,clear=True), patch.object(subject,"load",side_effect=RuntimeError("native unsupported load")) as loader, \
            patch.object(subject,"parse_args",side_effect=RuntimeError("native unsupported path")) as path:
        try:subject.main([])
        except ValueError as err:need(str(err)=="Unsupported hosted runtime" and not loader.called and not path.called)
        else:raise RuntimeError("native unsupported platform accepted")
    runtime_negative += 1
else:
    runtime = subject.require_hosted_runtime()
    need(callable(runtime.resource.setrlimit) and hasattr(runtime.resource,"RLIMIT_FSIZE"))
    runtime_positive += 1

source_text = (ROOT / "verify-attested-subject.py").read_text()
for anchor,replacement,platform,loader in [
    ('need(os.name == "posix", "Unsupported hosted runtime")','pass',"nt",
     lambda *a:types.SimpleNamespace(resource=types.SimpleNamespace(setrlimit=lambda *a:None,RLIMIT_FSIZE=1))),
    ('need(callable(getattr(limiter, "setrlimit", None)) and hasattr(limiter, "RLIMIT_FSIZE"),\n         "Unsupported hosted runtime")','pass',"posix",
     lambda *a:types.SimpleNamespace()),
]:
    need(source_text.count(anchor)==1)
    ns={"__name__":"runtime-mutant","__file__":str(ROOT/"verify-attested-subject.py")}
    exec(compile(source_text.replace(anchor,replacement),"<runtime-mutant>","exec"),ns)
    # Functions' globals remain in ns; intercept only intended loader and
    # path seam in that namespace, no actual provider invocation.
    with patch.dict(os.environ,owner,clear=True), patch.object(ns["os"],"name",platform), \
            patch.dict(ns,{"load":loader,"parse_args":lambda *a:(_ for _ in ()).throw(Reached("mutant request"))}):
        try:ns["main"]([])
        except Reached:runtime_mutants+=1
        else:raise RuntimeError("runtime mutant not distinguished")
print(json.dumps({"ownerBridgeEntryPositive": positives, "ownerBridgeEntryNegative": negatives,
                  "ownerContextMutants": 2, "runtimeNegative":runtime_negative, "runtimePositive":runtime_positive,
                  "runtimeMutants":runtime_mutants, "nativePlatform":native_platform, "providerCalls": 0}, sort_keys=True))
