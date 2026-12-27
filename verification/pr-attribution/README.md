# Shared PR attribution rule adoption (Manga Translator, L1)

The tracked [attribution rule](../../.agents/rules/shared/pr-attribution.md)
is the exact bytes from the heading `## Agent-created pull request attribution`
through its final content line and terminating LF, excluding the single
inter-heading separator blank line and the next heading `## Post-merge cleanup` in the
[canonical Agent Ops Git rule](https://github.com/altsun/agent-ops/blob/375b4d6ef149fd72670e6fec854d3d3aefab9951/catalog/rules/core/git.md).
Source Git blob: `824be46b8f8ad0997c9d0325e20ae84d50b31d66`. Section: 4295 bytes, Git blob
`8605d39193fcc35bcd7c8d1e8e0fe9c6b0af48ec`, SHA-256 `d7ef607a3a6c2beb9bc796bde6f1cd4955af2d78d2edb129b1f94a2661ba66c9`.

This file deliberately resolves the exact section's relative evidence link.
The [canonical offline reference and verification evidence](https://github.com/altsun/agent-ops/blob/375b4d6ef149fd72670e6fec854d3d3aefab9951/verification/pr-attribution/README.md)
remain in Agent Ops; no local copy of the executable attribution checker is
claimed or required by this documentation adoption. The canonical bounded
model is not a live label writer or proof of GitHub permissions. Consumer
adoption verifies section delivery and non-doc invariance only. Actual label
definitions/attachment require their own authorization and re-observation;
there is no automatic label or historical relabeling operation here.

Incremental base: `515966ea0a607f89c496892ac4a1b25a149ec205`. Three allowed changes only:
`AGENTS.md`, `.agents/rules/shared/pr-attribution.md`,
`verification/pr-attribution/README.md`. Existing verification rule, prior
evidence, runtime, dependency/lock, CI, publication and version files are
unchanged. Only ordinary Ubuntu/Windows PR and push CI applies. The existing release workflow is restricted to version metadata paths; this guidance-only change does not allocate a version or authorize release.

## Reproducible independent section and path check

Run this from the candidate checkout with Python 3, setting `AO_CHECKOUT` to
an authorized clone that contains the pinned immutable Agent Ops commit.
The checker uses local Git objects only, no network or installed dependencies.

```python
import hashlib
import os
import posixpath
import subprocess

if not __debug__:
    raise RuntimeError("Run the adoption check without optimization")

def git(*args):
    return subprocess.check_output(["git", *args])

base = "515966ea0a607f89c496892ac4a1b25a149ec205"
source = "375b4d6ef149fd72670e6fec854d3d3aefab9951"
ao = os.environ["AO_CHECKOUT"]
source_path = "catalog/rules/core/git.md"
assert git("-C", ao, "rev-parse", source + ":" + source_path).strip() == (
    b"824be46b8f8ad0997c9d0325e20ae84d50b31d66")
raw = git("-C", ao, "show", source + ":" + source_path)
start = b"## Agent-created pull request attribution\n"
end = b"## Post-merge cleanup\n"
assert raw.count(start) == raw.count(end) == 1
span = raw[raw.index(start):raw.index(end)]
assert span.endswith(b"\n\n")
expected = span[:-1]  # exclude only the separator blank line
rule = ".agents/rules/shared/pr-attribution.md"
bridge = "verification/pr-attribution/README.md"
actual = git("show", "HEAD:" + rule)

def exact(value):
    return value == expected

assert exact(actual)
assert hashlib.sha256(actual).hexdigest() == "d7ef607a3a6c2beb9bc796bde6f1cd4955af2d78d2edb129b1f94a2661ba66c9"
assert git("rev-parse", "HEAD:" + rule).strip() == b"8605d39193fcc35bcd7c8d1e8e0fe9c6b0af48ec"

def entries(ref):
    return dict((row.split(b"\t", 1)[1], row.split(b"\t", 1)[0])
                for row in git("ls-tree", "-rz", ref).split(b"\0") if row)

before, after = entries(base), entries("HEAD")
allowed = {rule.encode(), bridge.encode()}

def scope(old, new):
    return (set(old) <= set(new) and set(new)-set(old) == allowed
            and {p for p in old if old[p] != new[p]} == {b"AGENTS.md"}
            and old[b"AGENTS.md"].split()[0] == new[b"AGENTS.md"].split()[0]
            and all(new[p].split()[0] == b"100644" for p in allowed))

assert scope(before, after)
old_agents = git("show", base + ":AGENTS.md")
new_agents = git("show", "HEAD:AGENTS.md")
assert new_agents.startswith(old_agents)
assert new_agents[len(old_agents):].count(rule.encode()) == 1
assert posixpath.normpath(posixpath.join(posixpath.dirname(rule),
                                      "../../../verification/pr-attribution/README.md")) == bridge
assert bridge.encode() in after
# Independent negative controls: changed section byte, unrelated tree entry,
# and absent provenance bridge are each rejected by the same predicates.
assert not exact(actual[:-1] + b"!")
probe = dict(after)
assert b"README.md" in before
probe[b"README.md"] = b"unexpected blob or mode"
assert not scope(before, probe)
probe = dict(after)
probe.pop(bridge.encode())
assert not scope(before, probe)
print("PASS:", len(before)-1, "unchanged existing entries; exact section and bridge; three controls")
```

This is an L1 documentation delivery check, not new proof of application,
labels, security, billing or deployment behavior. Ordinary applicable CI
and exact independent review remain separate gates.

Observed staged-tree result: **PASS**, 464 unchanged existing path/blob/mode entries, exact section and provenance bridge; all three deliberate invalid scope/section controls rejected. Re-run on signed HEAD before publication. No executable consumer verifier or live label write is asserted by this check.
