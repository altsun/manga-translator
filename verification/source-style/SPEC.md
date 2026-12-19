# Formal verification: source-style inference and manual protection

## Scope

This model verifies deterministic extraction of lettering fill color, outline,
outline width and italic state from a readable source crop, and the rule that
automatic matching never overwrites a field the user edited manually.

It covers:

- `src/source-style.js` color quantization, outline-layer comparison, italic
  shear scoring, key normalization and style application;
- integration through `applyFontMatchToRegion` and `sourceMaskFromRgba` in
  `src/font-match.js`;
- manual-edit locks in the style controls and explicit interactive re-match in
  `src/main.js`;
- returning style even when no built-in font candidate is accepted in
  `src/font-match-browser.js`;
- persistence sanitization in `src/project.js`.

## Reproduce

```powershell
node --version
node verification/source-style/check.mjs
npm run verify:formal
node --test test/source-style.test.js test/font-match.test.js test/project-import.test.js
```

The checker is plain Node.js with no external solver and exits nonzero on any
failed invariant or mutation control.

## Explicit specification and implementation mapping

| Invariant | Artifact | Checked property |
| --- | --- | --- |
| `colorAndOutline` | `dominantColor`, `distanceLayers`, `inferOutline`, `inferSourceStyle` in `src/source-style.js`; `sourceMaskFromRgba` in `src/font-match.js` | Over the finite bright-fill, dark-fill, outline-width 1–4, outline-color, white-outline and textured-background matrices, the exact fill color and outline color are recovered, outline presence is exact, and visible outline width maps to `min(8, 2 × width)`. A neutral antialias ring is rejected as outline. The integrated source-mask route returns white fill, black outline and italic on the screenshot-like fixture. |
| `italic` | `projectionScore`, `detectItalic` | For nine synthetic bar-lettering shears from −0.25 to +0.25, the inferred italic flag is true exactly for right-leaning shear ≥ +0.15 and false for upright or left-leaning fixtures. |
| `manualProtection` | `normalizeManualStyleKeys`, `applySourceStyleToRegion` | For every subset of the five tracked fields (locked × changed × force = 32 × 32 × 2 = 2,048 states), automatic matching changes exactly the unlocked changed fields; forced interactive re-match changes all changed fields; manual key metadata is preserved; source text and translation are byte-identical; and no automatic overwrite survivor exists. |
| `fontMatchIntegration` | `applyFontMatchToRegion` | For accepted/rejected font pick × force × 32 lock subsets (128 states), font family/weight change only when accepted; unlocked style fields update and acquire detected ownership; locked fields remain; `styleMatchSource`, `fontMatchSource` and `custom` follow the specified publication rule. |
| `keyNormalization` | `normalizeManualStyleKeys` | All 64 subsets of five valid keys plus `bogus` normalize to the sorted unique valid subset; malformed non-array values normalize to an empty list. |
| `wiring` | `src/main.js`, `src/font-match-browser.js`, `src/project.js` | Five source-style controls mark their exact key as manual; global reset clears locks; preset application locks preset-owned style fields; automatic application defaults `forceStyle=false`; only the explicit button re-match path forces style, while automatic source-change matching passes `forceStyle:false`; readable crops return style even without an accepted font; shared archive normalization sanitizes manual locks and detected ownership. Removing the color-lock call is rejected. |

The white-halo fallback in `inferOutline` covers dark lettering printed with a
white border over screentone or artwork, where the surrounding tone itself is
white and the layer-contrast test cannot see an outline. The ring at glyph
distance 2 must be at least 80% near-white and fall by at least 25 percentage
points in rings 5–6; the outline width follows the consecutive white layers.
The source-mask ink-fraction ceiling admits dark screentone crops up to 50%
before the isolated-glyph pass rejects the border-connected background. Unit
regressions cover the screentone halo and the plain-white-paper negative
control.

## Method, tool and result

- Tool: `node verification/source-style/check.mjs` on Node.js `v26.13.0`.
- Method: bounded exhaustive synthetic-pixel matrices, exhaustive subset
  exploration over the five tracked style fields, and static wiring mutation
  checks.
- Result: **PASS** — 2,278 states total:
  - color/outline: 24 states, soft-edge negative control rejected;
  - italic: 9 states, left-leaning negative control rejected;
  - manual protection: 2,048 states, 0 automatic-overwrite survivors;
  - font-match integration: 128 states, 64 accepted-font states;
  - key normalization: 69 cases;
  - wiring: 12 bindings, 1 rejected wiring mutant.
- Main verification script: `verify:formal` in `package.json` includes this
  checker.
- Real-browser regression: `node verification/font-match/browser.mjs` on Chrome
  `159.0.8154.59` rendered italic white text with a black Canvas outline on a
  dark background and recovered `#ffffff`, `#000000`, outline enabled and
  italic enabled through the production source-mask path.

## Assumptions and limits

- Color inference assumes source lettering has a measurable contrast against
  its local crop and a dominant opaque fill tone. Compression gradients or
  semi-transparent glyphs may choose a nearby tone rather than one pixel's
  exact value.
- Outline detection is bounded to a six-pixel ring around retained glyph
  pixels. Heavy decorative outlines, very low-contrast outlines, or artwork
  immediately touching the glyph may be classified conservatively; the
  boolean presence/color/width mapping is verified over the stated finite
  matrices, not arbitrary raster art.
- Italic detection is a global vertical-stem shear score. It does not measure
  artistic font identity, calligraphic curvature, perspective or rotation;
  rotated regions remain ineligible through the existing font-match
  eligibility path.
- Manual protection verifies the five inference-owned fields only. Font
  family, weight, size, alignment and hiding/keep behavior retain their
  existing independent matcher rules.
- The checker proves the production integer/boolean policy and wiring over
  the bounded domains above; subjective visual similarity and browser Canvas
  rasterization remain outside the finite model and are exercised by unit
  tests and the Chrome regression above.
