# Offline OCR cache isolation in formal CI

## Scope and properties

This L3 check protects the fixture's caller-owned cache bytes and the lifetime
of per-run scratch directories. It starts the real benchmark entry points in
fresh directories with synthetic `HOME`, `USERPROFILE`, and temp paths and
local OCR/Python dependency stubs. It never runs the real OCR engines, downloads
models, reads real OCR caches, or refreshes benchmark measurements.

The independent filesystem oracle compares known sentinel bytes from setup,
records the cache path received by the stub, and checks path placement and
cleanup against the following table. It does not call runner cache helpers or
take its expectations from the benchmark's reported cache size.

| Entry point and mode | Default | Caller-configured |
| --- | --- | --- |
| Paddle warm | Synthetic home cache | Synthetic caller cache |
| Paddle cold | Fresh child under synthetic temp | Fresh child under synthetic temp |
| Tesseract | Fresh child under synthetic temp | Fresh child under synthetic caller cache |

Each of the six configurations is exercised on success and injected worker
failure (12 cases, eight observed route/outcome combinations). Success must
complete all three stub fixture languages, failure must exit with the injected
error, all four pre-existing markers must retain their exact bytes, and each
ephemeral cache must be gone after the child exits. Warm routes are witnesses
that the harness need not always route to a scratch directory.

The pre-fix Paddle and Tesseract runners are the two original historical
negative controls from [PR #47](https://github.com/altsun/manga-translator/pull/47).
The immutable [pre-fix tree](https://github.com/altsun/manga-translator/tree/86cf4e403754ba08d5c1d250b00abec23a557849/verification/ocr-benchmark)
has Git blobs `c7ca424b6c5860997c7bb926747d847417d59312` (Paddle)
and `9a53fffff98992a82170249d1d6a833f348709dd` (Tesseract). The
`.txt` copies are not runnable entry points. The harness checks their
canonical-LF SHA-256 digests before copying their bytes into the disposable
fixture, then requires both runners to fail on the **specific** overwritten or
missing sentinel in both default and configured routes (4 trials). A crash,
missing module, timeout, corrupt mutant source, or wrong sentinel is not a
successful negative control.

## Reproduce

Use the repository's Node 24 toolchain and an **already installed** Python 3
(`python3` on Linux, `py -3` on Windows). No project package installation is
required for the standalone gate. The full repository suite uses the lockfile's
usual installed dependencies.

```sh
npm run verify:ocr-cache-isolation
npm run verify:formal
npm test
# Optional independent interpreter invocation on Linux:
python3 -I -S -B -OO verification/ocr-benchmark/check-cache-isolation.py
```

CI invokes Python with `-I -S -B -O`; predicates raise explicit exceptions,
not bare assertions. The command returns nonzero on missing tools, assertion
violations, timeouts, abnormal exits and missing completion receipts, including
a launcher that exits zero without executing the checker. The test subprocess
environment does not inherit OCR cache settings, Python startup settings, or
Node preloads. On Windows the wrapper disables opt-in Python auto-install and
launcher dry runs ([Python Windows launcher documentation](https://docs.python.org/3/using/windows.html)).
The parent has a 45-second deadline and each test child has a separate
15-second deadline. No job timeout or application files are changed.

## Evidence and limitations

Base: `fork-main` `d86dc1d774f100fb1e88b1378051e120bdfefe95`, Git tree
`cae4e9ad77bc04802c9b51f39e43a74567159760`. Applied the repository AGENTS
and [Agent Ops verification rules at the observed upstream revision](https://github.com/altsun/agent-ops/blob/db1bcba1cf0794a03d5490b7b473c0b172ee2550/catalog/rules/core/verification.md).
Change is verification-only under release policy #43; application version
and historical benchmark result files are unchanged.

Local offline environment: Debian 13.7 x86-64, Node v24.24.0,
npm 11.21.3, CPython 3.12.16. A direct optimized smoke check also
passed with CPython 3.13.5. Baseline and patched `npm run verify:formal`
passed using the same staged dependency tree, with no network, installs or
hosted job dispatch. `npm test`: 272 passed, none failed/skipped.
On Linux, missing Python, missing Node, and a locally corrupted
historical fixture each gave exit 1, with their respective diagnostics. A
zero-exit launcher stub that emitted no receipt was also rejected (exit 1).
Optimized checks exercised the positive and negative controls at both
`-O` and `-OO`.

The consecutive patched/baseline runs of `npm run verify:formal` took
42.498s and 38.512s, a **+3.986s** wall-clock difference (1.33% of the
300s job budget). Standalone optimized gate observations were 1.388s,
1.426s, and 2.024s. These local wall-clock times include npm and process
startup and vary with machine load; they are not a runner SLA. Reproduce
the comparison by timing the same command in separate baseline and patched
checkouts with the same installed dependencies and no concurrent workload.

The historical [GitHub CI receipt for the exact base](https://github.com/altsun/manga-translator/actions/runs/51122342329/job/157870989609)
ran on Ubuntu 24.04.5 and the repository's Node 24.22.3. In that push run,
first-to-last job log time was 55.784s; the formal step was approximately
17.658s (start lines for the formal and following steps). That gives
historical context for the 300-second job cap, **not** an exact-head hosted
timing of the patch. The push run omitted the PR-only diagnostic; changing
`package.json` means that diagnostic is applicable in a future PR run.
No new GitHub CI or hosted browser jobs have been dispatched.

Native Windows: **not run**; the native tool probe failed before an interpreter
could launch (`CreateProcessWithLogonW failed: 3`). No Windows pass or
runtime version is claimed. The isolated matrix covers normal completion
and handled worker errors; it does not prove cleanup after abrupt OS
termination, Windows sharing/ACL behavior, malicious replacement interpreters,
engine-specific access beyond the traced cache, or OCR accuracy/performance.
