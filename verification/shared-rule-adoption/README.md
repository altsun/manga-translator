# Shared-rule adoption evidence (L1)

Scope: preserve all tracked project/runtime/release content; copy the shared
verification policy byte-for-byte and append to existing root agent guidance.
Expected three documentation paths only. Base `70fa6ef5b3d925f9bbfe4e3e6e7e0bbd3a06587b`
(`fork-main`). Canonical source: Agent Ops `cf45125c85b0ed0639bea990ed99b67ebdc015d8`;
rule Git blob `50035f0dd5e8453e4c2f9b0d0dd5508f4b05aa85`.
The same blob was independently retrieved from live canonical main.

From repository root, replay against the proposed committed tree (for the
staged local candidate, use `INDEX` in place of `HEAD`):

```sh
BASE=70fa6ef5b3d925f9bbfe4e3e6e7e0bbd3a06587b
git diff --check "$BASE" HEAD
python3 - "$BASE" HEAD <<'PY'
import hashlib, subprocess, sys

base, head = sys.argv[1:]
def git(*args):
    return subprocess.check_output(["git", *args])
def blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()
def require(ok, reason):
    if not ok:
        raise ValueError(reason)

expected = {"AGENTS.md", ".agents/rules/shared/verification.md",
            "verification/shared-rule-adoption/README.md"}
paths = set(git("diff", "--name-only", base, head).decode().splitlines()) if head != "INDEX" else set(git("diff", "--cached", "--name-only", base).decode().splitlines())
prefix = subprocess.run(["git", "show", base + ":AGENTS.md"], capture_output=True)
require(prefix.returncode == 0 and blob(prefix.stdout) == "98422ceeeb2a0d75a3df609809a54af8a57f5915", "base blob mismatch")
read = lambda p: git("show", ("" if head == "INDEX" else head) + ":" + p)
agents, rule = read("AGENTS.md"), read(".agents/rules/shared/verification.md")
def verify(a, r, changed):
    require(changed == expected, "path set")
    require(a.startswith(prefix.stdout), "prefix")
    require(blob(a) == "5dc52601498e1359b550b8c5d17510065c99935c", "AGENTS blob")
    require(blob(r) == "50035f0dd5e8453e4c2f9b0d0dd5508f4b05aa85", "rule blob")
verify(agents, rule, paths)
print("PASS: exact documentation paths and source identities")
for a, r, p, reason in [
    (b"X" + agents, rule, paths, "prefix"),
    (agents, rule + b"\n", paths, "rule blob"),
    (agents, rule, paths | {"package.json"}, "path set"),
    (agents, rule, paths - {"verification/shared-rule-adoption/README.md"}, "path set"),
]:
    try:
        verify(a, r, p)
    except ValueError as e:
        require(str(e) == reason, "unexpected negative result")
    else:
        raise ValueError("negative survived: " + reason)
    print("PASS negative:", reason)
PY
```

Local staged/signed-candidate check: exact source identity and path set PASS,
four deliberate invalid controls rejected for the stated reasons. No app,
dependency, workflow, historical receipt or account-setting changes. The unchanged release classifier excludes AGENTS.md, .agents/ and verification/**/README.md; seven actual-function cases previously passed (these three paths excluded; executable verifier, workflow, package and version paths included). No release batch or publication authority.

This is reproducible documentation identity checking, not executable formal
proof, an enforced merge gate, production acceptance or security-clean result.
Ordinary applicable CI and exact-HEAD independent reviewer remain separate;
unknown or stale evidence remains HOLD. No manual scanner, paid service,
deployment or production data used. Full application suite NOT RUN locally
for this documentation-only change.
