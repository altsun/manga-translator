# Manga Translator

[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-GitHub%20Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/altsun)

[Support this project on GitHub Sponsors](https://github.com/sponsors/altsun)

🇬🇧 English · [🇻🇳 Tiếng Việt](./README.vi.md)

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) and the [roadmap](ROADMAP.md).

A manga/comic translator that runs **entirely in your browser**: it detects speech bubbles / text boxes, runs OCR, erases the original text with AI (inpainting), translates, lets you typeset the translation, and exports images. Your images never leave your machine (unless you enable Gemini translation).

## Interface

![Manga Translator showing the original on the left, the Vietnamese translation on the right, and a list of text regions.](./docs/images/workspace-preview.webp)

## Features

- **Bubble & text detection** with the RT-DETR v2 model (ONNX, client-side).
- **OCR** (Tesseract.js) per region, with image preprocessing (grayscale + Otsu) for cleaner comic text.
- **AI text removal** via LaMa manga (inpainting), preserving line art / bubble borders.
- **Translation-pane eraser brush**: paint directly on either the original or translated pane; the stroke is mirrored on both panes and always applies to the page's original/clean raster.
- **Complete source-text cleanup**: analysis adds context around detected boxes so edge-clipped glyphs are not missed; AI uses glyph-following masks for dark-on-light text, light text with a dark outline on dark/textured artwork and dark lettering with a white halo over screentone, blends a one-pixel seam and borrows surrounding film grain back into the restored patch, falling back to a bounded full text box only when segmentation is unreliable.
- **Table-of-contents / multi-row pages**: standalone text detections that group a whole column are split into aligned rows with column alignment and consistent title typography, while trailing page numbers are preserved; Gemini receives isolated, opaque-keyed crop images in bounded batches and retries missing cells separately instead of leaving the page partially translated.
- **Translation**:
  - Offline & free (Transformers.js — opus-mt English↔Vietnamese).
  - Or **Gemini API** (reads the text and translates with context) — optional, needs an API key.
  - **Translation & address profile**: one structured profile per series with series/document-type style, character cards, speaker→listener and listener-group address rules, chapter-range relationship phases, and chapter context. Gemini also receives a full-page context image with every detected text region and page margin masked, while keeping one output per crop; numeric-only results preserve the original pixels instead of being painted over. It can draft from a prompt or current-chapter evidence; the user reviews and applies it. Affected old bubbles are only marked stale, manual translations stay untouched, and locked glossary/address violations require acknowledgement before image export.
- **Source-aware uppercase**: defaults on when the original is all uppercase and off when it contains lowercase, with a per-region manual override.
- **Compare frame** original | translated, zoom into a single region (double-click a box).
- **Per-page keep-original mode**: skip automation, leave text untouched and export the original page for covers or illustrations; existing regions and clean backgrounds remain stored if you switch it off later.
- **Page list** with natural sort and a status badge per page (not detected / untranslated / in progress / translated / kept original). Click a status badge to **filter** the list.
- **WebGPU acceleration** (on by default): run the detect/inpaint models on the **GPU (Metal)** — faster and cooler than WASM; automatically falls back to CPU when the browser lacks support (menu ⋯).
- **Quick text-style presets**: save a style (font, size, weight, color, alignment, outline, plus optional prefix/suffix characters) and apply it to a region in one click. The active preset is highlighted; click it again to revert to the project default style.
- **Undo / redo**.
- **Multiple projects and chapters**: each project is a manga (optionally linked to `manga-reader`) containing multiple chapters; the IndexedDB library migrates legacy projects automatically.
- **Import from manga-reader**: admin-only controls open the static translator through a short-lived one-time link; there is no public catalog API. Import a chapter, range, or whole manga, retry missing pages, and keep the old snapshot when a source chapter changes.
- **Manual images**: files, direct image URLs, or chapter-page extraction through Jina Reader (optional, off by default, key persistence unchanged). Manual pages go to a manual chapter and never mutate a reader chapter.
- **Auto-save project** (IndexedDB), import/export `.mtproj`, export PNG / ZIP.
- **Vietnamese-friendly fonts**, including comic/handwriting choices close to original lettering (Pangolin, Itim, Playpen Sans, Shantell Sans, Fuzzy Bubbles), plus **automatic source-style matching**: after OCR, the app compares ink masks and samples colors on-device to choose the closest family, weight, text color, outline and italic style for each region. A **project-wide default typography** is saved with the project and resolves every property in this order: manual edit > source-detected style > project default > app default. The inspector can restore the app defaults without clearing manual or detected overrides. Also includes light/dark theme and shared + per-region text styling.

### Editor shortcuts

The **⋯ → Phím tắt** (Shortcuts) menu lists the main editor controls. Use Ctrl
on Windows/Linux or Command on macOS for these shortcuts:

| Key | Action |
| --- | --- |
| `Ctrl/Command+Z` | Undo. |
| `Ctrl/Command+Shift+Z` or `Ctrl/Command+Y` | Redo. |
| `Ctrl/Command+0` | Fit the view to the available space. |
| `K` (or `Alt+K` while typing) | Toggle Keep on the selected region (preserve its original text and pixels instead of translating/erasing). |
| `Delete` or `Backspace` | Request deletion of the selected region; cleanup-review protections still apply. |

When an input, textarea, or select field has focus, the editor leaves
Undo/Redo, fit, and Delete/Backspace to the browser or field; Keep is the
exception when a region is selected and Alt is held. These document-level
shortcuts are disabled while a project is opening or the cleanup-review page
is active.

