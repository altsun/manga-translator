# Cleanup review: outcomes, review modal and safe merge

This implements P0 review routing for uncertain cleanup. It keeps the existing
cleanup algorithms and adds a review boundary around their results; it does not
claim that the synthetic fixtures prove real-page quality.

## Outcome contract

`inpaintImage` returns an `outcomes` array aligned with its input regions. Each
entry is a new plain record:

- `status`: `ignored`, `flat`, `texture`, `model`, `fallback`, or `skipped`.
- `review`: true when sparse mask analysis fell back to a geometric cleanup or
  skipped an eligible detected-text region.
- `reason`: `fallback-mask`, `legacy-conflict`, `no-supported-mask`,
  `invalid-window`, `empty-model-mask`, or `composite-failed` when applicable.
- `shape`: the applied or proposed mask in page coordinates for non-texture
  outcomes.

`recordCleanupReviewOutcomes(page, outcomes, { applied })` writes a
transient-free `cleanupReview` record on each affected region: `pending` with
its reason, fallback shape and whether its candidate actually reached the
saved `cleanBlob` (`applied`), or removes stale markers after a confident pass.
An outcome whose fallback footprint has no visible pixel difference from the
original after kept-mask restoration (`outcome.applied === false`) stays
unapplied and cannot be accepted.
Retry derives `applied` from the merged raster as well as `outcome.applied !==
false`: the merge must change pixels or already contain the candidate in the
unprotected mask area. A fully protected mask stays unapplied even when
`outcome.applied` is true; `applied: true` is never forced.
An explicit `kept` decision survives later passes; `inpaintImage` skips kept
regions without marking them as failed. The marker lives on the region, so
workspace storage, undo snapshots and local restoration keep the same state.
Archive import is deliberately stricter: it converts accepted and kept
decisions to untrusted pending markers and clears their trusted shapes/geometry
(see the import section below).

Automatic cleanup leaves the saved raster untouched when any region needs
review, so those pending proposals have `applied: false`; manual cleanup saves
processed regions and opens the review modal. A partial automatic raster still
cannot suppress future retries. Without an applied candidate, **Dùng kết quả**
is disabled and **Thử lại trên bản sao** requires an existing clean-raster
baseline; running **Xoá chữ AI** manually supplies that baseline. Pending
proposals whose candidate was withheld, and explicit `kept` decisions, do not
fall back to render-time erasure in `render.js`. The modal restores focus to
its trigger and prevents document page-edit shortcuts while open. An early
return that changes markers refreshes the overlay and comparison preview (the
background queue refreshes once when it finishes).

Running **Xoá chữ AI** manually creates that baseline only when at least one
region is processed. If every region is skipped, no `cleanBlob` is created and
retry stays disabled until a baseline exists. For skipped outcomes the stored
`shape` is `null`; with a clean raster, **Giữ bản gốc** restores pixels using
the region's own admitted geometry (`shapeFor(region)`) and stores that locally
computed footprint on the kept marker, so the protection follows the same
pixels even if the region is dragged later.

During a manual rebuild, replacement markers are staged and not written to the
live page until PNG encoding succeeds, the final publication guard passes and
the new PNG is assigned to `page.cleanBlob`. Encoding or guard failure
therefore leaves the old raster and its review markers untouched. Early
withheld-proposal returns snapshot prior markers and restore them if their
synchronous follow-up throws. The automatic coordinator now returns `status: "review"`
instead of `failed` for pending review work, its message points to **Duyệt
nền**, and it does not keep the page queued for a repeat automatic pass.
When automatic cleanup hands off a pending review, it clears
`cleanupRetryPending` before scheduling the save of the pending markers, so a
reload cannot keep both a pending review and an automatic retry obligation.
Automatic page runs (single and queue) recheck pending reviews when they reach
the cleanup stage: unfinished pages can still run detection, OCR and
translation, but cleanup returns `review` without invoking the raster cleanup
when any pending review exists, so its markers cannot be discarded.
When a manual rerun processes nothing and therefore retains an existing
`cleanBlob`, the markers that describe that retained raster are left untouched
instead of being cleared by ignored outcomes. A successful new raster also
refreshes the overlay so a previously withheld proposal shows as applied in
single-pane mode.
When a retained clean raster is combined with a new attempt that processed
nothing, the editor reports that failed attempt separately and points to brush
or retry recovery instead of opening an empty review dialog; existing markers
for the retained raster remain available.

