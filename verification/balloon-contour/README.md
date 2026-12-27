# Balloon-contour text fitting and adaptive expansion

Automatic lettering for a detected speech balloon first uses the existing
region rectangle. It narrows **each wrapped line** when the region is eligible
for the balloon contour: the horizontal chord of an ellipse fitted to the
detected balloon box. If that fit is already readable it is returned unchanged.

## Base contour

The contour is an ellipse inset by 8% of the detected bubble box on each side
(at least 4 px). The text frame stays the existing region rectangle, and the
radius is based on the same bubble width used by `balloonLayoutBox`. For each
candidate font size, line count and vertical alignment, the layout computes
the chord at the line's upper and lower extents, takes the narrower chord, and
wraps using those per-line widths. It tries font sizes from the existing cap
down and keeps the existing hyphenation/readability rule. The returned layout
includes `lineWidths` for contour layouts; draw code reads the same wrapped
lines and font size.
Band vertical positions use the actual render-frame height (`region.h`), while
the inset box height remains the fit limit. This keeps top/bottom alignment
consistent with `drawRegionText`. Candidate line counts are capped at 64,
contour fitting is skipped for text longer than 4096 characters, and the
contour candidate budget is capped at 512 wrap attempts; non-positive/non-finite
`lineHeight` also bypasses contour fitting, so malformed or oversized imported
content falls back to the finite boxed search without rerunning it. Bounded
contour wrapping aborts a candidate as soon as a line exceeds its band or the
candidate needs more than its allowed lines, and `fitText` returns `null`
immediately for inadmissible contour input so `computeLayout` reuses its
already-computed boxed result. Hyphenation candidate work shares one
2048-grapheme budget across the contour search, so a long unbroken word cannot
bypass the text-length limit through repeated split measurements. Wrapping
checks the destination band before skipping splitting, and auto-hyphenation
checks the left half against the current line width and the right half against
the following line's width.

Eligibility for the base contour is deliberately conservative: `text_bubble`,
rectangular axis-aligned region, detected bubble box, auto-fit, centered
alignment, no outline, no manual size lock, no translation placement override,
and finite in-bounds geometry whose bubble center lies inside the inset
ellipse. Fixed size, left/right aligned, rotated, outlined, quad, and manual
typography keep the exact previous behavior.
If no font/line-count candidate fits all contour chords (for example extreme
vertical alignment near the ellipse tip), `computeLayout` falls back to the
existing rectangular `balloonLayoutBox` layout rather than adding overflow.

## Adaptive expansion

A short source phrase can occupy a small text box at the edge of a much larger
balloon. Its translation may wrap into tiny type even though the balloon has
unused room. When the base fit's font size falls below the existing readable
ratio (`ceil(0.8 * min(preferred, 160))`, at least 7 px) or it overflows,
`computeLayout` tries the inner area of the same bubble as a display-only text
frame:

- The frame is the detected bubble box inset by 8% on every side (at least
  4 px), and must have area greater than the original region rectangle.
- The original region must be at least 90% contained by the bubble. This
  avoids moving unrelated text into a nearby balloon.
- The shared style and geometry gates apply, so fixed-size, manual size,
  outline, non-centered, rotated, quad, manual-placement and non-bubble text
  are never expanded. The base contour's 85%-of-bubble-width, 28 px width and
  24 px height floors are deliberately not required for expansion: small or
  narrow source boxes are exactly the cases this fallback targets.
- The candidate reuses the detected bubble's full ellipse, centered on the
  complete frame. Each line still has the contour's 4 px horizontal glyph
  clearance and is capped by the inset frame width. This keeps the curved
  safety envelope while reclaiming the unused vertical chord space that the
  old region-height-limited layout could not use.
- A candidate replaces the baseline only when it fits and improves the font
  size, or keeps the size with fewer lines, or fixes an overflow. The chosen
  layout carries a `frame: { x, y, w, h }` property; `layoutFrameRegion` uses
  it for page-bounds placement, and both the canvas renderer and the DOM
  preview centre and clip on that frame.

The expansion is a layout/render projection only. It never rewrites the stored
region's `x/y/w/h`, source mask, detected bubble, translation position or
guides. Existing project archives and exports in older modes therefore retain
the same data model. If a translation is manually pinned or moved, expansion
is disabled and the stored placement is used.

