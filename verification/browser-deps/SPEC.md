# Browser dependency loading

## Properties and method

- The app opens without requesting ONNX Runtime Web, Tesseract, the OCR worker
  or JSZip. Lucide and Google Fonts retain their existing startup behavior.
- An action starts at most one transport per missing library for concurrent
  callers. The same API object is delivered to every successful caller.
  Network failures and a missing browser global reject, and later actions
  retry. Existing browser globals do not trigger redundant fetches.
- Production staging copies only the pinned local JSZip and Tesseract
  entrypoints, the Tesseract worker, and corresponding license notices.
  Version drift or missing/invalid entrypoints stops the build without
  replacing a previously published static directory. Existing COOP/COEP
  headers remain identical. The ONNX launcher and WASM still use the same
  versioned CDN on demand; downloadable models/dictionaries stay separate.

Run **npm run verify:formal** (independent 3-epoch request-batch oracle;
2,000 traces and 4 defect mutations copied from the implementation) and
**npm run verify:pages** (64 file admission states, atomic refresh and 7
negative controls, 12 entry-identity states, 5 CLI cases and 1 guard mutation).
Source wiring and lock checks are included, not inferred from fixture timing.

## Chromium acceptance

From a checkout of this revision, with Python Playwright and Chromium installed:

    python verification/browser-deps/benchmark.py /path/to/exact-baseline . --runs 9

Set CHROMIUM_PATH to a Chrome/Chromium binary when necessary. The fixture seeds
the app with a generated 80x100 image in a fresh browser context; it does not
read real projects or call Gemini. Both variants get identical delayed stubs
for the three library entrypoints and Lucide. It observes the real editor
boot and OCR button/status transition rather than summing individual
download timings. An expected extra delay at first OCR is disclosed alongside
the faster cold editor; neither figure measures live CDN latency, real OCR
worker/inference speed, device effects, fonts, or network caching. On a test
Windows build, run **npm ci --ignore-scripts --no-audit --no-fund** before
**npm run build** and check that the real JSZip and Tesseract assets and licenses
are present and no large model artifacts are staged.

## Results on a Windows Chrome test environment

Measured 9 alternating fresh contexts per variant on the same synthetic UI
path (baseline 6b11cfdd, candidate staged output):

| Median, ms | Baseline | Lazy candidate |
| --- | ---: | ---: |
| App opened and image ready | 424.8 | 304.0 |
| Click OCR to completed status | 113.2 | 308.5 |

The controlled fixture deliberately imposes the same 180ms Tesseract launcher
delay, so deferring it improves startup but can move latency onto the first
action. Startup library requests fell from four to one in every replay.

A separate real-asset localhost run used 6 fresh contexts per variant, public
library/worker/WASM assets and a synthetic English SAMPLE canvas. Chromium
recognized it 12/12 times with no failed requests. Median app-ready was
967.5 -> 928ms; first OCR was 1695 -> 1629ms. The overlapping startup ranges
(612-1367ms vs. 770-1125ms) do not establish a general speed improvement.
At the checked versions, the three deferred entrypoint responses were 59,838
compressed bytes in total; Lucide, model and font costs are separate.

Windows npm ci and the production staging command reproduced the approved
artifact set. A Chrome smoke used actual staged JSZip to round-trip a
synthetic text file; two simultaneous callers fetched one script. The real
JSZip/Tesseract entrypoints were not required for startup. These checks do
not measure detector or LaMa inference, phone performance, or live deployment.

The host's automatic npm install is constrained by the repo's `.npmrc`
(ignore-scripts); explicit local and CI installs also request this. Run
`node verification/translation-placement/check-export-failure.mjs` for the
archive render failures and four stale cases at the newly introduced library
load await, including the rejected missing-guard mutant.