Archive metadata is untrusted: importing a project downgrades every pending
marker's `applied` claim to false and clears archive-supplied pending/kept
shapes and active geometry, because a serialized flag or polygon alone cannot
prove the candidate or mask belongs to the admitted raster/region. The
archive's old `geometry` and `shape` are retained only as `archivedGeometry`
and `archivedShape` for provenance/coverage checks. Imported kept and accepted
decisions are converted to pending
with `applied: false` and no trusted shape, so the receiving editor must make a
new decision rather than inheriting archive authority. For a pending imported
proposal, Retry is refused because its trusted footprint is missing; run
**Xoá chữ AI** to create a new trusted proposal (if the region is eligible).
When the page has a saved clean raster or brush strokes and whole-page
**Giữ nguyên trang** is off, its restore-original action is also available and
removes the saved cleanup and brush edits. If there is no clean raster or
brush stroke (for example a withheld automatic proposal), restore is
unavailable; rebuild cleanup instead. **Giữ bản gốc**
restores from region geometry only when `archivedGeometry` matches the current
region geometry and the proposed shape covers `archivedShape`; a moved region,
missing geometry or insufficient coverage is refused and directed to rebuild
cleanup. A geometry mismatch still blocks **Giữ bản gốc**, but page restore
remains available when the page has a saved clean raster or brush strokes
(turn whole-page Giữ nguyên trang off first). Imported markers therefore
re-open as unapplied and require a fresh decision; repeating a backup import
preserves the original `archivedGeometry` and `archivedShape` for the Keep
comparison. A shape-less skipped review (no `archivedShape`) still allows
Keep to restore from admitted region geometry; coverage checks apply only to
an actual archived proposal shape, and malformed archived shapes are rejected
inside the controlled error path. Import also discards
`cleanManualStrokes` and the archive-supplied `cleanupRetryPending` flag, since
outer-archive brush history is not validated or bound to the admitted raster
and could otherwise veto Keep/Retry. When history was discarded the page is
marked `cleanupReviewHistoryLost`; Keep and Retry require an explicit
confirmation that unverified brush protection is gone and the operation may
overwrite hand edits in overlapping areas. The flag is cleared after a
successful full-raster rebuild, undo-baseline, restore-page, or reset-page
operation replaces the imported raster.

## Review modal actions

The inspector shows a `Duyệt nền (n)` entry whenever the active page has pending
regions. The modal shows, for each region, the original crop, the proposed mask
over the original, and the current cleaned result. Reasons such as a fallback
mask or a protected-art conflict are shown next to the card.

- **Dùng kết quả** accepts the currently applied result for that region; it is
  disabled unless `cleanupReview.applied` is true and all three preview
  canvases for the current card have painted successfully. The click handler
  rechecks that readiness so an unpainted or failed preview cannot approve.
  It also requires an admitted `cleanBlob` and a proposal shape.
- **Giữ bản gốc** creates a copy of the current clean PNG, restores original
  pixels only inside the stored mask (or the admitted region geometry when a
  cleared imported mask has matching `archivedGeometry`) and marks the region
  `kept`. The footprint it used is stored on the kept decision, so later
  dragging the region cannot move that protection. Without a clean raster it
  records the decision only, which is enough to suppress render-time erasure.
  Unrelated regions stay unchanged.
