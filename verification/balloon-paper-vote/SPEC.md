# Flat-balloon cleanup: one ambiguous tip

A single one-pixel disagreement in compressed white paper used to divert an entire
speech balloon to model inpaint, which may leave faded source text. Readiness is
not permission to erase: only the pre-existing contour-aware glyph runs are painted.

**Property.** Normal paper selection and its global majority are unchanged. At
most one single-pixel run may miss the original close-swatch majority by one vote.
All inner donors must be light and opaque, at least nine must vote, and at least
four fifths must agree within eight levels of the observed near-white swatch.
The unmasked radius-four ring (disjoint from the original radius-three votes)
must see at least 12 opaque near-neutral paper donors, all within eight levels,
three quarters within four, and close support in both directions on both axes.
No valid ring, another such run, or stronger disagreement means no exception.
Neither the donor ring nor a bounding rectangle becomes writable.

**Bounded verification.** Run `node verification/balloon-paper-vote/check.mjs`
(or `npm run verify:formal`). It exhausts 11 observed paper levels × 6 outer-ring
scenes × 3 deficit settings × 2 ambiguity counts × 2 orientations. An independently
drawn clean bitmap and glyph geometry are the expected result. Sensitivity checks
reject the no-rescue, unconditional-rescue, and rectangle-write alternatives.
`python verification/reconstruct-cleanup/browser.py` exercises the complete Canvas
path with procedural clean artwork, checking byte parity, model calls and fallback.

**Limits.** This is an exhaustive finite fixture family, not proof for arbitrary
page composition. It does not widen text masks, invent missing texture, validate
LaMa's predictions or silently replace a saved clean layer. An explicit cleanup
rerun uses the original image; protected, genuinely textured or ambiguous fields
continue through the existing policy. No private project pixels are versioned.
