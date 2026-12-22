# Reconstructible text-background cleanup

Risk L3: a text-erasure change can damage neighboring artwork. The immutable OCR
source and project importer are not modified. This is a bounded model of the
pixel/placement contract, not a general proof of image understanding.

## Contract and evidence

- **Balloon contours:** Only opaque, nearly neutral samples with a near-white
  majority can take the flat balloon path. A non-white connected component
  touching the crop rim is not erased by that path. A disconnected, localized
  mark must overlap the input focus and contain dark ink. The fixture supplies an
  independent pixel-membership oracle from its drawn glyph and border geometry.
- **Screentone locality:** The repair uses above/below same-column medians, only
  where the two donor traces have compatible, repeatedly alternating gradients.
  Output outside the input focus is equal to source byte for byte; within it only
  trusted columns can change. The fixture independently generates the intended
  gradient and stripe phase. Its known synthetic letters disappear, while the
  analytically defined background is preserved. Negative controls cover horizontal
  stripes, conflicting phases, a solid foreground block, and a clipped donor.
- **Publication and artwork:** Restoration samples original pixels; a deterministic
  tile applies only pixels it changed, not unrelated current pixels. Kept regions
  block the new branches when their bounds intersect the sample. The existing
  LaMa and geometric paths still handle unsupported backgrounds. No project
  serialization, brush, translation position, or translation text is changed.
- **Layout:** Five geometric inputs crossed with nine independent eligibility
  cases (45 total) compare the new gutter with the input box. Two accepting
  witnesses contract, and rotated, moved, manual-size, outlined, noncentered,
  nonballoon and small cases retain the original layout box.

Run from the repository root:

```sh
node --test test/reconstruct-cleanup.test.mjs
npm test
npm run verify:formal
node verification/formal/check-inpaint-texture.mjs
```

Browser acceptance (local Chrome, application inpaint and render exports):
the reported chapter 1 page 13 was decoded from the original project read-only.
All nine detected regions were processed; six used flat fills, three reconstructed
vertical texture, zero were skipped and zero needed LaMa fallback. Exactly 110,573
pixels changed and none outside the union of the detected regions plus the
existing six-pixel analysis margin. The rendered output was visually checked for
the formerly damaged speech bubble, the three outlined groups, and two crowded
speech bubbles. No project bytes, manga images, or third-party assets are included
here; the synthetic tests are shareable and independent of that private case.

Limits: the detector's boxes and bubble labels are assumptions, not independent
segmentation evidence; mixed, colored, transparent or ambiguous backgrounds
keep the prior fallback. The bounded texture check is not a promise that every
piece of natural artwork can be separated from lettering. Browser acceptance is
for the affected functions on one page, not a claim about all pages, OCR accuracy,
Safari, or live production. No OCR, hosted model call, or translation request was
needed for the regression page.

## Review regression controls

- Connected neutral 243/244 antialias samples are selected only next to a
  selected glyph within two bounded four-connected steps, with orthogonal contact to rejected dark ink prohibited. The
  fixture independently checks both accepted samples, 245 paper, and a contour
  contact that must remain untouched.
- An accepted screentone outlier is fully reconstructed at a focus edge. A
  known left-edge glyph is checked against the analytic stripe value, and a
  pixel immediately outside the focus is unchanged.
- In 64 bounded two-texture histories the independent oracle selects the first
  actual differing full reconstruction. Model guesses run before deterministic
  texture, and verified flat fills run last. Two reverse-order witnesses use
  original 255, partial 199 and full 32, and both require full 32.
- The inset is attempted first; if it overflows, the existing full-frame
  layout is returned. An independent measured witness verifies a fitting
  original frame and an overflowing inset frame.

- Light-gray contour links and diagonal glyph fringe are checked separately.
  The bounded fixture crosses nine gray levels with three independently drawn
  topologies: side-connected and diagonally connected links to the rim, and a
  diagonal isolated glyph fringe (27 cases). The ordinary robust rim threshold is below 231; the isolated
  glyph's diagonal fringe remains eligible below 245 and white paper is retained.
  At 231–244 this fixture's uniform three-sample seam now needs the bounded
  corroboration described below, never the older blanket flood rule. For
  separable medium-gray links (210–230), one or two samples are ordinary glyph
  antialias; only a three-sample seam carries rim topology into another dark
  component (see the final section).