- **Thử lại trên bản sao** reruns `inpaintImage` for that one region from the
  original page, composites only the new mask over a copy of the current clean
  raster, and leaves the region pending for a new accept/keep decision. It
    requires an existing `cleanBlob`, and refuses if no safe proposal was created
  or the page changed while waiting. Its applied flag comes from the merged
  raster: a retry is applied when the merge changes pixels or the current base
  already contains the candidate in the unprotected mask area; a fully
  protected or invisible result stays unapplied. Retry is refused when the
  region geometry is missing or no longer matches the geometry captured with
  its pending marker, so moving a region cannot orphan its earlier erasure.
  Retry leaves the proposal pending; accept the retried result or keep the
  original before deleting the region. Only when Keep resolves the last pending
  review on a page with no clean raster does `markCleanupRetry` make it eligible for the
  next chapter run so the remaining cleanup targets are not lost. It does not
  add the page to an in-progress queue; start another chapter run. This retry
  reason is stored as snapshot-compatible `cleanupRetryPending`, so Undo/Redo
  does not lose eligibility. An already admitted page can still run earlier
  workflow stages, but processAutomaticPage returns `review` at the cleanup
  stage when Undo restores a pending review, before cleanup can replace its
  raster. A
  successful full-raster rebuild, undo-baseline or
  restore-page calls `clearCleanupRetry`, clearing both the durable field and
  the in-memory WeakSet membership. Retry refuses a replacement mask that does
  not cover the previously stored proposal shape, so a narrower run mask
  cannot orphan pixels erased by an earlier fallback. Keep and Retry refuse a
  legacy clean layer whose decoded dimensions differ from the page instead of
  resampling unrelated pixels; the user is directed to **Xoá chữ AI** or to
  import a page-sized layer.

Recording a kept decision or clearing review markers on undo/restore also
refreshes the overlay, not only the comparison result, so the visible preview
matches export even when comparison is off.

At drawer widths, opening review closes the inspector/pages drawer (and its
backdrop) before showing the modal and returns focus to the visible drawer
toggle if the trigger was inside that drawer. The focus trap also handles
Shift+Tab from the dialog container. Retry snapshots the region fields that
shape its proposal and refuses to commit if geometry/erase-mode/keep/fill
changed during its awaits. Composing a retry protects not only manual strokes
but also the masks of every already-kept review region, so overlapping kept
artwork cannot be overwritten.

When keep-original (with a restore) or retry changes the raster, any other
pending applied proposal whose mask overlaps the changed shape is downgraded to
`applied: false`; its card is re-rendered and requires a fresh retry before it
can be accepted. Retry invalidates when its merged pixels changed even if the
retried proposal itself is unapplied. AI-brush and flat-brush publication also
invalidate overlapping pending applied proposals using the changed brush
window or flat-brush bounds. A brush commit whose footprint intersects an
effective `kept` review shape is refused before publication with a message to
undo that Keep decision or brush elsewhere, so a brush cannot silently
supersede kept original pixels. The overlap is rechecked after the async model
work immediately before publication, so rotating a kept region while the brush
is processing cannot bypass the guard.

Composition crops follow the stored proposal's shape bounds rather than the
region's current position, so moving a region before reopening review cannot
turn keep-original into a no-op. Crops clamp to page bounds.

Manual edits are recorded in `page.cleanManualStrokes` when a brush commit or
the flat-brush repair replaces the clean raster. `mergeCleanupReviewPixels`
never overwrites pixels protected by those strokes, while pending strokes in
`page.brushMask` remain untouched. An AI-brush commit records its actual
blurred-mask context window (`protectWindow`, expanded by 48px) so protected
pixels cover the whole rasterized window the model pass can change; older
AI-brush records without a window fall back to the same `blur(4px)` fringe via
`protectBlur: true`. This deliberately means review restore/retry does not
change pixels inside an applied AI-brush window. Flat-brush repairs record
`protectBlur: false` and use the unblurred mask because they only change the
selected pixels; untagged legacy strokes use that sharp form.
The recorded window comes from the same `inpaintRasterWindow` helper the
compositor uses, including its edge clamp that preserves expanded width/height
when the expanded origin crosses the page edge. `applyBrush` normalizes its
base raster to page dimensions before `inpaintRaster`, so legacy clean images
with different dimensions cannot shift the recorded window outside the actual
brush output.
Replacing the whole clean raster from the
original, undoing cleanup, restoring the original page and Reset Page clear the
manual-stroke history alongside the raster it described. The history is stored
without adding a null field to legacy page metadata.

