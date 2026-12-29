# Release verifier process budget

The release verifier remains a real Git integration check. It retains all
path-set, rollback, historical and CLI assertions from
`verification/release-version/check.mjs`, including the 10-second timeout for
each nested release CLI invocation. The wrapper fails the test on a timeout
or nonzero exit; neither is treated as successful verification.

## Windows budget and verification

On MSI with Node 24.22.1, Git 2.45.2.windows.1 and Python 3.12.0, the
unchanged standalone verifier passed in 31.8666 s, 32.0782 s and 32.0288 s.
Three original full-suite runs failed at the release wrapper with ETIMEDOUT
after 30.0188 s, 30.0235 s and 30.0147 s (wall time 31.4691, 31.5597,
31.5967 s). These measurements used a disposable checkout with the exact
tree of parent 2d203cc11b285a01da73ec627879166625db0293. Windows receives a
finite 45-second wrapper budget, 12.9218 s (40.3%) above the slowest
standalone run; the non-Windows 30-second budget and Ubuntu job's five-minute
limit are unchanged.

Candidate Windows runs used the 625728275351f0b7e4b2fcc804934d4ff06c9b84
checkout with only the test file changed (Git blob
1ea0560f10062f8066512e1a19c948d9058a9119); the dependencies were resolved
offline from the same locked jszip 3.10.2 and tesseract.js 7.0.0.
Three consecutive `npm.cmd test` runs passed 273/273 tests, no failures.
The release oracle completed in 32.3034, 32.6660, 32.8731 s; total wall
time 34.3900, 34.6209, 34.8300 s. This demonstrates headroom on the tested
device, not a guarantee under all loads or a hosted Windows CI result.

Run `node --test test/release-version.test.js` and `npm test` on the same
tree. The wrapper control runs real synthetic subprocesses: one emits a
success marker, one exits nonzero with an identifiable failure, and one must
raise ETIMEDOUT under a 100 ms budget before its own 500 ms fallback exit.
The short timeout tests failure propagation, not scheduler timer precision or
process-tree cleanup.

On Linux with Node 24.24.0, the wrapper subprocess controls passed. Running
that control with each of these single source changes rejected the mutant:
set Windows budget back to 30,000 ms; catch and suppress child failures;
remove the timeout from the exec options. The release oracle and its existing
4096 path-set states, 5 path mutants, 29 rollback states, 2 rollback mutation
controls and actual Git controls remain unchanged. Hosted CI and independent
review are separate gates. No deployment or application version changes.

## Windows contention investigation: Manga Translator PR #111 (29 Dec 2026)

