"""Offline exact preimage preservation proof for the two-lane Git oracle."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
BASE = "4cc8fb8808b0cbd121b1d2353629d86c15017f1a"
CHECK = "verification/release-version/check.mjs"
TEST = "test/release-version.test.js"


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def committed(path):
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}
    env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
               GIT_NO_LAZY_FETCH="1", GIT_NO_REPLACE_OBJECTS="1", GIT_ALLOW_PROTOCOL="",
               GIT_TERMINAL_PROMPT="0")
    result = subprocess.run(["git", "-C", str(ROOT), "show", f"{BASE}:{path}"],
                            env=env, capture_output=True, timeout=10, check=False)
    require(result.returncode == 0, "exact local prior object unavailable")
    return result.stdout


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def block(text, start, end):
    require(text.count(start) == 1 and text.count(end) == 1, "ambiguous block anchor")
    a, b = text.index(start), text.index(end)
    require(a < b, "block order")
    return text[a:b].strip()


def main():
    old = committed(CHECK).decode("utf-8")
    new = (ROOT / CHECK).read_text(encoding="utf-8")
    core_start = "  checkFixtureBinaryParity('rev-parse', '--verify', 'HEAD^{commit}');"
    history_start = "  // Historical suffix policy"
    core = block(old, core_start, history_start)
    for a, b in (("const docs = snapshot", "docs = snapshot"),
                 ("const repair = snapshot", "repair = snapshot")):
        require(core.count(a) == 1, "hoisted declaration anchor")
        core = core.replace(a, b)
    require(core == block(new, core_start, "  completed.push('core');"),
            "core actual scenario changed")
    finish = "  assert.match(replacedCandidate.stderr, /Unexpected release commit subject/);"
    history = block(old, history_start, finish) + "\n" + finish
    require(history == block(new, history_start, finish) + "\n" + finish,
            "historical actual scenario changed")
    model = block(old, "const knownAllocation = ", "const root = realpathSync")
    require(model == block(new, "const knownAllocation = ", "const root = realpathSync"),
            "existing pure models and admission mutations changed")
    names = lambda source: re.findall(r"^test\('([^']+)'", source, re.M)
    expected = ["release verifier wrapper preserves its platform caps and child failures",
                "release batching and version-only writes satisfy the bounded Git oracle"]
    require(names(committed(TEST).decode("utf-8")) == expected
            and names((ROOT / TEST).read_text(encoding="utf-8")) == expected, "registration changed")
    protected = ["scripts/prepare-release.mjs", ".github/workflows/ci.yml",
                 "package.json", "package-lock.json", "src/version.js"]
    for path in protected:
        require(committed(path) == (ROOT / path).read_bytes(), "protected source bytes changed")
    print(json.dumps({"base": BASE, "core_lines": len(core.splitlines()), "core_sha256": digest(core),
                      "history_lines": len(history.splitlines()), "history_sha256": digest(history),
                      "model_sha256": digest(model), "registrations": expected,
                      "protected_bytes_exact": len(protected)}, sort_keys=True))


if __name__ == "__main__":
    main()
