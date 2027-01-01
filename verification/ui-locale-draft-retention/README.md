# PR #140 AI-assistant draft retention - current-base/current-HEAD BEFORE/AFTER evidence

This directory contains the paired visual evidence for the visible change in
PR #140: retaining the unsaved AI-assistant instruction and samples checkbox
when a UI-locale change rebuilds the profile assistant pane, and preserving a
leading newline in that instruction.

The historical PR #135 locale-panel bundle remains separate and unchanged in
meaning at `verification/ui-locale-batch2/`; it documents merged PR #135 base
`25ee6b179745ed5cc737327248379b4e99904e66` and head
`8237edc720970f6e10367101ca5787f7e8495cde` and is not current PR #140
evidence.

## Exact reviewed revisions

- BEFORE (current PR #140 base):
  `21f3ce3245cb2ca757a9eb75fa26b7a3c2d43763`
  (tree `fe59c3ebd39c906fbc303348a721a0a29aebb533`)
- AFTER (PR #140 source revision captured for this evidence):
  `479785d894a8a5b9ea3c70dc46a75205c0c94f1b`
  (tree `83af44f94645ff23cbc12682a153b18dbb9de332`)

The evidence-only commit added on top of the AFTER revision contains only the
generated screenshots, `screenshots/receipt.json` and documentation; it does
not change `src/`, `test/`, `index.html` or `check-browser.py`, so the final PR
HEAD renders from the same application source captured above. Verify with
`git diff 479785d894a8a5b9ea3c70dc46a75205c0c94f1b..HEAD -- src test index.html verification/ui-locale-draft-retention/check-browser.py`
(empty).

## Reproducible offline browser verifier

```
python -B -X utf8 verification/ui-locale-draft-retention/check-browser.py \
  --chromium PATH_TO_INSTALLED_CHROMIUM \
  --capture-dir FRESH_DIRECTORY \
  --base-revision 21f3ce3245cb2ca757a9eb75fa26b7a3c2d43763 \
  --after-revision 479785d894a8a5b9ea3c70dc46a75205c0c94f1b
```

The verifier validates both exact full Git commit SHAs and objects with lazy
fetch disabled, reads only those immutable objects for the BEFORE and AFTER
sides, and uses the closed `verification/fixture-html.mjs` projection plus a
generated 64x32 synthetic PNG. No network, real manga, credentials, provider
calls, production resources or deployments are used.

Both revisions execute the same synthetic flow: import the generated PNG, draw
one synthetic region with synthetic source/translation text, open the profile
modal's AI-assistant pane, fill an unsaved instruction with HTML-sensitive text
(`Keep <tone> & "syntax"`), uncheck the samples checkbox, switch locale from EN
to VI and back to EN, close/reopen the modal, then repeat the locale switch with
a leading-newline instruction (`\nKeep <tone> & "syntax"`).

Each screenshot row in `screenshots/receipt.json` records the side, scenario,
file, PNG SHA-256, exact revision and tree, browser, viewport, theme, locale,
synthetic state description and observed instruction/checkbox/labels; the
receipt also records both source hash maps.

| Scenario file suffix | Locale | State / expected observation |
| --- | --- | --- |
| `assistant-draft-en-before-switch` | `en` | Draft filled, samples unchecked; immediately before EN->VI (both revisions show the draft) |
| `assistant-draft-vi-after-en-to-vi-switch` | `vi` | Immediately after EN->VI rebuild; BEFORE drops instruction and rechecks samples, AFTER keeps both |
| `assistant-draft-en-after-vi-to-en-switch` | `en` | Immediately after switching back VI->EN; BEFORE still empty/checked, AFTER keeps draft/unchecked |
| `assistant-draft-en-after-reopen` | `en` | After close/reopen; both revisions show blank instruction and checked samples |
| `assistant-leading-newline-en-before-switch` | `en` | Leading-newline draft filled, samples unchecked; before EN->VI |
| `assistant-leading-newline-vi-after-en-to-vi-switch` | `vi` | After EN->VI rebuild; BEFORE drops it, AFTER retains the exact leading newline and text |

Files are named `before-<scenario>-1280x900-<locale>.png` for the PR base and
`after-<scenario>-1280x900-<locale>.png` for the source revision carrying the
fix.

## Actual native Windows run

- Runner: installed Chrome `159.0.8154.113`, Playwright Python, native Windows.
- Command: `python -B -X utf8
  verification/ui-locale-draft-retention/check-browser.py --chromium
  "C:\Program Files\Google\Chrome\Application\chrome.exe" --capture-dir
  verification/ui-locale-draft-retention/screenshots
  --base-revision 21f3ce3245cb2ca757a9eb75fa26b7a3c2d43763
  --after-revision 479785d894a8a5b9ea3c70dc46a75205c0c94f1b`
- Result: PASS, exit 0, 12 paired PNGs (6 scenarios x BEFORE/AFTER) plus
  `screenshots/receipt.json`, viewport 1280x900, light theme, Chrome
  `159.0.8154.113`.
- Observed AFTER instruction after EN->VI and VI->EN: `Keep <tone> & "syntax"`
  with samples unchecked; leading-newline scenario observed
  `\nKeep <tone> & "syntax"` exactly. Observed BEFORE instruction after the
  rebuild: empty string with samples checked; both revisions reset on reopen.

## Unit regression tests

- `node --test test/ui-locale.test.js test/ui-locale-regression.test.js`:
  25 passed, 0 failed, 0 skipped (Node 26.13.0, Windows).
- The VM-rendered profile-assistant regression now models pane element
  replacement and covers an instruction beginning with a leading newline plus
  HTML-sensitive characters (`\nKeep <tone> & "syntax"`), asserting the rebuilt
  textarea's DOM `.value` keeps the exact draft and the samples `.checked` state
  is restored; it also keeps the reopen reset assertions.
- `git diff --check`: PASS.

## Limits

- This is a Windows desktop Chrome capture only; mobile viewports, dark theme,
  real manga pages, live Gemini/provider calls, production and deployment are
  not claimed or exercised.
- The closed fixture projection omits external fonts/icons, so fallback fonts
  are used and some icon buttons appear blank (same limitation as the earlier
  PR #130/#135 evidence).
- The historical #135 bundle under `verification/ui-locale-batch2/` is kept
  separately for provenance and is not reused as PR #140 current-base/current-
  HEAD evidence.
