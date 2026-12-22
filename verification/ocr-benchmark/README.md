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
  shared 139.2 MB model download (15.8 s), then `vi`/`ja` started from that
  downloaded shared model cache.
- CER = Levenshtein edits / reference characters on Unicode NFC, lowercase,
  whitespace-collapsed text. Timing is wall time per crop (rounded ms); RSS is
  process resident-set samples (rounded MB, not isolated per worker).
- Environment: Windows 11 build 26300, Python 3.12.0, Node v24.22.3.
  Raw JSON: `results-tesseract.json`, `results-paddle.json`.

## Results

| Engine | Language | Mean CER | Mean crop time | Cold init | Downloaded/cache | Max RSS |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Tesseract.js | en | 0.5092 | 62 ms | 1065 ms | 5.2 MB | 107.3 MB |
| Tesseract.js | vi | 0.4167 | 75 ms | 457 ms | 1.7 MB | 111.1 MB |
| Tesseract.js | ja | 0.3333 | 54 ms | 577 ms | 3.0 MB | 135.2 MB |
| PaddleOCR | en | 0.1945 | 881 ms | 15774 ms (cold download) | 139.2 MB shared | 468.7 MB |
| PaddleOCR | vi | 0.2833 | 1081 ms | 894 ms (warm shared models) | 139.2 MB shared | 624.9 MB |
| PaddleOCR | ja | 0.3611 | 1251 ms | 829 ms (warm shared models) | 139.2 MB shared | 799.1 MB |

The raw case JSON contains every predicted string, per-case CER and wall time.
On the nine horizontal crops Tesseract.js had mean CER 0, while PaddleOCR had
0.0333 (Vietnamese diacritic errors on plain/low-contrast/small). On the three
rotated/vertical crops both were poor: mean CER 1.679 for Tesseract.js and
1.019 for PaddleOCR, because textline orientation was disabled. PaddleOCR beat
Tesseract.js on mean CER for English and Vietnamese and lost narrowly for
Japanese, but it needs ~27× the model bytes, several hundred MB extra RSS and
about 12–23× the per-crop wall time here. This is not enough evidence to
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
python verification/ocr-benchmark/paddle_benchmark.py > verification/ocr-benchmark/results-paddle.json
```

The generators were executed once to produce committed fixtures/results; the
benchmark scripts are not wired into browser runtime or `verify:formal`.
