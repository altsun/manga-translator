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
