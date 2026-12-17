# Automatic translation visual checks

Run `node verification/translation-display/check.mjs` (Node 24; no network).
The screenshot is not a fixture and must not be committed.

- Terminal status: enumerate the key-present/missing and success/empty/error
  cases using the actual single-page action and stand-ins for the model and UI.
  The spinner must be off; only success is marked green. Restoring the original
  argument order must expose the spinner on success.
- Typography: enumerate 300 combinations of text, dimensions and preferred size
  with deterministic canvas metrics. Auto-fit may shrink, never grow past the
  preferred size, and cannot drop non-whitespace text. A successful fit has
  measured lines within the layout bounds. Shared size applies only to
  non-custom auto-fit regions. Manual and custom sizing controls remain.
- Geometry: record canvas calls for auto and manual text plus a preserved or
  unrestricted inpaint composite; the clip must precede the draw and must not
  leak to other regions. For detected dialogue in text-erasure mode the LaMa
  feather no longer writes outside its text mask. This is not a contour
  estimator: if the detector itself overlaps the real bubble outline, clipping
  to its mask does not recover the original border.

These bounded checks passed offline. Simulated metrics and canvas calls do not
prove real font rasterization, OCR, Gemini, or model output quality. Visual
comparison on synthetic dialogue in a browser is a separate acceptance step.

- Live overflow notice: enumerate 108 synthetic edit/geometry/font/auto-fit
  transitions using the actual notice updater and a stub inspector. Warnings
  appear and clear in place; the input object and cursor stay untouched, and
  repeated identical layouts cause no DOM write. Source wiring checks cover
  text input and debounced layout refresh without relying on a running browser.
  An updater that only shows warnings and never clears them is a negative
  control.

Run `npm test` for the separate `node:test` unit lane: named examples for
text sizing, word wrapping, geometry and exception cleanup. It requires no
third-party packages and does not replace the bounded verifier above.

- Shared-to-custom transition: 48 combinations of prior sizing mode, region
  size and shared cap preserve the computed layout during a color-only edit.
  The old flag-only transition is rejected. Inspector, opt-in and preset
  application use the same promotion path; an explicit preset size can still
  intentionally change the cap.

### Whole-word names and readable auto-fit hyphenation

Run `node verification/translation-display/check.mjs` and
`node --test test/translation-display.test.js`. The bounded checker enumerates
3,744 combinations of 2 × 2 letters, 2 existing hyphens, 6 × 6 segment lengths,
and 13 available widths. Ordinary and fixed-size wrapping keeps every
non-hyphenated word/name whole; an overwide compound may break only after its
existing hyphen, and neither half is split between letters even if it
overflows. An additional 576 cases check that a whole compound moves intact
when it fits a fresh line but not the occupied one. The checker also covers 55
fixed-size whole-name cases and 72 auto-fit layouts of the two phrases from
the reported screenshot across preferred sizes, widths and heights. Auto-fit
preserves an intact name while the selected size stays at or above 80% of the
original cap; below that ratio it may insert one balanced line-final `-`, and
removing inserted line-final hyphens recovers the original non-whitespace
text. Negative controls for arbitrary character splitting and splitting a
compound that fits a fresh line are both rejected. A recording canvas must
draw the exact same lines as the layout used by the preview. Unit tests cover
manual breaks, dialogue prefixes, combining accents, fixed-size overflow,
modest auto-fit shrinking, balanced auto-fit hyphenation and a romaji Japanese
name where a non-mora cut would fit at a larger font but `YATSU- / HASHI` is
chosen by shrinking to a valid mora boundary.

Limits: widths and glyph metrics are synthetic; the result does not assert
native browser font metrics, linguistic/dictionary syllabification, every
Unicode line-breaking rule, unspaced scripts beyond the existing CJK tokenizer,
or aesthetic quality after auto-fit. The exact 80% threshold and balanced
split policy are exhaustively checked separately by the formal line-wrapping
model, including all generated Hepburn-style mora sequences in its bounded
alphabet. All bounded checks passed.
