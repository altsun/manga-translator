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
- **Controls:** all 19 production controls parsed from `index.html`
  (9 toolbar buttons, 3 toolbar selects — including the UI language selector
  `#uiLocale` — 1 toolbar text input, 1 chapter-bar select, and 5 chapter-bar
  buttons).

## Model and implementation mapping

`check.mjs` reads the production `index.html` and `src/style.css` directly. It
builds the toolbar/chapter-bar element trees, parses the stylesheet rules
including media queries, evaluates selector specificity/importance/source
order, resolves CSS custom properties, and applies the CSS box-model equations
to the winning declarations. It does not hard-code each control's height.

| Model component | Production input checked | Required property |
| --- | --- | --- |
| HTML parser | `<header class="toolbar">` and `<div class="chapterbar">` in `index.html` | Exactly 19 target controls are present and modeled. |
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

## Responsive dock and editor rows

Run `npm run verify:controls` (Node 20+). The second checker, `layout.mjs`,
models the active axis of a scrollable dock. Inputs include the production
tool count, collapse button, separators, CSS button extents, available-space
caps, nonshrinking children and scroll constraints. The oracle is geometric:
to expose [a,b] in a visible span V there must be a legal scroll offset
in [b−V,a]. It does not run the app's scrolling logic.

The finite state product is all integral horizontal spans 320–1920 and
vertical spans 104–1080 CSS px, start/center/end anchors, collapsed/expanded
states and a 0/10/16 px clearance budget: **46,404 states**. Each dock must
stay at least 8 px inside its pane; ordinary tools must retain at least 30 px
and the toggle 22 px; each button must admit a fully visible position.
Local result: PASS, including the 320 px positive witness. Three independent
mutations are rejected for the intended reasons: removing the inset, shrinking
a button to 14 px and leaving too little room for one tool.

The reachability model assumes the dock can scroll in its active direction.
The checker requires explicit `overflow-x: auto` in the horizontal mobile
and desktop dock rules (desktop top and bottom share one rule). Two additional
negative controls set each rule to `overflow-x: hidden` in isolation and must
fail with that mode's scroll error. This ties the horizontal reachability
assumption to both rules; it is not a full CSS cascade or browser scroll test.
Result: PASS for both unmodified rules and all five dock mutation controls.
An independent fixture mutation of each original stylesheet declaration also
confirmed that the previous verifier accepted both defects and the updated
verifier rejected each one with the expected mode-specific error.

This is an interval abstraction, not a browser engine. Spacing and end slack
are modeled, not measured: 18 px outer allowance, 5/6 px gaps and a grouped
reserve for dividers, checkbox and tool-group decoration. It does not prove
text or checkbox fit, cross-axis behavior, browser cascade, clipping from
unrelated overlays, touch behavior or visual appearance. The original
height model does not interpret container queries; they do not override
the modeled toolbar or chapter control heights.

Separate runtime oracle: `node verification/region-guides/browser.mjs`
with Chromium on PATH or `CHROME_BIN` set. Its existing isolated app fixture
checks 1150 and 390 px layouts, actual DOM bounds, centered zoom, brush entry,
paired canvases and exit. No downloaded model, account or real project is
required. A browser startup failure is **NOT RUN**, not a passing control.