Run:

```sh
node verification/balloon-contour/check.mjs
node verification/balloon-contour/browser.mjs
```

The Node check uses synthetic proportional glyph metrics (including Vietnamese
combining marks and wide/narrow characters), an independent ellipse-chord
oracle, legacy-layout parity for unchanged cases, 29 contour/expansion,
admission and exclusion cases, and two measured screenshot regressions: a tall
narrow bubble grows from 13 px to 18 px, and a short top strip grows from 13 px
to the 24 px preferred size. Both keep the expanded bubble-ellipse contour.
It also rejects fabricated overwide lines and a frame outside the bubble
interior as negative controls. It does not replace a real-page
visual review or a full fixture-corpus acceptance run; those remain follow-up
validation before rollout.
The browser check renders Vietnamese synthetic bubbles through the real
`exportPageBlob` path in headless Chrome, verifies the PNG keeps its native
page dimensions, reports the chosen expanded frames and font sizes, measures
actual font bounds against per-line allowances, and checks that no dark glyph
pixel touches the clipping-frame boundary.


## Page reservation correction

Risk L2. A valid stored page can contain two disjoint text strips referring to
the same detected balloon, even though detection ordinarily groups them.
The isolated layout alone cannot decide whether the unused balloon area is
available. At page render time, the candidate expanded frame is checked
against each peer's source rectangle/polygon bounds (including kept and
untranslated regions), its actual page-clamped/rotated/scaled writing frame
and any table fragments, and its possible expansion frame. Positive-area
intersection blocks expansion and preserves the exact legacy fit. Touching
edges are not overlap. Potential expanded frames reserve space conservatively,
even if another layout would ultimately not expand; a fixed-size translated
peer can emit unbounded Canvas text, so the page conservatively keeps legacy
layouts in that case. This is not a repair for pre-existing intentional
overlap or arbitrary glyph overhang. It is order-independent and admits
singleton/disjoint bubbles. Stored region, source mask, guide and archive
geometry remain unchanged.

Canvas export, DOM preview and the active overflow notice pass the same page
and table plan to the shared renderer guard. Drag/resize refresh re-evaluates
peer previews as well as the edited region, since another region can gain or
lose the right to expand without changing its own geometry.

The existing independent ellipse oracle is extended with 216 integer-cell
reservation worlds (162 permitted / 54 denied), literal shared, distinct,
manually placed/rotated, table-fragment, kept/untranslated, unbounded text
and potential-frame-only controls, and 5 targeted actual render mutants.
A separate actual DOM refresh witness rejects the old stale-peer mutation.
The original 29 layout / 14 expansion cases remain green. Reproduce:

```sh
node verification/balloon-contour/check.mjs
node --test test/balloon-expanded-layout.test.js test/balloon-expansion-preview.test.js
node verification/translation-display/check.mjs
node verification/region-guides/check.mjs
node verification/translation-placement/check.mjs
npm test
npm run verify:formal
node scripts/prepare-pages.mjs
```

Cloud Node 24.24.0: targeted 12/12, npm test 292/292 (0 failures/skips),
formal and Pages preparation exit 0. Exact package lock was unchanged and
the existing lock-matching dependencies were reused offline.

Native synthetic witness, existing Windows Chrome 159.0.8154.113 with
disposable profile and localhost-only test transport (no driver or download):

```powershell
$env:CHROME_BINARY = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node verification/balloon-contour/shared-page-browser.mjs
```

The harness used existing Node 26.13.0 solely to serve the loopback fixture,
outside the project's Node 24 engine (not full Node acceptance); the actual
PNG renderer and DOM preview executed in native Chrome. Both shared strips
retain separate 88×32 clips and distinct red/blue ink pixels; the disjoint
pair both retain the 77×158 bubble frames. Both exports are 1600×400 and
preserve stored geometry. The initial dump-DOM attempt returned a pending
receipt and is not counted; the final explicit receipt succeeded, exit 0.
See `page-reservation-receipt.json` for exact evaluated source hashes,
counts and synthetic pixel bounds. No real manga, deployment, version bump
or full application/browser workflow claim.


### Verifier portability follow-up

