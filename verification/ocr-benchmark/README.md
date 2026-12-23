# Difficult-crop OCR benchmark (dev-only)

This experiment compares the existing **Tesseract.js 7.0.0** app default with
**PaddleOCR 3.8.0** on 12 synthetic hard crops. PaddleOCR and PaddlePaddle were
installed only in an isolated external virtual environment for this benchmark;
they are not added to `package.json`, shipped assets, or runtime code. The app
default stays Tesseract.

## Fixture set

`manifest.json` records 12 deterministic crops: English, Vietnamese and
Japanese × plain / low-contrast / 90°-rotated (Japanese uses vertical columns)
/ small. `generate_fixtures.py` generated the committed PNGs with Windows fonts;
they contain synthetic dialogue only, no private pages or credentials.

## Method

- Tesseract.js Node worker, raw crop, `psm=6`, per-language cache cleared before
  each language; `coldInitMs` includes traineddata download, `coldCacheBytes`
  is the downloaded cache size. Preprocessing from `ocrCanvas` was not applied
  (raw-crop run).
- PaddleOCR `PaddleOCR(lang=...)`, document orientation/unwarping/textline
  orientation disabled, `enable_mkldnn=False` (needed on this Windows/Paddle
  build), raw crop. Model cache was cleared before the cold run; `en` paid the
  shared 139.2 MB model download (14.6 s in the committed run), then `vi`/`ja` started from that
  downloaded shared model cache.
- CER = Levenshtein edits / reference characters on Unicode NFC, lowercase,
  whitespace-collapsed text. The 12 crops reuse three distinct phrases. Timing is wall time per crop (rounded ms); RSS is
  process resident-set samples (rounded MB, not isolated per worker).
- Environment: Windows 11 build 26300, Python 3.12.0, Node v24.22.3.
  Raw JSON: `results-tesseract.json`, `results-paddle.json`.

## Results

| Engine | Language | Mean CER | Mean crop time | Cold init | Downloaded/cache | Max RSS |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Tesseract.js | en | 0.5092 | 62 ms | 1065 ms | 5.2 MB | 107.3 MB |
| Tesseract.js | vi | 0.4167 | 75 ms | 457 ms | 1.7 MB | 111.1 MB |
| Tesseract.js | ja | 0.3333 | 54 ms | 577 ms | 3.0 MB | 135.2 MB |
| PaddleOCR | en | 0.1945 | 1016 ms | 14602 ms (cold download) | 139.2 MB shared | 488.8 MB |
| PaddleOCR | vi | 0.2833 | 1218 ms | 932 ms (warm shared models) | 139.2 MB shared | 652.4 MB |
| PaddleOCR | ja | 0.3611 | 1305 ms | 865 ms (warm shared models) | 139.2 MB shared | 799.5 MB |

The raw case JSON contains every predicted string, per-case CER and wall time.
On the nine horizontal crops Tesseract.js had mean CER 0, while PaddleOCR had
0.0333 (Vietnamese diacritic errors on plain/low-contrast/small). On the three
rotated/vertical crops both were poor: mean CER 1.679 for Tesseract.js and
1.019 for PaddleOCR, because textline orientation was disabled. PaddleOCR beat
Tesseract.js on mean CER for English and Vietnamese and lost narrowly for
Japanese, but its shared model cache is about 27× the English-only Tesseract
cache or 14× its combined three-language cache, with several hundred MB extra RSS and
about 16–24× the per-crop wall time here. This is not enough evidence to
replace the default: no correction-time or supported-device experiment was run.

**Decision: defer runtime adoption; keep Tesseract.js default.** Re-run this
benchmark on an editor-labelled real-page hard-crop set and a low-memory
supported device before changing the default.

## Reproduce

```sh
# App dependency only:
node verification/ocr-benchmark/tesseract_bench.mjs > verification/ocr-benchmark/results-tesseract.json

# Dev-only, outside app dependencies, e.g. in a separate approved venv:
python -m pip install paddlepaddle paddleocr pillow psutil
python verification/ocr-benchmark/paddle_benchmark.py --cold > verification/ocr-benchmark/results-paddle.json
```

`--cold` selects a new disposable PaddleX cache before importing PaddleOCR.
The real or configured model cache remains untouched. English starts with
empty storage, and Vietnamese and Japanese share the models fetched during
that run. Without `--cold`, Paddle uses its normal cache and does not clear
it; disk state can affect timing. Tesseract creates a fresh per-run child
inside `OCR_TESS_CACHE` (if set) or the system temp directory. It never clears
the parent. Temporary per-run storage is removed after success or a handled
failure. Existing benchmark receipts are historical and remain unchanged.

Run `npm run verify:ocr-cache-isolation` for the offline lifecycle check,
also included in `npm run verify:formal`. See [the verification receipt](CACHE-ISOLATION.md).

The generators were executed once to produce committed fixtures/results. Formal
CI runs the lifecycle harness with local OCR stubs, **not** the live benchmark
or generators. The benchmark scripts are not wired into the browser runtime.
