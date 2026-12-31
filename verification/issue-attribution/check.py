"""Pinned issue-attribution adoption only; no provider or label writes."""
import argparse
import hashlib
import inspect
import itertools
import json
from pathlib import Path
import subprocess
import time

ROOT = Path(__file__).resolve().parents[2]
BASE = "22d54036774be0ab25c41f89eec1157a69771f15"
OLD_AGENTS = "c931b182233da36f408065407b1c4705a539ae9e"
OLD_PR = "8605d39193fcc35bcd7c8d1e8e0fe9c6b0af48ec"
BRANCH = "fork-main"
PIN = "2415ba5ff57e52eb5e72416fa6374fae5c8cb8e7"
SOURCE_BLOB = "d8b1d6f2425fd84ea6e885cacc1d64b1971081aa"
SECTION_SHA = "931e0f18532a6cef64c8c3fb85c104bf547258d819e3bcd93a5bade60f1c9b26"
SNAPSHOT = ".agents/rules/shared/issue-attribution.md"
PR_SNAPSHOT = ".agents/rules/shared/pr-attribution.md"
PROOF = "verification/issue-attribution"
EXPECTED = {"AGENTS.md", SNAPSHOT, PROOF + "/check.py", PROOF + "/README.md"}

# Literal expected addition, independently anchored to the reviewed source SHA.
APPEND = (f"""
## Shared agent-created issue attribution rule

Read and follow [the shared issue attribution rule](.agents/rules/shared/issue-attribution.md).
For the preceding PR attribution requirements referenced by this issue rule, read [the existing shared PR attribution rule](.agents/rules/shared/pr-attribution.md).
Pinned source: [Agent Ops core Git rule, issue attribution section](https://github.com/altsun/agent-ops/blob/{PIN}/catalog/rules/core/git.md#agent-created-issue-attribution).

This adopts only that section for the {chr(96)}{BRANCH}{chr(96)} branch; existing PR attribution and all other policy pins remain unchanged.
See [local adoption verification](verification/issue-attribution/README.md) and [canonical offline issue checks](https://github.com/altsun/agent-ops/blob/{PIN}/verification/issue-attribution/README.md).
No new issue, label, contributor, release or deployment authority is granted.
""").encode("ascii")


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args])


def optional(rev, path):
    entries = (git("ls-files", "--stage", "-z", "--", path)
               if rev == ":" else git("ls-tree", "-z", rev, "--", path))
    if not entries:
        return None
    if entries.count(b"\x00") != 1 or b"100644 " not in entries:
        raise ValueError("unexpected file type/stage")
    return git("show", (":" if rev == ":" else rev + ":") + path)


def oid(data):
    if data is None:
        return None
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data,
                        usedforsecurity=False).hexdigest()


def digest(data):
    if data is None:
        return None
    return hashlib.sha256(data).hexdigest()


def check(paths, old, new, section, prior, current):
    if paths != EXPECTED:
        return "scope"
    if oid(old) != OLD_AGENTS:
        return "baseline"
    if new != old + APPEND:
        return "append"
    if digest(section) != SECTION_SHA:
        return "section"
    if oid(prior) != OLD_PR or current != prior:
        return "prior"
    return "PASS"


def require(value, reason):
    if not value:
        raise SystemExit(reason)


def model(actual):
    paths, old, new, section, prior, current = actual
    reasons = ("scope", "baseline", "append", "section", "prior")
    witnesses = {}
    admitted = fp = fn = 0
    for bits in itertools.product((True, False), repeat=5):
        p = paths if bits[0] else paths | {"unrelated.txt"}
        o = old if bits[1] else old + b"\n"
        a = o + APPEND if bits[2] else o + APPEND.replace(PIN.encode(), b"0" * 40, 1)
        s = section if bits[3] else section + b"\n"
        c = current if bits[4] else (current or b"") + b"\n"
        args = p, o, a, s, prior, c
        expected = bits == (True, True, True, True, True)
        result = check(*args)
        admitted += result == "PASS"
        fp += result == "PASS" and not expected
        fn += result != "PASS" and expected
        if bits.count(False) == 1:
            index = bits.index(False)
            require(result == reasons[index], f"wrong reason {index}")
            witnesses[index] = args
    require((admitted, fp, fn) == (1, 0, 0), "oracle mismatch")
    # Actual source mutants: remove exactly one guard and prove its witness admits.
    source = inspect.getsource(check)
    guards = (
        "if paths != EXPECTED:",
        "if oid(old) != OLD_AGENTS:",
        "if new != old + APPEND:",
        "if digest(section) != SECTION_SHA:",
        "if oid(prior) != OLD_PR or current != prior:",
    )
    killed = 0
    for index, guard in enumerate(guards):
        require(source.count(guard) == 1, "mutation anchor drift")
        namespace = dict(globals())
        exec(compile(source.replace(guard, "if False:", 1), "<mutant>", "exec"), namespace)
        require(namespace["check"](*actual) == "PASS", "positive mutant changed")
        require(namespace["check"](*witnesses[index]) == "PASS", "mutant survived witness")
        killed += 1
    # Explicit independent negatives beyond the bounded grid.
    controls = (
        ((paths - {SNAPSHOT}, old, new, section, prior, current), "scope"),
        ((paths, old, new + b"\n", section, prior, current), "append"),
        ((paths, old, b"".join(line for line in new.splitlines(keepends=True)
                               if not line.startswith(b"For the preceding PR attribution")),
          section, prior, current), "append"),
        ((paths, old, new, None, prior, current), "section"),
        ((paths, old, new, section, (prior or b"") + b"x", (prior or b"") + b"x"), "prior"),
    )
    for args, reason in controls:
        require(check(*args) == reason, "specific control mismatch")
    return {"worlds": 32, "admitted": admitted, "FP": fp, "FN": fn,
            "reason_controls": len(witnesses) + len(controls), "mutants_killed": killed}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--revision", help="exact committed adoption revision; default index")
    args = parser.parse_args()
    start = time.monotonic()
    rev = args.revision or ":"
    if rev != ":":
        require(len(rev) == 40 and all(c in "0123456789abcdef" for c in rev),
                "revision must be full lowercase Git SHA")
        require(git("rev-parse", "--verify", rev).decode().strip() == rev,
                "revision identity")
        names = git("diff", "--name-only", "-z", BASE, rev)
    else:
        names = git("diff", "--cached", "--name-only", "-z", BASE)
        require(not git("diff", "--name-only", "-z"), "unstaged changes")
    paths = {p.decode("utf-8") for p in names.split(b"\0") if p}
    actual = (paths, optional(BASE, "AGENTS.md"), optional(rev, "AGENTS.md"),
              optional(rev, SNAPSHOT), optional(BASE, PR_SNAPSHOT),
              optional(rev, PR_SNAPSHOT))
    require(optional(BASE, SNAPSHOT) is None, "already adopted")
    require(optional(rev, PROOF + "/README.md") is not None, "unresolved local proof link")
    require(check(*actual) == "PASS", f"adoption mismatch: {check(*actual)}")
    print(json.dumps({"status": "PASS", "pin": PIN, "source_blob": SOURCE_BLOB,
                      "section_sha256": SECTION_SHA, **model(actual),
                      "elapsed_ms": round((time.monotonic() - start) * 1000)}, sort_keys=True))


if __name__ == "__main__":
    main()