Two controls in the menu are pointer gestures, not keyboard shortcuts:
double-click a region without dragging to zoom into it, and hold Shift while
dragging its rotation handle to snap the angle to 15° increments.

### Preview resolution vs. PNG export

Compare-pane zoom controls the displayed size in CSS pixels; device pixel ratio (DPR) tells the browser how many screen pixels correspond to each CSS pixel. The translated pane uses a smaller preview raster when zoom × DPR is below 1, and never enlarges that raster beyond the native page dimensions.

For example, a synthetic 1000×2000 page at 25% zoom occupies 250×500 CSS pixels. At DPR 2 its preview raster is 500×1000 pixels. PNG export renders a separate native-resolution canvas (1000×2000 in this example), rather than exporting the downsampled preview. Zoom in to inspect text readability; viewport scale affects how the preview looks, not the export dimensions, and native resolution alone does not guarantee sharp or readable text in every export or browser.

See the [offline preview downsampling tests](./test/preview-downsample.test.js) for the size calculation and native-source preservation checks.

## Tech stack

- Vanilla JavaScript (ES Modules), Canvas 2D, no build step.
- **ONNX Runtime Web** (WASM, multi-threaded, proxy worker): RT-DETR (detect) + LaMa (inpaint).
- **Tesseract.js** (OCR), **Transformers.js** (offline translation), **JSZip**.
- Optional **Google Gemini API** (REST) and **Jina Reader** (chapter HTML extraction).

## Run locally

Development and build tooling require Node.js **24.x** (24.0.0 or later within v24; Node 25/26 are not yet supported). CI and the build configuration read the pin in `.node-version`. No Node.js installation is required to use the browser app.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm run serve
# open http://localhost:5173
```

The static server (`scripts/serve.mjs`) sets **COOP/COEP** headers to enable multi-threaded WASM (faster). On another server without those headers the tool still works, just slower.

## First run

- Models (detect ~11MB, inpaint ~60MB) are **downloaded once** and cached by the browser.
- Offline translation downloads the opus-mt model (~100MB) on first use.
- To use Gemini: get an API key at Google AI Studio → menu **⋯ → Translation source (Nguồn dịch cho nút “Dịch”) → Gemini** → paste the key (stored locally).

## Notes

- Direct image URLs are attempted first; `images.weserv.nl` is off by default and receives a URL only after explicit opt-in. Jina is also off by default and never auto-falls back to another service.
- Some sites using advanced Cloudflare, signed/expiring URLs, or complex JS galleries may not be extractable.
- Respect copyright: personal / study use only.

## Deploy this fork

See the [Cloudflare Pages setup](./docs/fork-hosting.md) for the manual release process.

## Hosting headers

Set the COOP/COEP headers to keep multi-threading, e.g. `firebase.json`:

```json
{
  "hosting": {
    "public": ".",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "headers": [
      {
        "source": "**",
        "headers": [
          { "key": "Cross-Origin-Opener-Policy", "value": "same-origin" },
          { "key": "Cross-Origin-Embedder-Policy", "value": "require-corp" }
        ]
      }
    ]
  }
}
```

## Formal verification

```bash
npm run verify:formal
```

The finite-state checker covers concurrent project revisions, reader/manual chapter isolation, resumable page fills, fatal-stop behavior, image retry/proxy policy, the preview-only high-quality downsample pipeline, source-aware uppercase defaults, per-page keep-original policy, eraser mapping between the two panes and original-raster targeting, analysis/fallback cleanup routing, adaptive light-on-dark masks, native-resolution feathered compositing with source grain restoration, color/outline/italic inference with manual-edit protection, multi-row detection splitting, Gemini batching/retry completion, and translation-profile rule priority, chapter scope, locked-rule warnings, and manual-edit protection. Specification, code mapping, assumptions, and limits are in `verification/formal/SPEC.md`, `verification/inpaint-texture/SPEC.md`, `verification/source-style/SPEC.md` and `verification/formal/translation-profile.md`; the PASS result does not model Chromium pixel/GPU/IndexedDB internals.

Toolbar and chapter-bar control sizes have a separate finite-state CSS cascade/box-model check:

```bash
npm run verify:controls
```

It checks every visible button, select, and text input in those rows across bounded viewport, theme, and interaction states. Specification, model assumptions, and the optional Chromium regression are in `verification/control-heights/SPEC.md`.

## Contributors to this fork

Thanks to contributors whose pull requests have been merged into `fork-main`:

- [@jinshanshan1237](https://github.com/jinshanshan1237) — documentation on preview quality and native PNG export ([#98](https://github.com/altsun/manga-translator/pull/98)).
- [@YousufJumani](https://github.com/YousufJumani) — English and Vietnamese editor shortcut documentation and Greek/Cyrillic automatic uppercase tests ([#101](https://github.com/altsun/manga-translator/pull/101), [#107](https://github.com/altsun/manga-translator/pull/107)).

<!-- agent-ops:contributors:acknowledged-ids=203031792,343280189 -->
<!-- agent-ops:contributors:start -->
- [@ziYou-cc](https://github.com/ziYou-cc) ([#117](https://github.com/altsun/manga-translator/pull/117)) <!-- contributor-id:225318095 -->
<!-- agent-ops:contributors:end -->

## License

MIT — see [LICENSE](./LICENSE).
