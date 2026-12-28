"""Exact immutable-source adoption; local policy scope, not runtime enforcement."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

BASE = "32871e502321809c466b0d054f6b44a39b267433"
OLD = b"cf45125c85b0ed0639bea990ed99b67ebdc015d8"
NEW = b"28ce57b54b022b04572abd018be936395418f13a"
OLD_BLOB = "50035f0dd5e8453e4c2f9b0d0dd5508f4b05aa85"
NEW_BLOB = "342cb5bcf6cf8a1dd880ba7d22f8315dfdc7f65a"
PIN_PATH = ".agents/rules/shared/verification.md"
SNAPSHOT = True
ROOT = Path(__file__).resolve().parents[2]
EXPECTED = {
    "AGENTS.md",
    "verification/shared-rule-ui-screenshot-adoption/check.py",
    "verification/shared-rule-ui-screenshot-adoption/README.md",
    ".agents/rules/shared/verification.md",
}

def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args])

def get(rev, path):
    try:
        return subprocess.check_output(["git", "-C", str(ROOT), "show", f"{rev}:{path}"],
                                       stderr=subprocess.DEVNULL)
    except subprocess.CalledProcessError:
        return None

def oid(data):
    if data is None:
        return None
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data, usedforsecurity=False).hexdigest()

def check(paths, old_agents, agents, prev, snap):
    if paths != EXPECTED:
        return "paths"
    if old_agents is None or old_agents.count(OLD) != 1 or OLD in (agents or b""):
        return "pin"
    if agents is None or agents.count(NEW) != 1:
        return "pin"
    # Independently specified unchanged-byte relation: only the single source SHA may differ.
    if agents.replace(NEW, OLD, 1) != old_agents:
        return "other-agent-guidance"
    if SNAPSHOT:
        if oid(prev) != OLD_BLOB:
            return "old-snapshot"
        if oid(snap) != NEW_BLOB:
            return "snapshot"
    elif prev is not None or snap is not None:
        return "unexpected-snapshot"
    return "PASS"

def require(ok, msg):
    if not ok:
        raise SystemExit(msg)

def main():
    require(__debug__, "Adoption checker requires assertions enabled")
    staged = len(sys.argv) == 2 and sys.argv[1] == "--staged"
    require(len(sys.argv) <= 2, "expected --staged or candidate commit")
    rev = "" if staged else (sys.argv[1] if len(sys.argv) == 2 else "HEAD")
    if staged:
        require(git("rev-parse", "HEAD").decode().strip() == BASE, "staged base mismatch")
        diff = git("diff", "--cached", "--name-only", "-z", BASE)
    else:
        require(git("rev-parse", f"{rev}^").decode().strip() == BASE, "candidate base mismatch")
        diff = git("diff", "--name-only", "-z", BASE, rev)
    paths = set(filter(None, diff.decode().split("\0")))
    old_agents, agents = get(BASE, "AGENTS.md"), get(rev, "AGENTS.md")
    prev, snap = get(BASE, PIN_PATH), get(rev, PIN_PATH)
    require(check(paths, old_agents, agents, prev, snap) == "PASS", "exact adoption mismatch")
    controls = [
        ("missing-diff-path", paths - {"AGENTS.md"}, agents, prev, snap, "paths"),
        ("extra-historical-path", paths | {"verification/pr-attribution/README.md"},
         agents, prev, snap, "paths"),
        ("stale-pin", paths, old_agents, prev, snap, "pin"),
        ("wrong-pin", paths, agents.replace(NEW, b"0" * 40), prev, snap, "pin"),
        ("tampered-existing-guidance", paths, agents + b"\nother guidance\n",
         prev, snap, "other-agent-guidance"),
    ]
    if SNAPSHOT:
        controls += [
            ("stale-snapshot", paths, agents, prev, prev, "snapshot"),
            ("tampered-snapshot", paths, agents, prev, snap + b"\n", "snapshot"),
            ("drifted-old-snapshot", paths, agents, prev + b"\n", snap, "old-snapshot"),
        ]
    else:
        controls += [("unexpected-snapshot", paths, agents, prev, b"unexpected", "unexpected-snapshot")]
    for name, changed, new_agents, old_snap, new_snap, expected in controls:
        require(check(changed, old_agents, new_agents, old_snap, new_snap) == expected,
                f"negative control mismatch: {name}")
    print(json.dumps({
        "status": "PASS", "base": BASE, "source": NEW.decode(),
        "source_blob": NEW_BLOB, "snapshot_blob": oid(snap),
        "agent_blob": oid(agents), "positive": 1,
        "negative": len(controls), "controls": [c[0] for c in controls],
        "changed_paths": sorted(paths), "limits": "local policy identity only",
    }, sort_keys=True))

if __name__ == "__main__":
    main()