## Complete donor coverage and local paper swatches (0.14.15)

Given a focus and its immutable source sample, a **completed** stripe repair must
have a verified donor in *every* focus block. A single incompatible block
declines the *entire* plan before any output is published; the normal mask/model
path remains available. A contour-aware flat fill must use an observed RGB,
rather than a default white. Only unmasked, opaque, neutral, light neighbors of
the selected strokes vote. A strict majority must support one exact RGB overall;
then every stroke run needs local evidence for that paper. JPEG variants may
differ by up to four RGB levels; if and only if all three modal channels are at
least 253 the outer band widens to eight, and at least half of each run's light
donors must still be within four. Different local papers or insufficient evidence
decline flat painting; a usable sparse glyph mask is still available for LaMa.

**Executable bounded model and oracle**:
`node verification/reconstruct-cleanup/check.mjs` (also in `npm run verify:formal`).
`fixtures.mjs` constructs undamaged art **before** drawing glyphs; its analytic
stripe phase and paper RGB are independent of the detector, mask, color sampler
and reconstruction. The model enumerates all 256 good/bad donor vectors across
eight 16-column blocks, including a defect placed in each block, plus 16
one-bad-block cases with lettering inside/outside that block. The known-valid
stripe must reproduce the complete expected image, not merely return a texture.
All 121 pairs of the 11 neutral paper intensities 245–255 under two equal
disconnected glyphs are crossed, with a distant white distractor; all eleven
uniform witnesses must restore every RGBA byte, and conflicting pairs must
decline. A separate RGB-tint witness must preserve its channels. Three
production-source mutants must fail for the stated property: continuing on a
bad block, hardcoding white, or disabling the paper path altogether. These
conclusions concern this finite generated image family, not arbitrary artwork,
all possible region geometries, or the quality of the learned inpainting model.

**Offline integration**: `python verification/reconstruct-cleanup/browser.py
--chromium /path/to/chromium` (optional Python Playwright; in one command).
This runs the actual `inpaintImage` on native Canvas and locally intercepted
modules. Acceptable white/off-white and complete-stripe fixtures must match the
oracle byte-for-byte. Conflicting paper and incomplete donors must reach the
model path; the ORT double counts runs and returns a synthetic constant, not a
claim about actual LaMa output. A kept region must remain byte-identical. No
screenshots, project files, model downloads or network services are required.

## Detached punctuation and focus-edge overhang (0.14.16)

**Bounded contracts.** A detached opaque dark component of one or two pixels
inside a sufficiently light neutral balloon may join primary ink if it stays
inside the detector focus, is not crop-rim-connected (including via gray contour
links), and lies within four pixels of an independently selected main stroke.
Added marks cannot extend that reach. Existing per-run paper verification still
gates flat color. For texture, the planner does not consume the legacy sparse
mask when it supplies corroborating evidence of an exterior stroke: a covered
pixel on the one-pixel exterior ring and an adjacent pixel inside the focus that
differ by at least 32 intensity levels from donor estimates in the same
direction. Weaker residuals can occur along real stripe phases and are not
sufficient proof of an overhang. Prediction-matching
paper included by mask dilation alone does not block texture. The texture never
paints outside the focus; the existing sparse-model path still gets the full mask
when the texture candidate is rejected.

