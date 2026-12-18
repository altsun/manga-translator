# Formal verification: Vietnamese handwriting fonts

## Scope

This model checks the built-in font registry and its translation-direction
policy. It covers the five added handwriting/comic font choices (Pangolin,
Itim, Playpen Sans, Shantell Sans and Fuzzy Bubbles), hiding non-Vietnamese
built-ins when another language is translated into Vietnamese, the Google
Fonts declaration in `index.html`, the selector/load/normalization wiring in
`src/main.js`, local-font cmap filtering in `src/font-coverage.js`, and the
official upstream TTF/Google Fonts CSS coverage recorded in `coverage.json`.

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
| `directionPolicy` | `isForeignToVietnamese`, `selectableFontFamilies`, `fontFamilyForDirection` in `src/regions.js` | For every enumerated direction whose target is `vi` and whose source is nonempty and not `vi`, the selector exposes exactly the registry entries with `vietnamese === true`, never exposes `Comic Neue` or `system-ui`, replaces either incompatible built-in with `DEFAULT_FONT`, and preserves compatible and custom families. For every other or malformed direction, all built-ins remain selectable and every family is preserved. |
| `localGlyphCoverage` | `cmapCoversCodepoints`, `fontBytesSupportVietnamese`, `fontDataSupportsVietnamese` in `src/font-coverage.js`; `localFontNamesForDirection` and `loadLocalFonts` in `src/main.js` | For foreign-to-Vietnamese translation, every queried local FontData blob must cover printable ASCII, NBSP, every precomposed Vietnamese letter and `₫` before its family remains in `#localFontsList`. The parser checks Unicode cmap format 4 (delta and glyph-array branches), format 6 and format 12, treats glyph id zero as missing, unions Unicode subtables, ignores non-Unicode records, checks every face in TTC, inflates stored or deflated WOFF cmap tables, and fails closed for malformed/WOFF2 data or rejected FontData. Non-Vietnamese targets retain every local family. |
| `stylesheet` | Google Fonts `<link>` in `index.html` | Every non-system built-in family declares weight 400. Playpen Sans, Shantell Sans and Fuzzy Bubbles also declare weight 700; Pangolin and Itim declare their available 400 face. |
| `glyphCoverage` | `verification/fonts/coverage.json` | For all 8 required family/weight faces, all 239 oracle codepoints are mapped to a nonzero glyph id: printable ASCII, NBSP, the complete precomposed Vietnamese alphabet, the eight combining marks used by decomposed Vietnamese, and `₫` (U+20AB). |
| `loading` | `loadAppFonts`, `translationDirection`, `enforceTranslationFontPolicy`, local-font helpers and both selector templates in `src/main.js` | Fonts are discovered from `FONT_FAMILIES`, weights 400 and 700 are requested, and both requests pass `VIETNAMESE_FONT_PROBE` derived from the audited Vietnamese codepoint oracle so the browser fetches the Vietnamese subsets before the first Canvas render. Both global and per-region selectors use `selectableFontFamilies(translationDirection())`. Stored styles are normalized through `fontFamilyForDirection` on project load, snapshot restore and direction changes; the direction handler then re-renders both selectors, translated previews and the local-font suggestion list. |
| `liveUpstream` | Google Fonts CSS + official TTF files + `verifyRegistryLive` | The CSS still serves the recorded TTF URLs and digests, every TTF cmap still maps all 239 codepoints, and the browser CSS declares coverage for every required codepoint except the three documented NFD-only marks below. Every primary registry family/weight requested in `index.html` is also downloaded and passed through `fontBytesSupportVietnamese`; its actual Vietnamese coverage must equal the registry `vietnamese` flag. |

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

The directional-font oracle independently enumerates a 9 × 6 source/target
matrix (`""`, `vi`, `en`, `ja`, `zh`, `ko`, `und`, `auto`, `EN` crossed with
`""`, `vi`, `en`, `ja`, `und`, `VI`) plus nine single/malformed/uppercase
directions: 63 cases. Each case checks the target predicate, exact selectable
family list, 15 registry fallback decisions, and unaffected custom-font
passthrough (945 built-in fallback checks in total).

The local-font model checks the production cmap parser against synthetic tables
and independently computed glyph membership: 180 format-4 delta tables × 8
codepoints (1,440 checks), 522 format-4 glyph-array tables × 4 codepoints
(2,088), 150 format-6 arrays × 9 (1,350), 108 format-12 single groups × 9 (972)
and 77 two-group union tables × 9 (693), for 6,543 lookup checks. Eleven
container/API checks cover complete and incomplete SFNT, a TTC whose second
face matches, stored/deflated/incomplete WOFF, fail-closed WOFF2/truncation,
and accepted/rejected/missing FontData blobs.

The live browser-CSS oracle checks 236 of the 239 codepoints per face. Google's
browser subsets omit three NFD-only combining marks (U+0302 circumflex,
U+0306 breve and U+031B horn) from their `unicode-range`. Although the TTF
files map them, the browser delegates those marks to the next font in the
stack when it selects a subset by `unicode-range`; this model does not claim
those three marks as browser-CSS coverage of the new face.

Fourteen negative controls must be rejected: dropping Pangolin from the registry,
duplicating Itim, removing Playpen Sans from the stylesheet, clearing the `ỹ`
U+1EF9 coverage bit from Itim, exposing non-Vietnamese fonts, dropping a valid
Vietnamese font, preserving an incompatible selected family, and bypassing the
filter in one selector template, cmap/container oracles that accept or reject
everything, skipping `fontDataSupportsVietnamese` for a local font, and
preloading only the Latin subset. The live run also fails on any URL, byte
length, SHA-256 digest, cmap coverage bit, or browser-CSS coverage drift.

## Tool, version and result

- Tool: plain Node.js executable formal audit `verification/fonts/check.mjs`
  with Node.js `v26.13.0`.
- Method: bounded exhaustive directional-font and synthetic-cmap audit over
  explicit finite sets, an independently written TTF cmap parser, a browser-CSS
  range oracle, container/API boundary cases, and mutation-style negative
  controls.
- Offline result: PASS, 63 directional-font states, 945 directional fallback
  checks, 6,543 cmap-lookup checks, 11 container/API checks, 1,912 codepoint
  coverage checks, and 14/14 negative controls rejected.
- Live result: PASS, all 8 TTF faces matched their recorded SHA-256 digests and
  cmap coverage; Google Fonts CSS matched the required browser ranges; all 27
  face requests for registry families in `index.html` matched their declared
  Vietnamese-support flag (including the secondary `Be Vietnam Pro` 600 and
  `Noto Sans` 600 weights).
- Reproducible artifacts: `check.mjs`, `coverage.json`, this specification,
  `test/fonts.test.js`, and the `verify:formal` script in `package.json`.

## Assumptions and limits

- Vietnamese text typed or pasted in the standard NFC form is the primary
  requirement; NFD-only marks follow the stack fallback behavior described
  above.
- Directionality uses the app's `source-target` convention and treats `vi` as
  the Vietnamese language code. The model exhausts the stated finite matrix;
  custom/local font coverage cannot be inferred from its name, so custom
  stacks pass through unchanged until the user explicitly picks another font.
- Local-font filtering targets standard NFC Vietnamese: precomposed letters
  and `₫` must be present. It does not require NFD-only combining marks.
  Installed fonts wrapped as SFNT/TTC/WOFF are inspected; untrusted,
  unreadable or WOFF2 blobs fail closed and are hidden in Vietnamese mode.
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
