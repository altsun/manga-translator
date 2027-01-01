# Google Cloud OCR/NMT: synthetic benchmark archive, 2027-01-01

Scope: one historical, owner-approved pilot; 12 synthetic images, six unique
dialogues (JA/KO/ZH), no real manga. No production integration, release or deployment.

## Evidence and method

- The 12 PNGs preserve original bytes (93,783 total); corpus.json preserves
  all ground truth, labels and hashes, with CRLF converted to LF. Original corpus SHA-256 b0e06614d2565d0aa41704acb0ee61d12cba07104ea8afa9a3d048ec0ca241ba.
  Archived LF corpus SHA-256 a1ec559f8a761ba3dd217f0af4c06fe7486a9580f9bf18ce24b146c78bd0e57c.
  PNG chunk census: IHDR, sRGB, gAMA, pHYs, IDAT, IEND only, no text or EXIF.
- observations.json extracts the actual observed text and minimal call metadata.
  Account/project identifiers, billing details, local paths and raw response
  envelopes are excluded. Original receipt SHA-256
  c944793e66c3e8db730e371dda580ae7498a5658c5f514f823ba9cfcef691ed2
  retained for provenance; raw receipt not included. Local archive integrity is
  not a provider attestation.
- Recorded execution: 11:39:09.6770643?11:39:14.7345934 UTC.
  Cloud Vision batch: 12 images, HTTP 200, 1830 ms. Cloud Translation
  Advanced general/nmt: JA/KO/ZH batches, 447/377/389 ms, all HTTP 200,
  six original source texts, no retry recorded. NMT is not a measured
  end-to-end OCR-to-translation pipeline.

## Results

CER = total Levenshtein edits divided by total normalized reference Unicode
code points. NFC normalization, remove all Unicode whitespace; retain
punctuation. Separate letters/numbers comparison retains Unicode categories
L and N, case-sensitive.

| Scope | Edits / reference code points | CER |
|---|---:|---:|
| Overall | 9 / 170 | 5.29% |
| Japanese | 5 / 64 | 7.81% |
| Korean | 0 / 58 | 0.00% |
| Chinese | 4 / 48 | 8.33% |
| Clean | 4 / 85 | 4.71% |
| Stress | 5 / 85 | 5.88% |
| Horizontal | 4 / 114 | 3.51% |
| Vertical | 5 / 56 | 8.93% |

12/12 letters/numbers comparisons exact, not punctuation or general OCR accuracy.

Manual observations cover six source-text translations, not a statistical score.
Intended anchors and Vietnamese references are in corpus.json; actual outputs
and manual notes are in observations.json. JA1 and ZH1 were judged natural and
faithful. JA2 adds "our"; KO1 loses explicit "come"; KO2 adds "to you";
ZH2 adds "our", "again" and unsupported "afternoon". These subjective notes
do not establish generalized NMT accuracy. No BLEU, COMET or real-manga claim.

## Reproduce offline

From repository root, Python 3.12+ standard library:

    python verification/gcp-ocr-nmt-benchmark/verify.py
    python -O verification/gcp-ocr-nmt-benchmark/verify.py

L1 application behavior (isolated documentation/verification), enhanced
integrity checks. Exact hashes bind original PNGs, corpus and sanitized
observations. Exact ID/variant census rejects missing/duplicates and checks
language, layout, paired reference, dimensions, call status and literal counts.
Independent edit-alignment recursion exhausts all 225 pairs of words of length
0..3 over {a,!}, without reusing the implementation's DP table. FP/FN count
over-/under-estimated edit distance in those bounded pairs only. Fixed
known-answer row/group literals are transcribed from the original report.
Shared assumptions: Unicode normalization and original reference labels.
Four literal NFC/punctuation/LN checks, nine reason-specific invalid record
controls and three actual replaced-function scorer mutations run through the
verification entry. The valid full archive demonstrates non-vacuity. This is
bounded archived computation verification, not proof of provider behavior,
general Unicode coverage, or future output integrity.

Windows Python 3.12 normal and optimized: PASS (225 pairs, FP/FN=0/0,
4 literal controls, 9 invalid controls, 3/3 scorer mutations killed).
Linux local: NOT RUN, WSL disk unavailable (ERROR_FILE_NOT_FOUND);
no retry or installation. Application regression, UI screenshots, provider
repeat test, real manga, release and deployment: NOT APPLICABLE or NOT RUN
for this isolated offline archive (no application, dependency or workflow changes).