**Reproducible model and oracle.** Run
`node verification/reconstruct-cleanup/check.mjs` (also in `npm run verify:formal`).
Analytic fixtures construct the paper/stripe first and draw explicit glyph
coordinates second. Their intact artwork, mark distances and edge geometry are
the independent oracle, not the paint output or the mask decision. Checks cover
12 small marks (the Cartesian product of 1–2 pixels and distance 2–7), including
six accepted and six retained, plus chain/out-of-focus and rim-link witnesses.
The stripe checks span 80 cases (four edges, five exterior lengths 0–4, two
phases, two ink polarities). The existing sparse mask must demonstrably cover
the exterior strokes in all 64 such cases and those plans must decline; the
16 accepted halo-only cases must restore the entire expected raster exactly.
The exact 31/32 boundary and a mixed-polarity case are checked separately (five
more states). Production mutants that suppress small-mark admission, ignore
a witnessed overhang, or lower the paired threshold must be rejected for the
respective invariant (six targeted controls in total). The actual Canvas path can additionally be checked with the offline
`browser.py` probe: off-white-paper punctuation is removed without LaMa, the
predicted paper halo still reconstructs, and a verified edge overhang uses the
legacy sparse mask with the ORT double, not the rectangular fallback.

**Regression evidence and limits.** At the base of this PR, the ordinary
sparse analysis on the synthetic 3px contour fixture declines but the legacy
geometric fallback can paint both glyph and dot with the true 247 paper. The
previous head's contour-aware path accepted only the main glyph. The previous
head also reconstructed the interior of a crossing white stripe glyph with
matching donors yet left its exterior portion untouched, despite the sparse
mask containing it. The finite model establishes the stated pixel/routing
contracts on this drawn family, not semantic identification of arbitrary
speckles as punctuation, segmentation of actual panels, or perceptual LaMa
quality. Marks without nearby corroborating ink are intentionally not absorbed
by this path. The exterior check relies on the legacy sparse mask and a
material, consistent donor discrepancy; it does not promise that native OCR
detects every stroke outside the supplied focus. No real project is required
to reproduce this evidence.

## Short line-like punctuation on verified paper (0.14.17)

**Contract.** A dark thin component previously rejected purely on its aspect
ratio can enter the established flat-paper route only when detached from the
crop rim, wholly inside focus, compact (at least two thirds of its box filled),
and short (at most 24 source pixels and at most two thirds of the parallel
focus extent). It also needs independent primary ink: half its parallel
projection must be supported by primary strokes within five source pixels,
or actual primary strokes must bracket both ends within four pixels. Added
punctuation cannot corroborate another mark. Existing local RGB and topology
checks still gate painting; this rule does not broaden any geometric fill.

**Baseline and bounded executable evidence.** The published 0.14.16 mask
omits the isolated synthetic 14×1 dark stroke resting five pixels below the
primary glyph; that target nonetheless samples paper RGB [247, 247, 247] and
uses the flat fill. The fork-main baseline declines its sparse mask on this
rim-heavy crop, but verifies the tighter geometric fallback box at the same
paper RGB, which covers the dash. Run
`node verification/reconstruct-cleanup/check.mjs` (also in `npm run verify:formal`).
The fixture generates the known dash and letter coordinates independently.
Its ninety enumerated cases cross horizontal/vertical geometry, length,
thickness, contextual marks (parallel support, double-ended support, one end,
remote, focus overflow and rim linkage), plus relative extent and compactness
boundaries. The pixel oracle expects 22 cases to erase and 68 to preserve the
line, without touching other source pixels. The exact 14×1 report and a
no-chaining witness also pass. Under-erasing (always reject a candidate dash)
and over-erasing (skip ink corroboration) both fail the oracle; the earlier
punctuation, color and screentone controls still run (eight rejected mutants
total). The offline Chromium Canvas probe also runs the original synthetic
dash report through actual inpainting and compares its whole raster to the
pre-ink source; an unrelated line is preserved.

**Limits.** This does not identify punctuation from meaning or prove removal
of all original text. Long, poorly corroborated, contour-related, or
out-of-focus linework remains out of scope for this flat-paper addition; it
could be illustration. The proven geometry uses known drawn strokes and light
opaque paper, not arbitrary images, OCR or the quality of fallback inpainting.

## Corroborated faint rim seams (0.14.18)

