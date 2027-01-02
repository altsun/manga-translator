# PR #144 key dialog sentence spacing — BEFORE/AFTER screenshot evidence

Paired screenshots for the `index.html` whitespace edit in PR #144, captured at
the exact reviewed base and PR head with the closed `verification/fixture-html.mjs`
projection in headless Chrome (CDP). Synthetic state only: no project, no image,
no API key, no network.

- BEFORE (PR base): `1ba73b5240c534c5c9653fe14a950b015a06b8c6`
  (tree `ea3b11fef028b572a8908c91e698b3677282ac86`)
- AFTER (PR head): `c8f4c14a899c44bd973bc34226a237d1c2de223b`
  (tree `fbbafa88b5bc0fe4f1b8c4a4f06eda4b53ca9aba`)

Viewport 1280x900 (deviceScaleFactor 2), light theme, browser
Chrome/159.0.8154.113. Locale is switched through the real `#uiLocale` select
(so `applyUiLocale` runs on the real markup); the dialog is opened through the
real `#btnKey` control. File hashes and the observed rendered paragraph text
are recorded in `screenshots/receipt.json`.

## What the evidence actually shows

| Locale | BEFORE rendered text (paragraph) | AFTER rendered text | PNG SHA-256 |
| --- | --- | --- | --- |
| en | `Get a free key at Google AI Studio (aistudio.google.com). The key is stored on this machine only. Gemini reads the text straight from the image and translates with context — no OCR needed.` | identical | `d55ee014…` (pair) |
| vi | `Lấy key miễn phí ở Google AI Studio (aistudio.google.com). Key chỉ lưu trong máy bạn. Gemini đọc chữ trực tiếp từ ảnh và dịch theo ngữ cảnh — không cần OCR.` | identical | `7811d1dd…` (pair) |

The BEFORE and AFTER PNGs are byte-identical for each locale. HTML collapses the
base markup's newline + indentation between the two `<span>` sentence groups to
a single space, so the earlier "…with context —no OCR needed." claim is not
reproducible in the browser; the rendered text already had the space before the
edit. The PR edit makes that separator explicit in the source (a single literal
space) so the rendered space no longer depends on whitespace collapsing.

There is therefore no visible UI delta to show: the pair is included to record
that (same revisions, same viewport, same locale, same synthetic state), not to
claim a visual change.

## Unit-test control for the whitespace boundary

`test/ui-locale.test.js` now captures the separator between the two sentence
groups and asserts it is exactly one space in the source:

- BEFORE source separator: `"\r\n        "` (newline + indentation) → test fails at base.
- AFTER source separator: `" "` → test passes at head.

```
node --test test/ui-locale.test.js test/ui-locale-regression.test.js
# 29 tests, 29 pass, 0 fail
```

## Reproduce the screenshots

```
git archive --format=zip --output=b.zip 1ba73b5240c534c5c9653fe14a950b015a06b8c6
git archive --format=zip --output=a.zip c8f4c14a899c44bd973bc34226a237d1c2de223b
# unpack both, then:
node verification/ui-locale-batch4-dialog/check-browser.mjs \
  --base-revision 1ba73b5240c534c5c9653fe14a950b015a06b8c6 \
  --after-revision c8f4c14a899c44bd973bc34226a237d1c2de223b \
  --base-tree PATH_TO_BASE_TREE --after-tree PATH_TO_AFTER_TREE --out-dir . \
  CHROME_BIN=... (optional; defaults to Chrome/Edge on Windows)
```

Files: `before-key-dialog-en-1280x900-en.png`,
`after-key-dialog-en-1280x900-en.png`, `before-key-dialog-vi-1280x900-vi.png`,
`after-key-dialog-vi-1280x900-vi.png`, `screenshots/receipt.json`.
