# PR #144 key dialog sentence spacing — BEFORE/AFTER screenshot evidence

Paired screenshots for the `index.html` whitespace edit in PR #144, captured at
the exact reviewed base and the AFTER source revision with the closed
`verification/fixture-html.mjs` projection in headless Chrome (CDP). Synthetic
state only: no project, no image, no API key, no network.

- BEFORE (PR base): `1ba73b5240c534c5c9653fe14a950b015a06b8c6`
  (tree `ea3b11fef028b572a8908c91e698b3677282ac86`)
- AFTER (source revision captured for this evidence):
  `ea919b29ac2111b8f0b5759c7a86057a98bc51f4`
  (tree `48beeb6e6063449e258ff48608d59d8f9723572a`)

The evidence-only commit added on top of the AFTER revision contains only the
generated screenshots, `screenshots/receipt.json` and documentation. It does
not change `src/`, `test/`, `index.html` or
`verification/ui-locale-batch4-dialog/check-browser.mjs`, so the final PR HEAD
renders from the same application source captured here. Verify with:

```
git diff ea919b29ac2111b8f0b5759c7a86057a98bc51f4..HEAD -- src test index.html verification/ui-locale-batch4-dialog/check-browser.mjs
# empty
```

Viewport 1280x900 (deviceScaleFactor 2), light theme, browser
Chrome/159.0.8154.113. The harness waits until the app's click handler is wired,
opens the dialog through the real `#btnKey` control, asserts the dialog is
visible, switches locale through the real `#uiLocale` select and confirms the
dialog title text matches that locale's catalog. Receipt rows record
`dialogVisible` / `dialogVisibleConfirmed` / `dialogTitle` / `readyState` for
each capture (all true/complete for both locales on both sides).

## What the evidence actually shows

| Locale | BEFORE rendered paragraph text | AFTER rendered paragraph text | PNG SHA-256 (both sides) |
| --- | --- | --- | --- |
| en | `Get a free key at Google AI Studio (aistudio.google.com). The key is stored on this machine only. Gemini reads the text straight from the image and translates with context — no OCR needed.` | identical | `d55ee01464946b287d01b8afd9fb34044dcd6a613b7313c8b24d85c4fb053daf` |
| vi | `Lấy key miễn phí ở Google AI Studio (aistudio.google.com). Key chỉ lưu trong máy bạn. Gemini đọc chữ trực tiếp từ ảnh và dịch theo ngữ cảnh — không cần OCR.` | identical | `cbbfba52fdc8f7e81712c6025dd919935fd6673d487325030ee0de360cf9a5e8` |

The BEFORE and AFTER PNGs are byte-identical for each locale (same SHA-256).
HTML collapses the base markup's newline + indentation between the two
`<span>` sentence groups to a single space, so the earlier "…with context —no
OCR needed." claim is not reproducible in the browser; the rendered text already
had the space before the edit. The PR edit makes that separator explicit in the
source (one literal space), so the rendered space no longer depends on
whitespace collapsing.

There is therefore no visible UI delta to show: the pair records that (same
revisions, viewport, locale, synthetic state), not a visual change.

## Unit-test control for the whitespace boundary

`test/ui-locale.test.js` captures the separator between the two sentence groups
and asserts it is exactly one space in the source:

- BEFORE source separator: `"\r\n        "` (newline + indentation) → test fails at base.
- AFTER source separator: `" "` → test passes at head.

```
node --test test/ui-locale.test.js test/ui-locale-regression.test.js
# 29 tests, 29 pass, 0 fail
```

## Reproduce the screenshots

```
git archive --format=zip --output=b.zip 1ba73b5240c534c5c9653fe14a950b015a06b8c6
git archive --format=zip --output=a.zip ea919b29ac2111b8f0b5759c7a86057a98bc51f4
# unpack both, then:
node verification/ui-locale-batch4-dialog/check-browser.mjs \
  --base-revision 1ba73b5240c534c5c9653fe14a950b015a06b8c6 \
  --after-revision ea919b29ac2111b8f0b5759c7a86057a98bc51f4 \
  --base-tree PATH_TO_BASE_TREE --after-tree PATH_TO_AFTER_TREE --out-dir . \
  CHROME_BIN=... (optional; defaults to Chrome/Edge on Windows)
```

Files: `before-key-dialog-en-1280x900-en.png`,
`after-key-dialog-en-1280x900-en.png`, `before-key-dialog-vi-1280x900-vi.png`,
`after-key-dialog-vi-1280x900-vi.png`, `screenshots/receipt.json`.
