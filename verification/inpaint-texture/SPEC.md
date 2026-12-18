# Formal verification: native inpaint grain and feather compositing

## Scope

This model verifies the native-resolution post-processing layer between the
fixed 512×512 LaMa output and the original page:

- projecting sparse cleanup runs into the native inpaint window;
- building a bounded one-pixel outer feather;
- borrowing high-frequency grain from unmasked background near the erased text;
- compositing modeled pixels without touching unrelated source pixels;
- production wiring in `src/inpaint.js`.

## Reproduce

```powershell
node --version
node -e "import('./verification/formal/check-inpaint-texture.mjs').then(m => console.log(m.verifyInpaintTexturePolicy()))"
npm run verify:formal
node --test test/inpaint-texture.test.js test/ink-mask.test.js
```

The finite checker is plain Node.js, has no external dependencies, and throws
on any violated invariant or wiring mutation.

## Explicit specification and implementation mapping

| Invariant | Artifact | Checked property |
| --- | --- | --- |
| `projection` | `runsWindowMask` in `src/inpaint-texture.js` | Over 1,920 combinations of window origin, run position and run length, each crop-relative run selects exactly the corresponding native window pixels after clipping; off-window rows and columns never leak into the mask. |
| `feather` | `featherAlpha` | Over all 512 subsets of a 3×3 mask and radii 0, 1 and 2, pixels inside the mask have alpha 255, outside pixels have alpha `round(255 × (radius + 1 − distance) / (radius + 1))` for Chebyshev distance ≤ radius, and alpha 0 beyond; 1,536 states. |
| `composite` | `compositeFeathered` | For all 512 masks × 3 feather radii, modeled pixels are copied byte-exactly inside the mask, original pixels are byte-exact outside the feather, and every partial-ring channel is the exact weighted integer blend; 1,536 states and 18,294 partial-blend witnesses. |
| `grain` | `restoreInpaintGrain` | For all 511 nonempty central 3×3 masks on a 17×13 textured fixture, non-mask pixels stay byte-identical, alpha is preserved, and every channel delta is bounded by `maxResidual` (16): 1,023 states and 6,816 nonzero bounded deltas. For each mask, contaminating the entire masked domain plus a three-pixel guard leaves the output byte-identical, proving those pixels and their 3×3 neighborhoods never enter grain sampling. A uniform background produces zero grain. |
| `sequential tiles` | `compositeFeathered` | 4,050 finite placements, masks and orders agree with a page-coordinate oracle; a stale-source overwrite differs in 2,344 cases. |
| `wiring` | `src/inpaint.js` | The production tile importer uses `runsWindowMask`, calls `restoreInpaintGrain` before `compositeFeathered(..., { feather: 1 })`, writes the result back to the native tile, and `blendInpaintRegion` bypasses the exact rectangle clip for sparse runs. Seven bindings include reading the accumulated page for compositing. Resetting this base to the original raster, dropping grain, changing the feather, or restoring the rectangle clip fails the audit. |

## Tool and result

- Tool: Node.js `v26.13.0`, executable checker
  `verification/formal/check-inpaint-texture.mjs`, imported by
  `verification/formal/check-workspace.mjs` and therefore run by
  `npm run verify:formal`.
- Result: **PASS** — 10,065 states:
  - projection: 1,920;
  - feather: 1,536;
  - composite: 1,536, with 18,294 partial blends;
  - grain: 1,023, with 6,816 bounded nonzero deltas;
  - sequential tiles: 4,050, with 2,344 stale-source witnesses;
  - wiring: 7 bindings and 7 total negative controls.
- Real-crop proxy evidence: on the user's 546×44 original pane, the four-pixel
  outline mask covers 9,462 / 24,024 = 39.4% of the pane, covers every bright
  glyph pixel, and leaves only 36 dark residual pixels; the native grain proxy
  shifts the masked-region mean by only 0.089 gray levels.
- Offline real-Canvas regression: `verification/ink-mask/cleanup-browser.html`
  ran in headless Chromium with a stubbed LaMa session and passed all eight
  fixtures. The new dark textured outlined-lettering fixture reported
  `residual 0/300`, `outside edits 0`, `grain 339`, and exactly one model call,
  proving the native capture, grain restoration, feather, write-back and full
  tile draw execute without falling back or clipping to a rectangle.

## Assumptions and limits

- High-frequency grain is represented by the residual of an opaque native
  pixel against its 3×3 box mean. The model samples real residuals from clean
  surrounding columns and clamps each delivered channel to ±16.
- Grain restoration reproduces texture statistics and prevents smooth
  mask-shaped halos; it cannot reconstruct the exact original random grain or
  artwork/panel lines hidden completely under erased glyphs.
- The one-pixel feather blends LaMa output into the original clean background.
  It does not correct low-frequency color or structural mistakes made by LaMa
  inside the mask.
- The model proves the pure compositing/grain policy and its production wiring
  over the bounded domains above. ONNX inference quality, Canvas capture and
  subjective visual fidelity remain outside the finite proof and are checked
  separately by unit tests, real-browser checks and manual inspection.


### Overlapping-window regression

The production window upload uses the accumulated output as the composition
base. For a later sparse region, pixels outside its one-pixel feather must
retain any earlier cleanup rather than being restored from the source image.
Grain still samples the untouched original.

Run the bounded checker with `npm run verify:formal`. For the browser control,
serve this checkout locally and open
`/verification/ink-mask/cleanup-browser.html` in Chromium. The page replaces
the model with an opaque white-tile double and disables network access.
Playwright on Windows Chrome 159 reported zero residual glyph pixels and
zero protected-pixel edits in both region orders. Changing the compositor
base back to `original` restored all 30 pixels of the first synthetic glyph
in the forward order, so the old behavior fails the same test.

This checks real Canvas tile copying and the modeled composition contract,
not LaMa model quality, GPU inference, or regeneration of a saved project.
Previously saved backgrounds are left untouched; a user must explicitly
redo cleanup from the original image on a copy before assessing those pages.