The strong eight-connected rim trace remains below 231 gray. Arbitrary faint
adjacency (including ordinary letter antialiasing) is **not** rim evidence.
A 231–244 seam is protected only when it supplies a separate geometric
witness: three or four straight, equal-gray pixels beginning outside focus,
anchored at the originally robust dark rim and ending at a dark core within
one pixel of the inside of the focus edge. Only that seam and its attached
strong component receive protection. The algorithm snapshots the originally
robust rim seeds; the added components cannot provide new faint-seam evidence.

**Baseline and bounded verification.** Prior to the change, the actual
`inpaintImage` path with a CPU raster output reports a successful flat paint
on an opaque 56×42 fixture with a separate genuine glyph. At uniform seam
values 231, 242, and 244, that paint changes 67 known artwork pixels (the
65-pixel contour lobe and two seam pixels) to white. At 220 and 230 it already
matches the independently drawn artwork. The public fixture reconstructs the
contour, seam and separate true glyph from coordinates, then compares the
actual written raster with the undamaged background.

Run `node verification/reconstruct-cleanup/check.mjs`, also included in
`npm run verify:formal`. The finite verifier exhausts its horizontal/vertical
orientations, axis/diagonal seams and fixed tone/length classes: eight strong
witnesses, twenty faint-seam witnesses, 34 negative geometries and two
non-chaining controls. Negative geometries cover short/long, bent or
near-uniform gradient, high-paper-tone, wholly-inside or too-deep endpoints;
they check the **selection** contract independently of the local paper gate.
A legitimate nearby 244 antialias pixel stays erasable, while a neighboring
245 pixel and unrelated 242 draw mark stay original in accepted pixel cases.
Disabling the corroboration and loosening its minimum length are both
rejected by the oracle, alongside the existing eight reviewed mutations.

The Canvas workload in `browser.py` exercises native inpaint compositing
with the strong example, 231 and 242 faint seams, a diagonal seam, and a
near-uniform gradient that must not gain rim protection. Inputs, clean
expectations and the ORT double are local; a pixel-perfect verified-flat
result cannot use that double. These are contracts for the generated geometry
and known pixels, not semantic segmentation for natural artwork, a broader
cutoff, or guarantees about every JPEG edge and contour shape.

## Completion arbitration for corroborated large ink (0.14.19)

**Failure witness.** On the exact previous head, `inpaintImage` executing its
flat path against the synthetic 56×42 immutable source reports one processed,
one flat and zero skipped targets. Independent source geometry identifies 288
incorrect output pixels: the 12×24 dark glyph survives while the detached
5×12 glyph is removed. The prior sparse mask contains all 288 and all 60
dark pixels, even though its flat-paper gate correctly declines. Both the
failure and the authorized complete glyph union are reproducible from
`completionFixture`, where surrounding paper is known by construction.

**Completion rule.** A detached compact dark component overlapping focus,
too large for the contour-flat bypass but fully covered by the legacy sparse
mask, is a credible omitted stroke. A partial sparse overlap is not sufficient.
On a full witness, no flat or texture bypass may report the region complete:
reuse the existing sparse-model mask, unchanged in size. If that mask claims
verified contour or other deliberately excluded artwork, report a skip before
any paint for the target. No broader geometric fill is introduced. The checks
apply even if swatch verification would itself have failed and the partial
contour mask would otherwise have gone to LaMa.

Other rejection modes and their intended boundaries:

| Rejection | Policy and check |
| --- | --- |
| Crop rim, focal position, near-whole frames | Preserve protected contour and deliberately retained geometry; an unrelated retained shape alone never widens paint. A conflicting legacy route skips. |
| Tiny/long/aspect | Existing positive corroboration for detached marks and short line-like glyphs remains required. A remote or long graphic without independent evidence remains unclaimed even if an ordinary mask intersects it. |
| Per-component/aggregate area | Cap applies only to deterministic paint. Independently confirmed whole large core requires the legacy route. Exceeding the aggregate cap means no partial contour-flat plan. |
| Chroma/paper/polarity | A non-neutral sample declines the whole contour plan; a bright or gray component with no dark core has no independent contour-ink claim. Established ordinary and geometric fallbacks are unchanged. |
| Unavailable or incomplete sparse support | No new permission to grow a mask or relabel uncertain art. This does not certify OCR/intent for every possible mark. |