Whole-page cleanup also restores original pixels inside every existing
`kept` review shape after all targets are painted, so a later fallback for an
overlapping region cannot erase a kept original even though the full raster is
being replaced. That clipped restoration uses `copy` compositing so original
alpha, including fully transparent pixels, replaces cleanup content exactly.
After that restoration, a fallback whose footprint no longer differs from the
original is recorded with `outcome.applied = false`; a manual rebuild cannot
present a fully kept-restored footprint as an applied proposal.
For a kept skipped region whose `shape` is `null`, restoration uses the
region's own bounds (`shapeFor(r)`) and Keep stores that footprint on the kept
marker so protection follows the same pixels if the region is dragged later.
PNG/ZIP rendering excludes the union of effective kept shapes from every other
region's erasure fill: the canvas renderer paints each fill on a scratch
canvas and erases all kept shapes with `destination-out` (so overlapping kept
shapes stay excluded), while the single-pane SVG overlay uses a luminance
mask. The paper-number ghost repair also restores the pre-repair pixels inside
the union of kept shapes and unapplied pending shapes, including where numeric
regions overlap them; it
fills each kept shape separately so opposite quad winding cannot cancel an
overlap. The separate translation policy is unchanged.
For an imported pending decision, renderer protection uses the admitted region
geometry (`shapeFor(region)`) rather than the archive-provided `archivedShape`;
that archived shape is consulted only for the Keep coverage check and cannot
suppress unrelated fills or page-number repair.

Archive export snapshots each page's mutable `regions`, `brushMask` and
`cleanManualStrokes` at preflight before awaiting JSZip. Workspace export also
deep-clones its metadata manifest at the same preflight instant, so a backup
started while a rebuild is encoding pairs one raster generation with matching
review markers instead of mixing old blobs with later marker writes. Because
manual rebuild markers are staged until commit, export sees either the old
committed pair or the new committed pair.

PNG and ZIP export call `confirmCleanupReviewForExport` before encoding. If any
page still has a pending cleanup review, the dialog requires an explicit
exception; OK proceeds without marking the regions accepted, and Cancel stops
the export without navigating. Select the page with the pending review and
open its Duyệt nền control (for ZIP the prompt may concern another page).
Editable project backup remains available without
that gate. Invalidation of an overlapping applied or accepted proposal marks
`unverifiedRaster` because some of its pixels may remain in the saved raster;
the dialog separately reports these and imported pending regions as unverified
raster contents, rather than treating them as zero applied cleanup.
PNG export refuses while a cleanup operation is busy and holds `busy` through
encoding, so it cannot combine the old raster with new review markers. ZIP
snapshots each page's image/clean blob and review markers at start and cancels
if any later page's membership, raster or review state changes; the project
backup handler respects `busy` and cannot clear an in-flight ZIP's busy state.
Deleting a region whose cleanup review is still pending is refused
until that review is accepted or kept-original; Retry leaves it pending, so
accept the retried result or keep original before deleting. **Nhận diện** is
also refused while pending cleanup reviews exist, so bulk detection cannot
replace regions and drop their review obligations. If only resolved `kept`
decisions exist, redetection requires an explicit confirmation that it will
drop their protection. Detection claims `busy` before awaiting the image and
rechecks the raster/review state at commit, so cleanup started during a slow
image load cannot race it. Run **Xoá chữ AI** when a trusted rebuild is needed.
Deleting a kept region asks for explicit confirmation that its kept protection
will be revoked.

