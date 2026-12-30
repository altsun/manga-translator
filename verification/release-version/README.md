## Recurrent hosted Windows timeout: bounded two-lane fixture (2026-12-30, L3)

Exact prior #115 Draft HEAD `4cc8fb8808b0cbd121b1d2353629d86c15017f1a`,
base `dd7d581a3b1edeadc67fd941b6bea3a289a303bb`. Its existing release
oracle byte-matched the earlier #111 fixture optimization. #114 Windows
attempt 2 passed (355 passed/4 skipped), but #115 Windows original
job 162975797325 and already-authorized retry 162978102530 both failed
the exact same unit's 45-second subprocess cap (45,003.9562 /
45,010.0529 ms); Ubuntu run 52663017597 passed. No new hosted retry is
part of this correction.

**Risk L3, verification correctness and bounded execution.** Preserve
all actual release planning/version-only/cutover/history/adversary
assertions, model populations, existing native Git reads and mutation
controls, and the two original Node test registrations. No production
release script, package/lock/version, CI workflow, timeout value,
provider access or release authority is changed. The single original
test now requires two distinct, sequential, independent completed
child receipts (core and history); each has the original hard
45,000ms Windows / 30,000ms non-Windows cap. A failed, timed-out,
missing, repeated, malformed, incorrectly identified or nonmatching
receipt fails the unit. The two-child worst-case time bound is
90 seconds Windows / 60 seconds non-Windows plus minimal synchronous
parent join overhead, versus the old one-child bound; this is an
explicit partition of actual proof, not a silent timeout increase or
relaxation of an individual child cap. Existing CI job timeout remains
unchanged. No parallel child scheduling or throughput guarantee is
assumed. The default direct `node verification/release-version/check.mjs`
still runs the complete original scenario sequence as a diagnostic.

### Actual partition and independent oracle

The core lane executes every original assertion through the legacy
cutover. The historical lane independently seeds the exact literal
initial release/docs/source/test/version-only/repair first-parent
fixture and executes every original suffix, adoption and replacement
assertion. The original first actual uncached CLI parity remains on
the launcher in core; the other nine and two replacement controls
remain fresh actual native subprocesses in history, with the original
same-build/exec-path validation before selecting a direct binary.
Six direct/launcher observations are in core and one in history
on admitted Windows; none required for non-Windows. Both lanes rerun
the unchanged small pure models and admission mutants (not counted
twice as independent coverage).

Independent actual Git seed witness joins the release tree and
**all five** first-parent tree IDs and literal commit subjects.
The native core (actual tested CLI writes), independent native
history (literal seeded writes), complete native diagnostic and
both WSL lanes emitted identical six tree IDs and chain. See
[actual machine receipts](lane-receipts.json) SHA-256
`4880b894946d6686c52fc08e180435d97e5d40d9e665f725f595465a8b8d571f`.
The independent join oracle checks both literal lane IDs/completion
markers, full fixture lineage/tree equality, exact population
coverage, every 1+9 parity and 0+2 replacement observation, and
platform-dependent direct/launcher counts. Its positive joined
receipt succeeds; missing/duplicate receipts, duplicate/missing
machine records and propagated child failure are explicitly rejected.
Five reason-specific actual-source omissions each admit their
corresponding independently broken literal witness and are killed:
duplicate lane identity, missing completion, mismatched intermediate
tree, lost native parity, lost replacement observation. In this
bounded literal join-control set, observed FP/FN = 0/0. Existing
wrapper positive/failure/slow-child controls remain unchanged.
This is evidence of enumerated/explicit properties, not arbitrary
host scheduler behavior.

`python -I -B verification/release-version/check-lane-source.py`
and `python -I -B -O verification/release-version/check-lane-source.py`
both passed using the exact local prior commit object (requires an
LF checkout of unchanged protected files; missing prior object or
source drift fails closed, no fetch). It independently checks the
113-line real core block unchanged except hoisted docs/repair
declarations (normalized SHA-256
`b14a6fead4d65439c2ac1675645ca028cdbe3009b93223adc2f0533f43a5194c`),
79-line historical block unchanged (normalized SHA-256
`dfdb510166fc534c4277eb88d469d9bf772db89290e0a279fa7194f147b7a83c`),
pure models and fixture-admission mutations unchanged, two exact
registration names and five protected production/CI/version files
byte-identical. A first source-proof anchor was ambiguous and refused;
corrected to the unique exact original HEAD query before both passing
modes. No source assertion was suppressed.