**Runnable evidence.** `node verification/reconstruct-cleanup/check.mjs` runs
16 bounded states (8 flats, 4 full model routes, 4 conflicts), an incomplete
legacy-coverage control for each state, four excluded-art controls and two
whole-plan declines. The oracle obtains flat paper, glyph membership,
artwork and the actual crop from independently drawn geometry; three new
mutants suppress complete-model arbitration, accept partial coverage, or
erase a contour conflict. In `publication.mjs` both actual app automatic
entry functions (single and queue) and the actual raster publication wrapper
are extracted from current app source and wired to the real coordinator with
local UI/I/O doubles. Ten states check complete, skipped/mixed, failed and
preserved raster outcomes. Removing the automatic skip gate causes forbidden
persistence in both independent entry paths. This is a wiring/contract test,
not OCR, image encoding or UI layout coverage.

The optional offline `browser.py` workload uses native Canvas and a
recording ORT double to read actual mask tensor cells for every core pixel:
288 large and 60 small are present, zero rim pixels are authorized. With the
fake result supplying independently known paper, all pixels must match the
expected raster. For the blocked route, exact black/gray/original RGBA bytes
must remain unchanged and the model must not run. No check uses a real
project file, learned model, network or saved editor state, and none asserts
that LaMa always reconstructs the true background.

## Antialias contacts at the rim are not contour seams (0.14.102)

**Failure witness.** On the reported chapter 3 page 1, the final `O-` of
"MIYA-KONO-JOU-SAN." survived cleanup while every other glyph in the same
white balloon was erased. The two dark components are separated from the
bubble outline by short antialias chains (224/227 for the hyphen and 212 to
the O). The prior eight-connected rim flood crossed those chains as contour
and excluded both components from the mask; the plan then verified white
paper and filled only its remaining runs. On the immutable original crop,
`inpaintImage` through Chromium 159 Canvas returned `flat`, `processed: 1`,
`skipped: 0`, and left 87 pixels darker than 128 (109 darker than 205) inside
the glyph interior (x 324–374, y 828–894). After the fix the same call returns
`flat`, `processed: 1`, `skipped: 0` with 0 residual pixels there and the same
bubble outline. The project file was read only; no manga crop is included in
the repository.

**Rule.** Contour topology is component-based. Dark components (gray ≤175)
join the rim when they touch an anchored dark component or a contiguous
separable weak (210–230) chain of at least three samples. One- or two-sample
weak contacts block the component as glyph antialias instead of letting the
rim flood consume it, and a blocked component cannot later become protected
through another long path, including a witnessed faint seam; direct adjacency
to a newly anchored component still absorbs it. Links below the 210 component cutoff remain part of the same
ink component and keep the existing protection. The 231–244 faint-seam
witness is otherwise unchanged, and unblocked seam endpoints act as anchors
for a fresh grow pass. A single 0–1 worklist carries all reachable components
in one pass instead of rescanning the crop per accepted component.

**Runnable evidence.** `node verification/reconstruct-cleanup/check.mjs` adds
20 bounded states: two orientations × first bridge length {1,2,3} × second
bridge length {1,2,3}, plus two shadow-seam states where a qualifying
231–244 seam is added to the already blocked first mark. Independent geometry
knows the rim, both marks and each bridge. Only the first mark behind a
three-sample bridge is protected, and the second only when both bridges are
witnessed. Remaining ink still gets its independently labelled paper swatch.
A mutant that collapses intermediate weak-run distances (`const nd = 3`) and a
mutant that drops the blocked-seed guard when re-anchoring from a faint seam
are both rejected. `node --test test/reconstruct-cleanup.test.mjs` repeats the same
20-state oracle. The previous cleanup, completion, publication and contour
checks still pass (13 existing mutants plus the two new ones).

