# Autosave receipt and snapshot verification (L4)

**Risk:** an asynchronous IndexedDB failure may leave the editor displaying
unsaved translations without a durable warning; an older commit must never
certify later edits. The protected property concerns local library persistence,
not browser-storage durability or the exported ZIP.

## Specification and implementation binding

A save request records an editor epoch (activation, even the same project ID
or object) and conservative edit generation. Authored edit/debounce scheduling
marks the generation synchronously, before storage awaits. The sole acknowledgment
is a successful persistWorkspaceProject completion (from the actual IDB
transaction's oncomplete); an export, rejection or stale editor callback never
acknowledges changes. An older acknowledgment cannot certify the newer editor
generation. Failure persists until a current-generation commit; retries use
the existing serial writeTail and ordinary cross-tab revision comparison.
Library opening / new-project handoff refuses a newer unacknowledged edit. The
explicitly refused empty startup draft remains a deliberate non-write case.

writeProject previously constructed stored from shallow metadata. An edit
between that construction and the eventual projects.put could leak into an
older snapshot. The candidate freezes metadata with structuredClone at
capture, retaining the existing immutable Blob references and asset signature
comparison. Enqueue order is not a proof of exact captured bytes: the queue
may capture a newer edit than the request's generation, and the receipt
therefore remains conservative.

## Re-run

- Node 24: npm ci --ignore-scripts --no-audit --no-fund, npm test,
  npm run verify:formal, npm run verify:pages, npm run build.
- Targeted: node verification/autosave/check.mjs.
- Native browser: with Playwright installed and an actual Chromium/Chrome
  binary, set CHROMIUM_PATH to that executable and run
  python verification/autosave/browser.py (without Python optimization).
  The test uses ephemeral browser contexts, an allowlisted loopback server,
  two synthetic projects, and generated 120×64 PNGs. It aborts all non-local
  requests and creates no real project or cloud state. Use
  MANGA_AUTOSAVE_TEST_ROOT and MANGA_AUTOSAVE_BASELINE=1 to replay the
  baseline mode against a separate installed checkout of the original commit.

The finite checker independently derives expected state from immutable event
history: the last current-epoch change/request must be acknowledged before a
saved verdict. It exhaustively explores six actions following initialization
(38,977 prefix traces), with FIFO completion (writeTail), including reopen of
the same object, different project, export, multiple requests and failures.
It compares observable state/retry/unsaved flags of the actual JavaScript
controller for every prefix. Longer directed witnesses include the A/B abort,
export, retry and reopen paths; foreign project/no-receipt and malformed
rejection controls supplement the bound. Five semantic source mutations are
required to fail the oracle: over-acknowledgment, reused epoch, retained pending
set, rejection-as-success, and dropped synchronous edit. Known-valid retry
and stale-callback witnesses establish non-vacuity.

The browser witness uses real editor region input, real IDB transactions and
raw independent object-store reads, not the save indicator's own state as the
storage oracle. The original commit (736b81195fdefb3c086ee18d38033eaa5325d327)
reproduced shallow metadata aliasing (A's stored snapshot contained B) and no
persistent indicator following the intentionally refused B write. In the
candidate, A's committed DB bytes contain A, the later B edit remains visible
and unsaved after synthetic quota refusal; exporting B retains the unsaved
indicator and exact earlier DB receipt, then the explicit retry persists B.
The test verifies a library checkpoint refusal on a newer edit, reopen and
60 actual coalesced input events, independent asset SHA-256, genuine
cross-tab revision conflict (including a refused retry), and a visible
retry control on a narrow viewport. Same-object reopen with a late receipt
is also covered by the finite oracle; ordinary native switch waits for its
checkpoint, so the test does not fabricate impossible FIFO completion order.

## Evidence and limits

- Base: 736b81195fdefb3c086ee18d38033eaa5325d327.
- Linux Node 24.24.0 / Python 3.12.16: full unit suite 273/273, full
  formal suite PASS on application tree 13e0b546e4172bdcb899f26468d103859a122511;
  later verification-only refinements passed targeted checks. Static Pages
  verifier/build passed on first candidate 89b36affec8ca08de835a7ec80d4cca863c42a9e.
- Native Windows Node 24.22.1 / Python 3.12.0 / Chrome 159.0.8154.110:
  baseline and first candidate browser PASS; final application tree
  de9b25892b549177c48a13e257ce02690ff4bffd browser PASS including library
  handoff and stress. The first extended fixture run failed due to omitted
  Playwright argument, corrected; the final native targeted verifier then
  surfaced CRLF anchor mismatch, corrected by source normalization.
- The Linux Chromium launcher has no actual browser binary, so native
  browser acceptance used Windows, not an emulated result.

These are bounded, synthetic data and event-order checks, not proof of the
browser engine, arbitrary application event paths, sudden device loss or
physical disk durability; no real quota exhaustion, private manga, paid API,
rollback deployment or production site was used. Do not bypass a genuine
cross-tab conflict. Use a separately saved export before reload if needed.
