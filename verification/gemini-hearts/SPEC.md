# Gemini speech-balloon hearts

Risk: L2 (localized request and automatic text publication behavior). The
change preserves typed decorative hearts, not the original artwork pixels.

## Contract

- Preserve the existing crop and request key. Do not extend the crop into a
  separate decoration band: a heart outside the dialogue crop can remain in
  the original image and must not gain a duplicate typed glyph.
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

The bounded independent geometry oracle enumerates source rows and columns
in 50 crop cases with and without detected balloons. Positive witnesses
retain the dialogue and render an outlined heart under text; negative
witnesses reject external decoration reads, invented or misplaced
markers, and cross-key additions. The 25 independent expected-text cases
also check idempotence. A canvas spy executes the real crop caller and
rejects an added-strip mutant;
the request test executes the normal Gemini request/parsing path with a mock
response. The actual renderer's layout function is exercised with a local
text-measurement stub.

This verifies a scanner-free policy and app handling over the stated model,
not Gemini's live vision accuracy or browser font shape. An incorrect or
missing source transcription cannot be recovered by the output normalizer.
An already-compatible translation-memory hit does not make a new vision request.
No real provider call, private image, project archive, or credential is
needed. Glyphs handled here: ♡, ♥, ❤ and their presentation selectors.

### Follow-up: blank separators and delayed memory writes

The same executable checker enumerates 18 standalone-suffix cases with LF and
CRLF, whitespace-only separators, and distinct/repeated source hearts. Spoken
inline hearts stay on the existing fallback. For delayed manual TM commits it
runs the actual writer with 50 combinations of fixture decorations and active
versus obsolete project, using fixture indices as the independent oracle. The
positive witnesses cache matching decorators and plain edits; the deliberate
guard-removal control reproduces the rejected plain-to-heart cache write.
The edit itself is still retained and saved by the ordinary editor; only the
cache entry is filtered. The model tests the actual writer with doubles, not
browser timing or persistence machinery.
