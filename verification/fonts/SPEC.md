# Formal verification: Vietnamese handwriting fonts

## Scope

This model checks the five newly added built-in handwriting/comic font choices:
Pangolin, Itim, Playpen Sans, Shantell Sans and Fuzzy Bubbles. It covers the
selection registry in `src/regions.js`, the Google Fonts declaration in
`index.html`, the font-loading wiring in `src/main.js`, and the official
upstream TTF/Google Fonts CSS coverage recorded in `coverage.json`.

## Reproduce

```powershell
node --version
node verification/fonts/check.mjs
node verification/fonts/check.mjs --live
npm run verify:formal
```

The default command is offline and uses the reviewed `coverage.json` manifest.
`--live` re-downloads the stylesheet and all eight official TTF instances,
checks their SHA-256 digests, re-parses their cmap tables, and re-checks the
browser CSS unicode-ranges. `--generate` prints a fresh manifest to stdout for
manual review. Every command prints JSON with `"verdict": "PASS"` on success
and exits nonzero when an invariant or negative control fails.

## Explicit specification and implementation mapping

| Invariant | Production artifact | Checked property |
| --- | --- | --- |
| `registry` | `FONT_FAMILIES` in `src/regions.js` | Every required family occurs exactly once, has a descriptive label, leads its stack, retains the `Be Vietnam Pro` fallback and ends in generic `sans-serif`. All built-in labels/stacks are unique. |
| `stylesheet` | Google Fonts `<link>` in `index.html` | Every non-system built-in family declares weight 400. Playpen Sans, Shantell Sans and Fuzzy Bubbles also declare weight 700; Pangolin and Itim declare their available 400 face. |
| `glyphCoverage` | `verification/fonts/coverage.json` | For all 8 required family/weight faces, all 239 oracle codepoints are mapped to a nonzero glyph id: printable ASCII, NBSP, the complete precomposed Vietnamese alphabet, the eight combining marks used by decomposed Vietnamese, and `₫` (U+20AB). |
| `loading` | `loadAppFonts` and both selector templates in `src/main.js` | Fonts are discovered from `FONT_FAMILIES`, weights 400 and 700 are requested, and both global and per-region selectors are generated from the registry. |
| `liveUpstream` | Google Fonts CSS + official TTF files | The CSS still serves the recorded TTF URLs and digests, every TTF cmap still maps all 239 codepoints, and the browser CSS declares coverage for every required codepoint except the three documented NFD-only marks below. |

## Method and oracle

The independent oracle is `REQUIRED_CODEPOINTS` in `verification/fonts/check.mjs`.
It was constructed from the Vietnamese alphabet and Unicode, not from the font
files. The checker parses sfnt `cmap` formats 4 and 12 directly, excludes glyph
id zero (the missing-glyph sentinel), and audits every face × codepoint pair:

- 5 families;
- 8 family/weight faces;
- 239 codepoints per face;
- 1,912 exhaustive coverage checks;
- 6,559 mapped cmap entries across the eight official TTF instances.

The live browser-CSS oracle checks 236 of the 239 codepoints per face. Google's
browser subsets omit three NFD-only combining marks (U+0302 circumflex,
U+0306 breve and U+031B horn) from their `unicode-range`. Although the TTF
files map them, the browser delegates those marks to the next font in the
stack when it selects a subset by `unicode-range`; this model does not claim
those three marks as browser-CSS coverage of the new face.

Four negative controls must be rejected: dropping Pangolin from the registry,
duplicating Itim, removing Playpen Sans from the stylesheet, and clearing the
`ỹ` U+1EF9 coverage bit from Itim. The live run also fails on any URL, byte
length, SHA-256 digest, cmap coverage bit, or browser-CSS coverage drift.

## Tool, version and result

- Tool: plain Node.js executable formal audit `verification/fonts/check.mjs`
  with Node.js `v26.13.0`.
- Method: bounded exhaustive codepoint audit over explicit finite sets, an
  independently written TTF cmap parser, a browser-CSS range oracle, and
  mutation-style negative controls.
- Offline result: PASS, 1,912 coverage checks and 4/4 negative controls rejected.
- Live result: PASS, all 8 TTF faces matched their recorded SHA-256 digests and
  cmap coverage; Google Fonts CSS matched the required browser ranges.
- Reproducible artifacts: `check.mjs`, `coverage.json`, this specification,
  `test/fonts.test.js`, and the `verify:formal` script in `package.json`.

## Assumptions and limits

- Vietnamese text typed or pasted in the standard NFC form is the primary
  requirement; NFD-only marks follow the stack fallback behavior described
  above.
- The checker proves the primary face maps every required codepoint. It does
  not prove glyph beauty, stroke similarity to any particular original manga
  lettering, kerning, shaping, antialiasing, or Canvas rasterization. These are
  checked separately by visual/browser smoke inspection.
- Network availability and Google Fonts/CDN retention are environmental. When
  offline, the application falls back to system fonts through `sans-serif`;
  the checked font assets are fetched from Google Fonts at runtime.
- The SHA-256 manifest pins the exact upstream TTF files reviewed on
  2026-12-17. A future upstream version change intentionally fails `--live`
  until the manifest is reviewed and regenerated with `--generate`.
