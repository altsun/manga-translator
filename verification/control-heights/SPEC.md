# Formal verification: uniform toolbar and chapter-bar control heights

This directory contains the executable specification and finite-state model for
the controls shown in the top toolbar and chapter bar. The production change
introduces one CSS design token, `--control-h`, and uses it to give every visible
standard control in those two rows the same outer height.

## Specification

For every state in the bounded model, every visible `button`, `select`, and
text `input` that is a descendant of `.toolbar` or `.chapterbar` must satisfy:

1. Its computed box sizing is `border-box`.
2. Its used outer height is exactly **32 CSS pixels**.
3. Its vertical padding plus borders leave a non-empty content box, so the
   declared height is feasible without collapse or clipping arithmetic.
4. A button has flex layout with `align-items: center` and
   `justify-content: center`.
5. Every direct Lucide SVG icon in a button is square, has an edge length in
   the compact `[15, 17]` CSS-pixel range, and fits inside the button content
   box.

The bounding state space is:

- **Viewports:** 1600, 1461, 1460, 1459, 1150, 1141, 1140, 1139, 981, 980,
  979, 861, 860, 859, 821, 820, 819, and 390 CSS pixels. These include every
  breakpoint in `src/style.css` and both sides of each boundary.
- **Themes:** light and dark.
- **Interaction flags:** all 16 combinations of hover, focus-visible, active,
  and disabled.
- **Controls:** all 18 production controls parsed from `index.html`
  (9 toolbar buttons, 2 toolbar selects, 1 toolbar text input, 1 chapter-bar
  select, and 5 chapter-bar buttons).

## Model and implementation mapping

`check.mjs` reads the production `index.html` and `src/style.css` directly. It
builds the toolbar/chapter-bar element trees, parses the stylesheet rules
including media queries, evaluates selector specificity/importance/source
order, resolves CSS custom properties, and applies the CSS box-model equations
to the winning declarations. It does not hard-code each control's height.

| Model component | Production input checked | Required property |
| --- | --- | --- |
| HTML parser | `<header class="toolbar">` and `<div class="chapterbar">` in `index.html` | Exactly 18 target controls are present and modeled. |
| Finite cascade | `src/style.css`, including `@media` and `:hover` / `:focus-visible` / `:active` / `:disabled` | Winning `height`, `box-sizing`, padding, borders, button flex alignment, and SVG dimensions match the specification in every bounded state. |
| Custom-property resolver | `:root`, `[data-theme="dark"]`, and `var(...)` references | `--control-h` resolves to a concrete 32px length in both themes. |
| Box-model checker | Computed declarations | Every visible target control has outer height 32px and a non-negative content height; buttons and icons meet the alignment and fit properties. |

The model is an exhaustive breadth-first/enumerative check over the finite
state product: **18 viewports × 2 themes × 16 interaction masks = 576 states**,
with **9,504 visible control checks** and **6,144 icon checks** on the current
production files. The checker also runs three negative controls (mutating the
shared height, removing the chapter-bar icon rule, and changing the global box
sizing) and requires each mutant to fail.

## Reproduce

```powershell
node --version
npm run verify:controls
```

Expected result: JSON with `"verdict": "PASS"`, `states: 576`,
`controlStates: 9504`, `iconStates: 6144`, and `rejectedMutants: 3`.

The engine-level bounded regression is optional because it needs a local
Chromium binary:

```powershell
$env:CHROME_NO_SANDBOX = "1"  # only in an isolated sandbox that cannot run Chromium's sandbox
$env:CHROME_BIN = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$env:MT_SCREENSHOT_PATH = "$env:TEMP\mt-control-heights.png"  # optional visual artifact
node verification/control-heights/browser.mjs
```

On the authoring machine this measured the real production stylesheet and
controls at widths 1600, 1150, 980, 860, 820, and 390 CSS pixels in light and
dark themes (152 visible control states): all measured outer heights were
32px, and all visible button flex/icon assertions passed (`Chrome/158.0.8127.108`).

## Assumptions and limits

- The finite CSS model covers the author stylesheet, not the browser UA
  stylesheet or browser-native widget painting. The separate Chromium run
  checks the actual engine behavior at the listed widths.
- The model proves specified/computed box geometry, not pixel-level text
  rendering, font loading, zoom/subpixel layout, or hover animation transforms
  outside the modeled height declarations.
- `display: none` controls (for example OCR controls while the optional Gemini
  provider is active, or compact controls hidden by responsive rules) are
  omitted from a given state's geometry requirement. The model still includes
  them whenever their computed visibility is not `none`.
- Deliberately square/compact visual controls outside these rows—such as
  color swatches, palette buttons, and the floating center-bar icon buttons—are
  outside this specification because they are not text/form controls in the
  toolbar and chapter bar.
- The pure Node checker is the formal artifact used by CI. The Chromium script
  is a supplemental engine regression and is not a substitute for the
  finite-state model.