This build is a rollout gate for older editors: the workspace IndexedDB schema
version is 2 and exported workspace manifests are format version 3 (current
import still accepts version-2 backups). Older builds cannot open the newer
workspace format for image export; users must update before exporting a
workspace that may contain pending cleanup candidates. The v3 manifest carries
an intentionally non-array top-level `pages` sentinel: a previous workspace
reader takes its legacy fallback and rejects the archive instead of reporting a
successful open with zero pages. If an older tab holds a
version-1 database connection and blocks the upgrade, boot shows a distinct
message asking the user to close all older editor tabs; the blocked request is
kept pending, so the new tab continues automatically once those tabs close.
Newly opened connections close on `versionchange` and clear the cached promise
so a later open can proceed. The opt-in historical-reader check verifies old readers
reject v3 workspace pages, while their v2 ID repair and legacy chapter
import still pass on explicitly down-versioned fixtures.
Nested chapter payloads that contain a pending cleanup review omit their
`cleanBlob` when packaged, because older editors can open an individual
`.mtproj` chapter standalone; they see the original raster rather than an
unreviewed cleaned candidate. Pages with pending or kept review decisions use
`eraseMode: "none"` for all packaged regions, so an older renderer cannot
compute fresh erasure (including overlapping fills over kept original pixels)
without the review marker. The version-3 outer workspace stores a separate
`review-clean/...png` recovery file and sets `reviewCleanFile` on that page in
the manifest; the current importer restores that full raster into `cleanBlob`
and, for protected outer pages, starts from the nested importer's validated
regions while restoring only an allow-listed original `eraseMode` by matched
region ID (the legacy payload's suppressed regions do not leak into the
current editor and unvalidated outer geometry/style is not substituted).
Recovery decoding
shares a single bounded allowance with the same chapter's legacy image
decoding, so a multi-chapter backup cannot exceed the former per-chapter
budget. Thus a modern backup round trip preserves
ordinary cleanup and committed brush edits, while old standalone chapter
readers cannot see those withheld pixels.
Legacy clean layers are packaged without re-decoding them, as in earlier
releases, so an export timeout cannot block an ordinary backup. They may still
differ in dimensions from their original: format-2 backups with such layers
remain importable, and the layer is carried forward unchanged. Only a
pending-review page needs the new recovery-raster path; for that page the
browser writer validates its clean layer by bounded decode, requires it to be
page-sized (decoding the original when metadata is missing), and refuses an
unreadable or misaligned layer. A decode timeout does not establish either
condition, so it does not block packaging: the recovery raster is carried into
the archive and the receiving device validates it on import. Recovery rasters
not attempted because the chapter budget was already spent, or attempted only
with a shortened allowance below the 20-second per-image bound, are deferred
rather than reported as failed. After all chapters, one project-wide 20-second
aggregate retry budget gives deferred rasters a later bounded attempt. If a
raster is still skipped (a full attempt timed out or that retry budget is
spent), its page gets a durable `cleanupReviewRecoveryMissing` or
`cleanupReviewRecoveryDeferred` flag plus `cleanupReviewRecoveryOmitted`; the
pending marker remains without a candidate, the whole project still opens,
and both the import status and later restore/library open name the affected
chapter/page and tell the user to keep the original backup for a faster-device
retry. Recovery entries are not decompressed until an allowance is available
for them, so a large archive cannot accumulate unvalidated recovery blobs in
memory while the editor is disabled. Deferred entry references stay on the
imported candidate; after the open finishes and the editor is enabled, a
cancellable confirmation offers a retry whose decode budget is 20 seconds (ZIP
extraction time is not covered by that promise). After extraction/decode it
rechecks the current project, page ID, empty starting cleanBlob, deferred flag
and review state, so a Keep/rebuild/project switch during the await cannot be
overwritten; stale results are skipped. Restored pages commit one undo history
state before saving, completed entries are finalized before reporting another
entry's error, and a failed save reports that recovery is only in memory rather
than claiming success. Direct and in-import deferred admission clear the
current-raster Missing/Deferred flags. Editor retry also clears Omitted only
when it is known to have been set by the current import's deferral. If earlier
brush pixels were omitted, or provenance is unknown, a newly admitted raster
does not prove that those pixels were recovered. Brush/rebuild likewise clear
only the current-raster flags. Explicit original restore or page reset is a
separate deliberate discard, not restoration of previously omitted pixels. PNG and ZIP export check omitted/deferred pages separately from
region approval, so resolving the last pending region with Keep still requires
an explicit export exception. Failed decode attempts count toward the per-chapter allowance so
repeated timeouts stay bounded, and any page dimension already known is still
compared before packaging. That
matches the recovery reader's stricter alignment check
without discarding or rejecting legacy clean layers during schema-2 recovery.
Each chapter gets its own writer decode allowance, matching the reader's
per-chapter recovery budget.
For protected pages the captured outer manifest normalizes a missing or
unsupported `eraseMode` to `text` (the legacy renderer's fallback behavior)
before serialization, so the writer never certifies an archive that its own
erase-mode allow-list would reject; the live project is not mutated.
When a save loses a cross-tab revision conflict, the status message warns the
user not to reload while edits are unsaved and states that exporting preserves
current changes but cannot restore manual-stroke protection history; imported
Keep/Retry may therefore require fresh confirmation before overlapping work.

## Verification

```sh
node --test test/cleanup-review.test.js
npm run verify:cleanup-review
node verification/cleanup-baseline/chromedriver.mjs --split dev
```

- `test/cleanup-review.test.js` checks all 256 mask x protect states on four
  pixels, RGBA completeness, input immutability, closed failures for partial
  pixels/mismatched dimensions, outcome marker replacement, sticky keep
  decisions, applied/withheld candidates, applied invisibility, shape-bound
  crops after a region moves, archive preflight snapshots, and clamped crops
  (258 unit tests total in the suite).
- `verification/cleanup-review/browser.mjs` launches installed headless
  Chrome/ChromeDriver against a loopback-only server with external DNS blocked.
  It seeds three synthetic regions whose wide cross artwork defeats sparse mask
  analysis, then uses the real editor buttons. It waits for painted
  original/mask/result canvases, asserts their exact shape-based crop sizes and
  checks real fixture pixels (mask differs, result is cleaned). It also verifies
  kept and unapplied pending decisions disable render-time erasure, focus moves
  into the dialog and returns to its trigger, keep-original restores original
  dark pixels only in its mask while a pending region stays cleaned, and accept
  plus retry-on-copy persist `kept`, `accepted`, and `pending` states on the
  real workspace store. A second seeded page carries a recorded manual stroke;
  keep leaves the stroke-protected pixel cleaned while restoring another
  original pixel inside the same mask.
- `browser-probe.mjs` checks every baseline run's outcomes resolve, agree with
  aggregate counters, mark a real synthetic `fallback-mask` outcome for review
  with a shape, and skip a kept region on reprocessing.
- The existing baseline, line-mask and three-mask browser comparisons still run
  unchanged with the extra outcome field.
- `verification/automation/check.mjs` covers the new review coordinator status,
  message and the fact that a pending review is not auto-requeued.

These controls use synthetic flat-paper fallback cases only. The browser smoke
does not load LaMa, live Gemini, real projects or real manga; it covers the
fallback-mask UI path and storage decisions, not full model quality, all
possible failure reasons, or real-page acceptance.

### Undo/Redo Keep transaction check

Run `node verification/cleanup-review/check-keep-retry-history.mjs`. The
independent oracle checks 80 finite states over page eligibility, translation,
raster and marker values. Actual automation on isolated fixture pages exercises
a restored retry, failure, successful cleanup and reset. Proof of the Keep
wiring: the history helper snapshots before and after the callback, so setting
the marker inside the callback makes it part of the post-Keep snapshot. The
verifier checks the committed wiring and rejects the old ordering. This covers
same-session history; it does not promise persisted retries after reopening, or
replace synthetic browser acceptance.

## Deferred recovery provenance regression (L4)

Historical baseline/rollback: `e3d77bf900b1f1e69b7ada7afd78bd1dc1845b8f` (.83). Synchronization base: `3c2244411011bfcb69e3478fcaa5564770d34343` (.109), also affected. A normal PR keeps the existing release version.

Run from the repository root:

    node verification/cleanup-review/check-recovery-provenance.mjs

The standard `npm test` route also executes this verifier via
`test/recovery-provenance.test.js`; no separate hosted workflow is needed.

Property: successful admission of a replacement raster may clear only the omission incurred by this import's deferral. A previously omitted historical raster remains omitted. Cancellation must not read the deferred entry. A rejected save must not announce durable success. Other chapters must not change.

The bounded known-answer oracle takes the historical omission and admission outcome from the fixture, not from the implementation: omission after retry is historical omission OR non-admission. Distinct byte sentinels independently identify the first and sibling rasters. Twenty-two reachable two-chapter cases drive the actual import and retry bodies with synthetic archive entries, deadlines and storage. They witness direct admission, deferred admission in the importer, editor retry after a spent, unattempted or shortened decode budget, cancellation and save rejection. All 22 passed. The original baseline failed on the historical-omission cases, and three targeted mutations (lost provenance, always clear, always preserve) each failed nine assertions for the intended property.

Limits: synthetic bytes stand in for decoded pixels; archive entry reads, decoding and storage are injected. This verifies the bounded provenance/admission property, not real ZIP expansion bounds, renderer pixels, IndexedDB reload, historical browser/profile compatibility, full re-export, performance, or production. Re-run applicable L4 browser, real ZIP/PNG, re-export and rollback checks before merge. No real manga project is needed by this verifier.

### PR 40 — L4 recovery checkpoint evidence

Risk is L4 because a lost warning can hide omitted brush pixels. The test patch
historically targeted 15efdffe70d1f943bbd96de049fd34657a057fff, with rollback to
e3d77bf900b1f1e69b7ada7afd78bd1dc1845b8f. Rules reviewed at agent-ops
db1bcba1cf0794a03d5490b7b473c0b172ee2550. Use a clean detached rollback
worktree at that SHA, local locked JSZip, Python Playwright and an installed
Chromium (set CHROMIUM_PATH if needed). Run from the repository root.

    node --test
    npm run verify:formal
    python verification/cleanup-review/recovery_l4.py ../old

The Python entry point first reruns check-recovery-provenance.mjs and
check-recovery-model.mjs. The browser suite is separate from Node CI because
it requires two source trees and a browser. All routes are fulfilled locally
or denied. Each scenario uses a disposable browser context.

**Model.** For one pending page with immutable historical loss H and an intact
source, let A mean current raster admitted. In RAM and committed storage,
warning = H OR NOT A and deferred = NOT A. An aborted write preserves the
previous checkpoint. Start at a saved deferral for both H values. Exhaust the
reachable graph until no new states remain, including retry success/abort,
cancel, checkpoint, reload, archive round trip and reopen intact source.
The last three discard retry handles. Serialization fidelity and atomicity
are model assumptions tested separately in Chromium. Eight states and seven
event kinds are reachable. Cancel witnesses pending with a handle, abort
witnesses admitted RAM and pending disk, and reload loses the handle.
Always-clear violates H=true, always-keep violates H=false, and writing
through abort violates atomicity. This proves the finite abstraction only.

**Implementation.** Python zipfile and zlib construct nested v3/v1 ZIPs with
distinct 16x16 RGB PNGs. Zero-based even chapters carry history. Every third
chapter is a direct sibling. Known answers derive from chapter indices and
checkpoint phase, independently of JSZip, app metadata generation and decode
decisions. The input and oracle share the PNG generator and format assumptions.
Check original and recovery bytes, IDs/order, pending review, warning flag and
message location, plus absence of recovery pixels in nested legacy files.
Real browser decode precedes injected shortened timeouts. Retry uses the
editor function body with UI/history spies and real workspace persistence.
Abort a real IndexedDB transaction after queuing the project put. Check
failure reporting, RAM, reload, re-export and original-source recovery.
Switch modules at the same origin on reload to test old and new readers
against both IndexedDB and ZIP. A new retry on the base is a required
counterexample, never a supported recovery path. Keep the intact source.
A deferred export cannot recreate absent pixels or session-only entry handles.

**Historical local results (not evidence for the synchronized revision).** Node 24.24.0, Python Playwright 1.62.0, Linux Chromium
158.0.8127.0, local JSZip 3.10.2. Commands above exited 0. Node passed
260/260 with zero skips. Formal suite passed. Existing 22 cases passed,
three source mutants detected (nine mismatches each). Model rejected all
three additional mutants. Browser passed six scenarios including the expected
base fault, save, cancel then retry, transaction abort, interruption and a
60-chapter run (40 deferred). Repeated invocations are the same evidence.
The historical verification-only commit did not change shell behavior; the synchronized fix keeps the current version.

**Open gates.** The 60 small rasters test fan-out only. Byte ceilings,
real quota exhaustion, mid-decode cancellation, full UI/undo, Windows,
independent review and final remote CI remain unverified here. No production,
private projects or remote assets. Repeat on final HEAD before merge.


**Synchronization acceptance.** The production scope is only distinguishing the
archive's prior omission from the current retry. The browser harness also
executes the real reset callback with UI adapter spies: cancel retains the
checkpoint, confirmation removes only the selected page's derived pixels and
warning, retry does not restore that page, and neighboring pages plus original
PNG bytes survive IndexedDB reload and re-export/import. Python independently
inspects the ZIP. Provide a clean rollback checkout at the exact SHA above,
installed Chromium, Python Playwright and locked JSZip. This is not a full DOM
workflow or a proof about arbitrary scheduling, bytes or browser quota; the
bounded graph and native storage/ZIP acceptance are complementary evidence.
Re-run commands above and attach the exact checked revision and receipts.


**Native acceptance receipt (Windows MSI, synchronized executable sources).**
The tested staging tree was `6e8be02cb37f6e6a39d1a8783f69ef9a7ec19f7e`
over `3c2244411011bfcb69e3478fcaa5564770d34343`. This evidence-only
follow-up versions the exact separately executed DOM probe and records its
receipt. No app source, previous verifier, release version, or CI script
changed in the evidence follow-up. Node 24.22.1 and Chrome 159.0.8154.110
were used on native Windows. Install the lockfile's existing dependencies and
use a clean detached rollback worktree at
`e3d77bf900b1f1e69b7ada7afd78bd1dc1845b8f`. Set `CHROMIUM_PATH` to
the installed Chrome executable. From the candidate repository root:

    node --test test/recovery-provenance.test.js
    python verification/cleanup-review/recovery_l4.py <rollback-worktree>
    python verification/cleanup-review/recovery-ui-native.py <rollback-worktree>

- Targeted acceptance: 22 concrete provenance cases passed, with three
  source mutants and three finite-model mutants rejected. Exact
  `3c22444` baseline failed nine intended assertions (six warning and
  three durable persistence mismatches).
- Native ZIP/PNG suite: exit 0, 9.31 s, seven scenarios: old-reader fault
  (3 chapters), retry/save (3), cancel then retry (3), transaction abort
  (3), interruption (3), stress (60), and reset (3). It checks actual
  IndexedDB, original and replacement PNGs, archive round trips, rollback,
  and the real reset/retry functions with UI adapter spies.
- Full DOM acceptance: exit 0, 3.83 s, candidate and expected old baseline.
  This route exercises the real `#projectInput` callback, the retry
  confirmation dialog, persisted project/PNG state, page reload, and
  UI .mtproj export/import. The probe injects two late failures into each
  of two exact synthetic PNG byte strings after normal browser decoding.
  The independent Python known-answer fixture compares the warning and
  original/replacement bytes against the persisted state and ZIP; it
  recognizes the baseline's loss of one historical warning as a required
  counterexample, not a supported result. It does not make real OCR/model
  requests or import private projects.
- Full `npm test` on the native test tree: 275/275 passed, zero skipped,
  exit 0 in 41.124 s. `npm run verify:formal` was still in progress when
  this receipt was recorded. Repeat gates on the final revision. Neither native scenario
  proves memory or expanded-byte ceilings, physical storage quota,
  mid-decode cancellation, full undo UI, all interleavings, or production
  behavior. The 60-chapter stress fixture is an ordinary small fan-out case,
  not a memory ceiling test.