**Limits.** A compact dark shape attached to the rim by only one or two
separable weak samples is now treated as ink even when a human would call the
shape artwork. This is the deliberate ambiguity behind the reported residual
glyph: the old rule protected that shape and the new rule erases it. The explicit oversized-contact guard below restores a fail-closed route for larger artwork. The
evidence is for the stated synthetic geometry, not semantic artwork
classification or a claim that every short contour detail is safe.

### Oversized short-contact lobes require review

A newly exposed dark component reached through a short rim contact is not
credible automatic ink when its core occupies more than 5% of the crop.
Decline the whole contour cleanup (no flat/model/geometry fall-through), mark
the region skipped for review, and let existing page publication rules
retain the source or previously saved raster. The 5% cap is an engineering
bound on this newly exposed geometry, not semantic artwork detection; compact
artwork with the same geometry as a glyph remains ambiguous. Large real text
that exceeds the bound intentionally requires review.

Run `node verification/reconstruct-cleanup/check.mjs` for 16 protected
observations (one/two contact samples × mirrored/unmirrored × regular/large
artwork × with/without legacy coverage) and four positive small-glyph controls.
Both the old permissive 12%-scale guard and an unconditional skip mutant must
fail. `python3 verification/reconstruct-cleanup/browser.py --chromium
/path/to/chromium` runs the actual Canvas entry point on eight art cases and
four glyph cases with no external engine: unchanged RGBA, no model run, and a
review-required skip for art; erased glyph cores with the rim unchanged in
the supported cases. No private crop was used or re-tested.

### Mixed-tip Canvas route witness

The weak-ring mixed-tip fixture has 101 authored glyph pixels. Its early
sparse paper classifier declines, but the existing contour-aware sealed
path accepts: one flat region, zero skips, zero model calls and zero geometry
fallbacks. The independent expected raster checks every RGBA byte, including
the deliberately mottled ring and all 101 glyph pixels. A model call is not a
necessary outcome for this particular image. The separate split-tone,
screentone-hole and large-glyph completion cases still require a model call
and verify the selected route independently.

This is a browser expectation correction only. The weak-ring output and
counters were the same with the `95fb0d91` (pre-PR), `b324b077` and
`87479dc` cleanup implementations in isolated Chromium 158, using
`python3 verification/reconstruct-cleanup/browser.py --chromium <path>`
and the checked-in synthetic source. No real project, remote model, Windows
browser or production run is covered.

### Rim reachability, weak-path ownership and manual overlap

Dark rim growth walks complete sub-210 components, not just the darker
(≤175) seeds used by the separate faint-boundary witness. Only 210–230
samples consume weak-link distance. Record the predecessor on each strict
relaxation; reserve weak samples only when a qualifying route actually
admits another contour component. A predecessor has a lower distance, or
at saturated distance three it was settled earlier at that distance; a
strict decrease can only shorten that chain. Chain traversal stops at
a zero-cost anchor or an already reserved prefix. There is one predecessor
per pixel and the reserved prefix is traversed at most once in a grow pass.
Unused spurs remain available to glyph fringe expansion.

The check models six sub-210 cases plus four separable controls and the
same accepted weak arm in both orientations. It independently labels a
downstream lobe, the complete protected arm, and an unused gray spur that
must be erased. Regressing sub-210 growth or omitting weak ownership fails
the checker. The crossed shadow fixture rotates the focus and the actual
three faint samples, so both orientations witness a real alternative route.

Before rendering any target, retain the full analysis crop of every
oversized ambiguous lobe. Skip a target whose write envelope intersects
that crop rather than reporting it completed and allowing a later manual
save to alter protected pixels. The envelopes conservatively cover the
flat fill (with raster margin), texture sample, and model destination
window. Independent Canvas fixtures test both orderings: an explicit
overlapping manual target is skipped alongside the refused lobe, the full
left crop is unchanged, and a distant glyph still cleans. Partial overlap
is intentionally deferred to manual review instead of clipping an erase
into partial success; a model with overlapping context may be deferred
even when its actual mask would be disjoint. Existing explicit brush and
Keep behavior, real imagery, and native Windows Canvas are not re-tested.
