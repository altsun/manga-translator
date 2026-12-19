# Gemini speech-balloon hearts

Risk: L2 (localized request and automatic text publication behavior). The
change preserves typed decorative hearts, not the original artwork pixels.

## Contract

- Keep the existing crop and request key unchanged. Where a detected balloon
  encloses the crop's text rectangle, the optional band below it uses the same
  horizontal span, no more than 44 source pixels or 40% of text height,
  and stops inside the balloon, image, and any neighboring detected text
  rectangle. The blue divider tells Gemini to read hearts, not neighboring
  words or numbers, from that added band.
- In a fresh Gemini response, a trailing heart-only source line is canonically
  repeated under the translation only within its own matched crop. The source
  transcription is the authority for count, line order, and supported glyph
  variants. Trim duplicate or misplaced returned glyphs before reapplying the
  suffix; a source without a supported glyph does not add one. A region that
  transcribes as only hearts preserves its source pixels instead of painting
  a fabricated translation. Mixed inline/trailing layouts are left to Gemini,
  and existing manual and translation-memory results are not rewritten.
  A Gemini memory match must agree on heart marks, and an older OCR-only
  source cannot cache a newly observed heart under a plain-text key.

## Reproduce offline

    node verification/gemini-hearts/check.mjs
    node --test test/gemini-request.test.js test/gemini-batch.test.js

The bounded independent geometry oracle enumerates row/pixel membership with
fixed test-box sizes and 2,400 combinations of page and balloon bounds,
neighbor positions and adjacency. Positive witnesses allow rows and render
an outlined heart under text; negative witnesses reject invalid ownership,
neighbor borrowing, invented or misplaced markers, and cross-key additions.
The 25 independent expected-text cases also check idempotence. A canvas
spy executes the real crop caller and rejects a neighbor-ignoring mutant;
the request test executes the normal Gemini request/parsing path with a mock
response. The actual renderer's layout function is exercised with a local
text-measurement stub.

This verifies a scanner-free policy and app handling over the stated model,
not Gemini's live vision accuracy or browser font shape. An incorrect or
missing source transcription cannot be recovered by the output normalizer.
An already-compatible translation-memory hit does not make a new vision request.
No real provider call, private image, project archive, or credential is
needed. Glyphs handled here: ♡, ♥, ❤ and their presentation selectors.