Windows CI [51963783459](https://github.com/altsun/manga-translator/actions/runs/51963783459)
found that the exact multiline potential-frame mutation target used LF while
Git for Windows checked out CRLF. Reproduced the original failure with the
exact original verifier and a physical CRLF copy of the reviewed render
source. Only source line endings are canonicalized before matching; every
literal mutation target must occur exactly once, never skipped or widened.
The verifier now independently instantiates and executes each of the five
actual mutants for both LF and CRLF (ten executions; five unique mutants).
The old raw LF-only matcher is an explicit failing control on the multiline
CRLF source.

Node 24.24.0: corrected verifier executed against separate physical LF and
CRLF copies of the exact reviewed render source, with byte-identical receipt
output; 216 page worlds (162 admitted / 54 blocked), 29 ellipse cases (14
expanded), and every mutant rejected in both forms. Native Windows existing
Node 26.13.0 also passed this narrow verifier on the physical CRLF checkout
(548 CRLF lines; outside project Node engine, not a full Windows acceptance).
Full cloud Node 24 suite 292/292, formal and Pages preparation all exit zero.
See the `verifier_line_endings_followup` field in the versioned receipt.
No production source, browser harness, dependency or version changed; the
previous native PNG/DOM receipt retains its original evaluated tree and
source hashes rather than claiming an additional browser execution.

### Expanded multi-page native visual acceptance

Risk L2 (test-only layout/rendering regression; production source and version
metadata unchanged). The previous native witness covered a shared two-strip
page and a disjoint two-strip page, both at 1600×400. The expanded acceptance
uses five independently labeled **generated** pages and seven visits without
real manga or a project archive:

| Synthetic page | Native dimension | Expected property |
| --- | --- | --- |
| Portrait disjoint | 360×620 | short strip and narrow tall bubble expand; already readable text does not |
| Landscape mixed shared | 640×360 | two shared strips retain separate legacy clips while another balloon expands |
| Portrait page-local blocker | 320×460 | reused region ID can expand on another page; kept/untranslated peer reserves another candidate |
| Small page edge/manual style | 320×360 | near-edge expansion remains bounded; left-aligned translation keeps legacy frame |
| Fixed-size peer | 480×360 | conservative fixed-size peer guard preserves legacy fit |

The landscape page is rendered again with region order reversed, and the
portrait page is revisited after four other pages. The fixture IDs intentionally
repeat across pages. Independent literal frame/expansion labels are frozen
and are not computed from the renderer. The Node oracle checks native image
dimensions, complete region census, DOM clip/frame/line/size parity, original
stored geometry/style/text byte identity, visible color-separated pixel ownership,
zero ink outside independent clips or in a peer clip, strict expanded clip
clearance, independent ellipse-band chords and real font bounding boxes.
Expanded font improvement is additionally witnessed relative to the same
renderer forced down its legacy path by a synthetic kept reservation; that
relative comparison is not an independent font-size theorem. The existing
216 reservation worlds and contour oracle remain complementary independent
geometry evidence. Actual pixel digests must repeat exactly after order
reversal and interleaved page revisit.

Reproduce:

```sh
node --test test/balloon-multi-page-visual.test.js
node verification/balloon-contour/check.mjs
node --test test/balloon-expanded-layout.test.js test/balloon-expansion-preview.test.js
```

For the actual existing Windows Chrome witness, no driver or download:

```powershell
$env:CHROME_BINARY = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node verification/balloon-contour/multi-page-browser.mjs
```

The native runner serves only the synthetic modules and local application
source over a bounded loopback transport, uses a disposable browser profile,
disables background networking and excludes non-loopback host resolution.
It does not launch the application, access an archive, perform erase/OCR or
translation, or call any model/provider. It executes the real
`exportPageBlob` PNG path and actual extracted `translatedPreview` and
`makePreview` bodies, as in the previous native receipt. This is not an
OS-level network namespace guarantee or full app end-to-end acceptance.

Actual Windows Chrome **159.0.8154.113**, Node **24.22.3**, isolated
candidate tree `6f0e46a1f8d47e56b60715f06af7539efc8786b8` based on
`3c953a855f64e231fc36d1d981cd2c19740ab176`: exit 0, five pages/seven
visits, 18 visible translations, eight expanded, one kept/untranslated
suppressed. Every visible colored ink sample stays within its own
independent clip, with zero peer-clip or outside pixels; actual expanded
glyph bounds satisfy every ellipse band. Native tall narrow readability
improved 11→15 px, short strips 13→24 px, the separate landscape balloon
11→24 px. Shared strips retain 13/11 px, and fixed-size peer page retains
13/24 px. Reordered and revisited pages have exactly repeated pixel
digests. Native font sizes differ from earlier proportional-metric 13→18
numbers; that is expected because fonts and the fixture geometry differ.
No new behavioral regression was observed in this bounded fixture set.

The versioned [native receipt](multi-page-native-receipt.json) binds the
evaluated tree, exact physical Windows source/test bytes, browser and Node
versions, measured per-region glyph/pixel evidence, and original compact
receipt SHA256
`75746042076701c0494cd1c7555790c324e00eec46f228a60f72c44464018a3c`.
The initial native process exited 0, but the PowerShell stdout text-capture
receipt corrupted Vietnamese UTF-8 and is not counted as transferable proof.
The same exact fixture/tree was rerun with binary stdout redirection,
strict UTF-8 verified, and all seven pixel digests were identical.
The normal Node test replays that exact measured receipt without pretending
a new browser run occurred. An independent synthetic positive receipt
validates the oracle itself; 18 explicit geometry, glyph, suppression,
identity and ordering corruptions are refused, eight actual oracle mutants
in LF and CRLF (16 executions) are killed. The old real production guard
mutants remain in `check.mjs`; no duplicate native mutation or unrelated
source change is needed. No claim of general real-manga accuracy,
every font/browser/OS, erase/translation, archive or deployment.

### Receipt transport correction (Codex inline 5063769132)

The former loop coerced each HTTP Buffer independently to a string, so splitting
a UTF-8 sequence across request chunks could corrupt valid Vietnamese text.
The fixture-only reader now collects bounded bytes (131072 maximum), decodes
once with a fatal UTF-8 decoder, and parses JSON before delivery. The 413 byte
limit and 404 invalid-input refusal preserve the failure path; no receipt is
delivered on either refusal. The independent literal test checks every
two-chunk boundary of a JSON receipt containing TÊN, Ắ and a supplementary
Unicode character, plus one-byte chunks, exact byte limit, one byte over,
malformed UTF-8 and invalid JSON. Four mutants (per-chunk decoding, nonfatal
decode, off-by-one and character-count admission) are killed in LF and CRLF
(eight executions); each changes exactly one target and fails the same oracle.
These are synthetic stream partitions, not claims about network packet timing.

One additional native run was performed after integrating the diagnostics
base, using exact candidate tree
`0d2ac6f6c5c786b51401967d5e263d83fd0f13b3` atop PR HEAD
`679c4241d4b9f3a173bb65e3029efda96974d062`, with existing Windows Chrome
159.0.8154.113 and Node 24.22.3, binary stdout capture, and unchanged
isolation. Native exit 0; five pages/seven visits, 18 visible, eight expanded,
one suppressed. The complete 10777-byte redirected receipt was byte-identical
to the historical file, SHA256
`54d614583daf222602997ab376e0365c9b36a980c14aac6d4e5891a8a79a36d3`
(including all seven pixel digests). The versioned receipt preserves the
original run and appends the corrected run's exact source byte hashes.
The test suite passed 5/5 on the corrected Windows tree. No production
source or dependencies changed; no real manga, release or deploy.


## Collision-constrained partial expansion (L3 follow-up)

The historical full-frame reservation receipt and #81 frozen fixture/receipt
remain historical evidence, not current approval of every layout. A small
bounded peer reservation used to reject the *entire* detected balloon even
when a large trustworthy interior was still available. This change keeps the
existing full-frame path and tries a safe partial frame only after it is
blocked. It does not change source geometry, cleanup masks, stored typography,
manual placement/size, archive data or application version. L3 is appropriate
because the projected layout affects preview/export legibility and collision
integrity; this is not an L4 storage/data-recovery change.

### Specification and bounds

The trusted outer rectangle is the detected bubble's existing inset frame
(clipped to page bounds for partial search). Every reservation uses the same
source, placed writing/table fragment and possible full-expansion rectangles
as the earlier policy. Unbounded fixed-size text, missing geometry/placement
or invalid page membership refuse expansion; manual/rotated/outlined/non-
centered and kept regions retain the previous gates. No source image or
detector geometry is changed. Possible peer frames reserve space regardless
of evaluation order, so no order-dependent winner can overwrite a peer.

For an axis-aligned obstacle intersecting a candidate, any clear axis-aligned
subrectangle must be wholly left, right, above or below that obstacle.
Splitting into these four side rectangles preserves every feasible anchored
subrectangle as a subset of at least one survivor. Inductively each candidate
is inside the original inset and avoids all already-processed reservations;
discarding contained rectangles retains a containing survivor. Candidates
must contain the original source center, exceed original source area, and be
at least 16 px in both dimensions. Sorted geometry and deduplication make
selection reproducible independent of peer order. The bounded search refuses
on malformed geometry, over 128 reservations, or over 24 surviving frames;
tries at most 8 fits, not an unbounded optimizer. Final placement independently
rechecks reservation overlap. A candidate cannot reduce the baseline font
size, exceed preferred size, or overflow; partial total line height must fit
within the frame. For a shifted rectangle, the ellipse center remains the
detected balloon's actual center (not the new frame center), retaining
per-line chord and 4 px horizontal clearance. No valid improvement means the
exact baseline layout remains. The geometric argument is about rectangles and
detected ellipse assumptions, not proof of real bubble recognition or all fonts.

### Reproduction / actual evidence

```sh
node verification/balloon-contour/check.mjs
node --test test/balloon-expanded-layout.test.js test/balloon-expansion-preview.test.js test/balloon-multi-page-visual.test.js
# CHROME_BINARY must point to an already available Chrome executable.
node verification/balloon-contour/partial-page-browser.mjs
node verification/balloon-contour/shared-page-browser.mjs
node verification/balloon-contour/multi-page-browser.mjs
npm run verify:formal
npm run verify:pages
npm run build
```

- Independent cell occupancy oracle: 216 reservation worlds, 162 clear full
  expansions and 54 safe partial expansions. The separate brute-force grid
  partition oracle enumerates all anchored rectangles in 100 worlds: 64
  feasible, 36 refused; both outcomes reachable, order reversed, invalid
  reservations and over-budget cases rejected. Shared full reservation,
  source/placed/rotated/table fragments, unbounded fixed-size peers, manual
  overrides, center-blocked area and off-center ellipse witnesses retained.
  Eight targeted actual-render mutations, each against LF and CRLF (16
  executions), rejected. Original 29 layout worlds (14 expanded) remain PASS.
- Windows MSI, pinned Node 24.22.3 / Chrome 159.0.8154.113: five synthetic
  native cases, including side reservation **8→17 px**, top reservation
  **11→23 px** and center-blocked/manual/fixed cases retaining 8 px. Native
  Canvas/export and DOM at scales 1 and 0.5 agree; the actual PNG red-ink mask
  equals an independent unclipped Canvas reference, no outside-frame,
  ellipse or kept-peer ink for the expanded cases. Moving the reservation
  restores full fit and revisiting restores the exact layout. Actual warning
  path clears after safe expansion and reappears when the center is blocked.
- Historical shared/disjoint native fixture remains PASS. The current
  multi-page browser reuses #81 pages via the independently derived
  `multi-page-partial-fixtures.mjs` overlay: only portrait-local-blocker
  region b changes from legacy [185,269,78,110] to [187,263,70,133]. Its
  font improves **11→14 px**, over 5 pages/7 visits: 18 visible, 9 expanded,
  1 suppressed, no outside/peer ink, preserved original region data,
  identical reverse/revisit pixel digests. Historical expected labels and
  `multi-page-native-receipt.json` are unchanged; the original oracle mode
  still replays them and explicitly rejects presenting the old label as
  current acceptance. `partial-area-native-receipt.json` records both
  actual native outputs, source blob identities and receipt digests; replay
  is not a new native execution.
- Full `verify:formal`, `verify:pages` and offline static build PASS on
  candidate code. Full local unit run initially 337 tests (332 passed,
  4 skipped, one unrelated release-version Git verifier timed out at its
  unchanged 45s limit). Isolated release-version retry also timed out;
  the exact clean parent `ebf88977549413e79215f4921528c4698d9e7c3e` reproduced
  the same timeout/exit 1. This is **NOT PASS** for the full local suite.
  No timeout/CI/release gate change; exact hosted Ubuntu/Windows CI is
  required. Scoped regressions and historical receipt replay passed.
  WSL Ubuntu was available but no existing Linux Node toolchain or cached
  Node 24 image was found; WSL test NOT RUN, no new download.

No real manga/project, paid API, provider, production, deployment, release
or general font/browser equivalence claim. The actual detected geometry on
the user's private page was not replayed. The new proof demonstrates a
bounded safe improvement, not globally maximal font size.


### Reviewer correction: scaled or clamped full reservation

Historical v2 proof description; superseded for strict floating-point
containment by the v3 correction below.

An independent reviewer demonstrated a reachable counterexample at initial
PR #86 HEAD `1ac7845c26e10addfa6fb05188ef09a79b58d344`: on a 300×300 page,
two source rectangles (20,40,40,20) and (230,40,40,20) with the same finite
off-page bubble (-160,0,620,360) independently formed overlapping partial
frames above the *scaled* full peer reservation. The importer admits finite
off-page geometry; this was a real contract failure in the initial revision,
not a hypothetical impossible state.

Partial admission now additionally requires that page placement of the
hypothetical **full** inset is unchanged: unit scale and original center.
Otherwise it returns the legacy fit; the existing full-clear path is not
changed. For this axis-aligned eligibility domain, unchanged placement
means the raw inset is exactly the full peer reservation (fractional
roundoff may conservatively refuse). A page-contained partial is a subset of
that same inset and thus cannot escape another region's reservation.
Final reservation overlap remains checked. This does not add new
off-page/scaled expansion behavior.

Follow-up checks:

- The exact reviewer's two-region synthetic metrics and text are replayed in
  both orders. Removing the actual guard reproduces two overlapping expanded
  frames; the corrected implementation preserves the exact legacy fits.
- Independent finite page-containment oracle: 576 integer placement worlds
  (36 admitted unchanged / 540 refused scale or clamp). Original
  29 layout, 216 reservation and 100 partition worlds pass; nine actual
  render mutants × LF/CRLF (18 executions) rejected. All gates retained.
- Native Windows Chrome 159.0.8154.113 / Node 24.22.3: exact 300×300
  oversized geometry in both orders retains 7 px legacy source frames,
  visible colored ink counts 94/95, no ink outside its source/peer area,
  DOM/Canvas size agreement and exact repeated pixels. Ordinary partial
  side/top improvements **8→17 / 11→23 px** and multi-page follow-up
  **11→14 px** still pass; 9 expanded / 18 visible / 1 suppressed.
  `partial-area-native-receipt-v2.json` records these new actual observations,
  source blobs and digests; `partial-area-native-receipt.json` stays
  byte-identical historical initial-HEAD evidence, not current approval.
- Receipt replay checks both lanes and the oversized order/refusal witness,
  but is not another native execution. Real detector accuracy, actual
  private manga, arbitrary font/platform equivalence and release are outside
  scope. Ordinary exact-head free hosted CI and fresh reviewer verdict
  remain necessary; no change to CI, workflow, version or any gate.

Follow-up local `npm run verify:formal`, `npm run verify:pages`, static
`npm run build` all exit 0 on the corrected source. Scoped unit/replay
suite 21/21 PASS. The initial local full-unit baseline-matching timeout
remains explicitly NOT PASS; earlier exact hosted CI belongs to the initial
blocked HEAD, not this correction. New exact hosted CI is required.

Additional Vietnamese native synthetic acceptance (same corrected source):
new invented two-line sentence `Cậu vẫn ở đấy chứ?\nTớ sẽ đợi ở cửa dưới!` with explicit locally available Arial fallback (Windows font file confirmed; no Be Vietnam Pro download or certification) improved **7→18 px**, six wrapped lines preserving all accents/punctuation, Canvas PNG equals the unclipped reference mask, no outside/peer/ellipse ink and unchanged source geometry. DOM 1×/0.5× font 18/9 px with matching line spacing/frames. The v2 native receipt records this additional case; unchanged multi-page results reuse their exact corrected-source run.


### Reviewer correction: exact fractional placed bounds

At signed HEAD `a4fad3b4b1278d01e048aa81b71bf6dd0c5793d5`, independent
review identified a narrower IEEE-754 issue: the center/unit-scale condition
above is insufficient to prove exact edge containment when distinct frame
widths reconstruct their left edge. For a 300x300 page, synthetic source
(1,30,8,8), bubble (-9.9,0,120,150), text ABC DEF and kept obstacle
(20.1,0,100,150), the previous source admitted a 9 px partial with actual
left edge 0.09999999999999964 versus full placed left edge
0.10000000000000142. This is a strict bound violation of approximately
1.78e-15 px, not evidence of a visible pixel collision.

Partial admission now checks the actual page-placed candidate against the
actual full reservation using the same finite bounds representation as
peers (all four inclusive edges, no tolerance); the final peer-overlap
test is unchanged. The original scale/center guard is retained as
conservative defense in depth. The exact reviewer witness in both orders
keeps the legacy fit. Removing the new check admits the frozen 9 px
fractional escape; removing only the old scale guard no longer opens the
oversized witness, while removing both still reproduces the severe original
overlap. Thus the old scale-only mutation is now a defense-in-depth positive
control, not counted as a killed mutant.

`node verification/balloon-contour/check.mjs`: 29 layout, 216 reservation,
100 independent partition, 576 integer placement worlds; nine single-site
mutants plus one combined-guard mutant x LF/CRLF (20 rejected executions),
and two scale-only defense-in-depth controls. The exact fractional
known-answer witness complements but does not turn the integer enumeration
into an exhaustive floating-point proof.

Native v3 receipt records both actual offline Windows Chrome lanes on this
corrected source; v1 and v2 are historical, unchanged bytes. Ordinary
side/top/Vietnamese improvements 8 to 17, 11 to 23, 7 to 18 px, prior
multi-page improvement 11 to 14 px, oversized refusal/order, actual Canvas
and DOM checks remain required. The fractional witness uses deterministic
synthetic text metrics; no claim of visual defect or native fractional
measurement. No arbitrary platform/font, real manga, production, release,
or overall security claim.

Local corrected-source execution: both native lane result digests are
identical to v2 (partial 62e63a618dcb786522ebfff3dea2bf6d555f1f93477c9fcc3e43a78951e7ef41;
multi 002f9ffac6a8b2ba68fe1e54350a3e6c590fff4f812c7667290d24ec6c547775).
Targeted balloon/replay suite 28/28 passed; full `npm run verify:formal`,
`npm run verify:pages` and `npm run build` exited 0. Prior exact v2 hosted
Ubuntu and Windows CI both passed; exact v3 hosted CI is required.
The earlier baseline-equivalent local full-unit timeout is not relabeled
as PASS. No change to workflow/dependencies/version/release.


### Receipt transport follow-up (Codex P2)

On exact v3 HEAD `1acd061b3b125baeba9c997cce4d289bb0cc66d5`, the partial
browser receipt handler decoded each incoming Buffer independently by
string concatenation. The independent synthetic Vietnamese JSON literal is
40 bytes: 11 of 41 possible two-chunk splits corrupt text while still
parsing as JSON. The preexisting multi-page strict reader is now shared by
both lanes. The partial receiver retains its 65,536 **byte** limit, and
the multi-page receiver retains its default 131,072-byte limit.
Decoding is strict UTF-8 once after bounded byte accumulation; invalid UTF-8
or JSON returns 404, oversize returns 413, and only 204 admits a receipt.

Entry point checks in `node --test test/balloon-multi-page-visual.test.js`
bind the partial handler to the shared reader and literal cap, exercise all
41 Vietnamese split positions and the prior multibyte fixtures at both caps
(including byte-at-a-time, exact limit, limit plus one, invalid UTF-8 and
invalid JSON controls). The four existing real reader mutants are killed
under LF and CRLF at both caps (16 executions); the old receiver's 11
corrupted outcomes are an independently counted negative witness.
This is synthetic local receipt transport verification, not an app change.

Both offline native Windows Chrome lanes were rerun on this revision;
actual full result digests match v3 exactly, including the Vietnamese
7 to 18 px witness. `partial-area-native-receipt-v4.json` binds the prior
receipt and fresh results/source blobs without duplicating observations.
Historical v1/v2/v3 receipts unchanged. The 29/216/100/576 layout/geometry
worlds and mutation controls still pass; targeted test/replay suite 30/30
passes. No production render, dependency, workflow, release or version
change; hosted exact-head dual CI and independent review remain required.


### Long compound-name auto-fit (L3 visual/text invariant)

Exact released parent `ae5cac110a3a62849d817e43457fb2599c64b69d` splits
existing hyphens into soft-break fragments, but previously disabled severe
auto-fit fallback for each fragment. Even a tall detected balloon can
remain unreadably small when a long Latin stem retains a literal separator.
The change enables the existing bounded single-cut fallback on eligible
Latin compound fragments only, capped at 128 UTF-16 code units to bound
newly admitted measurement work. The terminal literal separator is retained
on the right fragment, does not count toward the minimum eight content
graphemes or three per-side units, and cannot be mistaken for a new cut.
Ordinary/modest-size wrapping, manual/fixed-size, non-Latin compounds,
unsupported hyphen placement and page collision/placement remain unchanged.
A discretionary ASCII hyphen may be shown only at the chosen existing
letter/grapheme (and applicable existing romanized-name) boundary.
No storage/source translation changes; no claim of a general linguistic
mora parser or globally optimal line breaking.

Independent bounded checker `node verification/balloon-contour/check-compound-names.mjs`,
also imported by the existing formal CI entrypoint: 648 worlds varying
literal known eligible cut sets, glyph/compound separator advances and
widths. 138 valid splits, 281 refused overwide worlds, 229 ordinary cases.
Every world checks ordinary/manual no-insertion; the oracle exhausts
admissible single-cut positions and independently checks width, literal
glyph/punctuation/Unicode separator preservation and inserted line-boundary
placement. Known-answer destination-band and unmatched separator controls.
128/129-unit exact cap controls.
Five unique real source mutants (old disabled fallback, wrong content
length, lost literal terminal separator, unscoped non-Latin fallback,
removed work cap) x LF/CRLF rejected (10 executions). Existing 29 layout/216 reservation/100
partition/576 placement worlds and their prior mutation controls still
pass. Finite metrics and fixed strings do not prove arbitrary fonts,
Unicode inputs, unbounded text, or all exact floating point cases.

Native Windows Node 24.22.3 and Chrome 159.0.8154.113, explicit offline Arial:
`CHROME_BINARY=<existing chrome> node verification/balloon-contour/partial-page-browser.mjs --compound-names`.
An isolated clean checkout of exact parent code with only the new harness
overlay was compared against candidate using the same synthetic 320x260 page
and same safe partial frame (80,34,81,152). Exact parent-to-candidate font:
mixed-case 12 to 20 px, uppercase literal two hyphens with period 13 to 23
px, typographic U+2010 separator and period 12 to 20 px. Display reconstruction
removing only first-line discretionary hyphen equals literal input; no
stored region/text changed. DOM size/line spacing 1x/.5x agrees with Canvas,
PNG ink equals unclipped independent reference, no frame/ellipse/peer
overlap or clipping. Fixed (24), already-readable (23), long Cyrillic (11)
are identical native negative controls; oversized both orders unchanged.
The ordinary native partial and multi-page lanes were rerun and exactly
match previous v4 result digests. Versioned `compound-name-native-receipt.json`
contains source blobs, actual parent and candidate observations, digest-bound
prior result replay. No real manga, private project, font downloads, API,
deployment or version change. Exact hosted CI and independent review required.

Final exact-source targeted command: `node --test test/translation-display.test.js test/balloon-contour-layout.test.js test/balloon-expanded-layout.test.js test/balloon-expansion-preview.test.js test/balloon-multi-page-visual.test.js` (46/46 PASS). Full hosted Ubuntu/Windows CI is required; targeted current Windows checks do not relabel the earlier local baseline-matching full-suite timeout as a PASS.

Independent review of initial e4605f5 found a mutation transport gap: both labelled executions were normalized to LF. This proof-only correction restores the actual CRLF bytes after canonical mutation and import rewriting, asserts canonical equality, distinct LF/CRLF bytes and no stray line endings, then imports those exact bytes. All five mutants are rejected under both actual forms (10 executions), 648 worlds and prior contour checks pass. Native application/harness source and receipt are unchanged, so exact source-bound native evidence is reused; no second native run is needed.