Parent `08a7ccf2f66084255f0dfbd8e6123ec61b6c5d74`, fork-main base
`40ba5222cd2c53cb61795f092db4e17543d17fdb`. The exact hosted
[Linux run](https://github.com/altsun/manga-translator/actions/runs/52449784446)
passed; [Windows run](https://github.com/altsun/manga-translator/actions/runs/52449784373/job/162252790971)
failed its existing unit gate at the release batching/version-only Git oracle:
`spawnSync ... node.exe ETIMEDOUT` under the 45-second wrapper limit. The
later Windows formal/build gates were skipped. That hosted failure is
preserved, not reclassified as PASS.

### L3 test-only contract

Keep every release-oracle case, mutation, fresh Git observation, exact
timeout, test registration and existing CI policy. A native Git process
must really run; no result simulation, failed-check suppression, timeout
increase, production planner modification, or CI/workflow change.

On the MSI machine the existing Git command resolves the standard Git for
Windows `cmd/git.exe` process launcher. The same installation exposes the
actual `mingw64/bin/git.exe` executable. A local interleaved no-write probe
(12 `--version` calls through each) found averages 71.3 ms launcher and
34.3 ms direct, both exactly Git 2.45.2.windows.1. This is an observed
startup-cost comparison, not a claim that every Git command has the same
latency; host load is not controlled.

In the disposable test fixture only, select the actual binary after
checking the standard install structure, canonical path containment,
current command lookup, complete `version --build-options` and canonical
`--exec-path` identity. Unknown/mismatched/unavailable probes retain the
original Git command and normal failure behavior. The existing test-only
immutable-query cache uses exactly the prior key/admission rules; no new
cache entries or cached fresh/writable/failure/CLI responses. The same
actual Git commands, arguments, isolated config, working directories,
local synthetic repositories, hook settings, output/exit checks and
inner 10-second timeouts are retained.

Nine of the ten uncached fresh CLI parity witnesses may resolve the selected
native binary using only their own copied child environment. That copy
changes precisely one case-insensitive PATH key (never the process-wide,
user or system PATH or config), first revalidating actual command
resolution and complete build/exec-path identity. Any mismatch or ambiguous
PATH keeps the original environment. The first native parity witness and
both hostile replacement controls retain the original launcher. All ten
native CLI witnesses and both replacement controls still use fresh
uncached subprocesses. This selection is not used to run Git against a
real repository, alter a policy wrapper or establish any production
release authority.

### Oracle and non-vacuity

Independent finite admission oracle uses fixed literal installation
descriptors and seven independently labeled properties: 128 worlds, one
valid admission, 127 refusals, four actual-source mutants rejected
(resolved path containment, launcher lookup, build identity, exec-path
identity). The non-Windows lane makes no probes, and an unavailable probe
preserves the original Git command. A distinct child environment oracle
uses the exact expected copied PATH and four independent admission
properties: 16 worlds, one admission, 15 refusals, three actual-source
mutants (lookup, build, exec-path) rejected; four unavailable/ambiguous
guards. Original environment remains unchanged in every world. Positive
controls establish genuine direct executable and child environment
selection. Seven actual fresh launcher-vs-direct Git observations check
exact status/stdout/stderr on the same disposable fixture (including an
invalid ref, dirty status and replacement adversary).

Observed actual final oracle counts are unchanged: 4,096 path-set states,
five path mutants, 29 rollback states, two rollback mutation controls,
64 historical tuples, six historical mutants, 220 immutable native
observations, 1,403 exact cached repetitions, 86 fresh live/other
observations, ten uncached native CLI parity witnesses and two uncached
replacement controls. Nine fresh parity subprocesses use the revalidated
direct binary; one and both replacement controls use the original
launcher. Neither Windows nor Linux CI is changed. The existing Windows
CI policy check remains 256 subsets, one valid, LF/CRLF, 16 refusals.

### Native receipt and limits

MSI Windows, existing Node 24.22.1, npm 11.20.0, Git 2.45.2.windows.1,
existing offline dependencies. Hosted Node pin remains 24.22.3.

Preserve the prior actual failures, including the default parallel test in
the OCR PR (349 tests, 344 pass, four host-only skips, one release-oracle
timeout) and prior successful serial release oracle **44,288.4 ms**.
A serial-only experiment against this exact parent still failed
`npm test -- --test-concurrency=1` at **45,021.7 ms**. A first native-binary
experiment (all raw parity witnesses still using launcher) also failed
the unchanged isolated gate at **45,013.6 ms**; additional diagnostic
completion took **51,229 ms**, not gate acceptance. Neither ineffective
experiment was adopted in CI. This shows that scheduling or launcher
selection alone did not reliably resolve the observed contention.

Final fixture-only selection, with original caps and actual new source:

| Native command | Result | release-oracle duration |
| --- | --- | ---: |
| `node --test test/release-version.test.js` | exit 0, 2/2 | 42,611.3 ms |
| `node verification/release-version/check.mjs` | exit 0, diagnostic only, counts above | 38,579 ms total |
| `npm test` | exit 0, 349 total, 345 pass, four existing host-only skips, 0 failed; 45,078 ms suite | 41,148.4 ms |
| `npm test -- --test-concurrency=1` | exit 0, same 349/345/4; 63,311 ms suite | 41,974.8 ms |
| `node verification/windows-ci/check.mjs` | exit 0, unchanged policy | N/A |

All three actual bounded runs completed below the unchanged 45,000 ms
Windows wrapper cap (2.39–3.85 s observed margin). Those are native
observations, not a statistical guarantee against slower hosted runners
or other loads. Non-Windows runtime and 30-second cap are unchanged;
the next exact ordinary Linux and Windows hosted CI runs remain required.
No scanner/security verdict, actual OCR, production Git operation,
version bump, dispatch or deployment is asserted.

Independent registration comparison of five complete native Node reporter
logs (old default failure, old serial pass, failed serial-only experiment,
final default and final serial) found **identical multisets of 349
distinct names**, including each release test exactly once. The 57
existing test files, package test command and workflow were unchanged.
A registration log cannot prove test correctness; the actual mutation,
case and parity counts above are the separate behavioral evidence.
For rerun, compare the complete reporter lines before its total summary
using the following independent name projection (supply decoded text
logs; for legacy Windows PowerShell UTF-16 redirected output first
decode UTF-16 and correct its OEM CP437/UTF-8 mojibake):

```python
from collections import Counter
import re

def inventory(decoded_report):
    names = []
    for line in decoded_report.splitlines():
        if line.startswith("ℹ tests"):
            break
        match = re.fullmatch(r"[✔✖﹣] (.*?) \([0-9.]+ms\)(?: #.*)?", line)
        if match:
            names.append(match.group(1))
    return Counter(names)

# For each complete report:
# assert inventory(report) == inventory(baseline)
# assert sum(inventory(report).values()) == 349
# assert inventory(report)["release verifier wrapper preserves its platform caps and child failures"] == 1
# assert inventory(report)["release batching and version-only writes satisfy the bounded Git oracle"] == 1
```
