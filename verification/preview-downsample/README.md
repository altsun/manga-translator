# Preview-only downsample regression

The compare pane renders the translated page into a native-resolution canvas.
Presenting that canvas through CSS minification alias-maps manga screentone
into a checkerboard/moiré even when the page has no translated regions.

Run the browser regression against a local Chromium:

```powershell
$env:CHROME_BIN = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$env:CHROME_NO_SANDBOX = "1" # only in an isolated environment without a browser sandbox
node verification/preview-downsample/browser.mjs
```

The fixture builds a 2000×3000 synthetic high-frequency halftone screen, requests the
production `downsamplePreview()` result at 300×450 through both successive high-quality
bitmap halvings and the forced deterministic area-filter fallback, and compares real
screenshots of them with an `<img>` source minified by Chromium. The old
native-canvas-plus-CSS-scaling path is the negative control and must exhibit
significantly larger pixel error. No real manga, network, OCR, or model is used.

The deterministic fallback is checked without a browser by
`node --test test/preview-downsample.test.js` and by the bounded box-filter oracle in
`npm run verify:formal`.