### Measured hotspots and results

Native local original instrumented complete diagnostic on Node
26.13.0 completed 20.199s; temporary profiling script was removed.
12 uncached CLI subprocesses consumed 11.017s (~55% time),
220 immutable native observations 4.023s, 86 fresh live/other
observations 1.428s, 95 direct fixture Git calls 2.731s,
1,403 cached repetitions. These are disjoint instrumentation buckets
for the original local run; not direct measurements of hosted timing.

| Command / environment | Actual result |
| --- | --- |
| Windows original complete diagnostic (instrumented) | exit 0, 20.199s |
| Windows corrected core / history measured separately | exit 0, 6.531 / 15.453s |
| Windows corrected default complete diagnostic | exit 0, 20.136s |
| Windows corrected bounded `node --test test/release-version.test.js` | 2/2 pass, release oracle 23.648s, suite 23.938s |
| Windows exact prior full `npm test` | 359 tests: 354 pass, 4 skip, 1 unchanged local alias failure; old oracle24.248s |
| Windows corrected full `npm test` | same 359/354/4/1; new oracle24.377s |
| WSL Node22.24.0 targeted two-lane wrapper | 2/2 pass, oracle3.326s |
| WSL core / history separate | exit 0, 1.308 / 2.243s |
| WSL full `node --test` | 359/359 pass, 0 skipped/failed, suite7.608s |

The largest measured native child fell from 20.136s complete to
15.453s (-23.3%), with the summed separately measured lanes21.985s
(+9.2%) because independent fixture/cache setup adds work.
Core+history 251 immutable native observations +1,372 cached repeats
vs unchanged complete220+1,403 (same total immutable query count;
31 previously cached observations now legitimately fresh across
isolated caches), 86 fresh live/other exactly, 10 actual native
parity witnesses, 2 replacement controls, 7 direct/launcher parity
on Windows, unchanged 4,096 path worlds/5 mutants,29 rollback/2
mutants,64 historical tuples/6 mutants and installation128 + child
environment16 worlds. The previous marginal hosted cap was not
solved by merely scheduling differently; the longest individual
child is now smaller, although its next actual hosted timing remains
unverified and no deterministic performance guarantee is claimed.

Native Windows both exact prior and corrected full runs failed only
the unchanged `staged receipt transport and cryptographic evidence
parser normal/-O` test: the local WindowsApps `python3` alias returns
9009 (not an actual interpreter), whereas the existing real Python
3.12.0 direct `-I -B` / `-I -B -O` checker both passed with one
positive/21 negatives/4 mutants, actual GH NOT RUN. No global alias,
PATH or test was changed to mark these native full suites green.
Exact reporter-registration multiset parity: 359 distinct names,
no missing/extra/duplicate, SHA-256
`269e81580114c0d649172d135912062fb66504c86ad6782d90747bfea7c20f5f`,
prior log `da2a473c4427c553c800fa79fd0fceafeb3f23423fca4d63aacf9e1a9a7c48a0`,
corrected log `156d84f0ad38b0a0e9112029422d116ee3edb5fa76bcce366a3f529a5d953e7f`.
The names were decoded from the actual native reporter up to its
total summary (PowerShell UTF-8 file containing OEM CP437
mojibake, converted back per line); the first diagnostic print
hit console Unicode encoding after confirming equality; corrected
ASCII-only projection completed. WSL full log SHA-256
`3c40db09883ae2a2dc8d74568cd8f4e65ef6331baF5865b5b8677061e0f40438`
(case-insensitive hex).

Native Node26.13.0 and existing WSL Node22.24.0 are **both outside**
the committed Node24.22.3 hosted pin; exact pinned native runtime not
available, no downloads, no claims of exact hosted acceptance.
Only identical locked dependencies from the previously owned .118
checkout (exact lock and equality of dependency/dev/optional,
engines and version fields) were copied to new isolated clones.
No real OCR/image/provider, user repository data, production,
push, CI dispatch, merge or deployment; next exact independent
review and owner-approved ordinary CI remain required.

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
