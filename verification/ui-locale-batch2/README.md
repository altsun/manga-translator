# PR #135 locale panels - exact BEFORE/AFTER evidence and draft preservation

> **Historical PR #135 bundle only.** This directory records merged PR #135
> base `25ee6b179745ed5cc737327248379b4e99904e66` and head
> `8237edc720970f6e10367101ca5787f7e8495cde` for provenance. It is not
> BEFORE/AFTER evidence for PR #140's current base and HEAD; current PR #140
> draft-retention evidence lives separately in
> `verification/ui-locale-draft-retention/`.

Follow-up to review
[altsun/manga-translator#135 review 6583750234](https://github.com/altsun/manga-translator/pull/135#pullrequestreview-6583750234).
The original PR is merged; its reviewed base and merged head are immutable
historical objects:

- BEFORE (PR #135 base, merge of #134):
  `25ee6b179745ed5cc737327248379b4e99904e66`
  (tree `271ba7faf31a9ad01c95faef449efb034e0e60b1`)
- AFTER (merged PR #135 head):
  `8237edc720970f6e10367101ca5787f7e8495cde`
  (tree `9d539b37311d4ad51837491c2dbb2f098f130cb8`)

The earlier `verification/ui-locale-regression/` receipt is for #130 and is not
reused as #135 evidence.

## Reproducible browser verifier

```
python -B -X utf8 verification/ui-locale-batch2/check-browser.py \
  --chromium PATH_TO_INSTALLED_CHROMIUM \
  --capture-dir FRESH_DIRECTORY
```

The verifier validates both exact historical Git tree IDs before launching the
browser, reads only those immutable objects with lazy fetch disabled, and checks
that candidate source bytes equal the current staged Git index (CRLF worktree
bytes normalized to Git LF are accepted). It uses the existing closed
`verification/fixture-html.mjs` projection and a generated 64x32 uniform
synthetic PNG; no network, real manga, credentials, provider calls, production
resources, or deployment are used.

Each BEFORE/AFTER side executes the same synthetic flow: import the generated
PNG, draw one region with synthetic source/translation text, then work in the
profile modal. The verifier captures the nine representative visible scenarios
below at viewport 1280x900, light theme, English UI locale, and records both
revisions, tree IDs, source SHA256 hashes, screenshot SHA256 hashes, observed
label text, viewport, theme, state description, locale, and browser version in
`screenshots/receipt.json`.

| Scenario file suffix | Visible panel |
| --- | --- |
| `typography` | Inspector project typography details |
| `region-fields` | Selected region fields panel |
| `region-fields-advanced` | Expanded advanced region fields |
| `profile-style` | Profile "Style" pane |
| `profile-characters` | Profile "Characters" pane with one synthetic character |
| `profile-address` | Profile "Address terms" pane with one synthetic rule |
| `profile-chapter` | Profile "Chapter context" pane with synthetic notes |
| `profile-assistant` | Profile "AI assistant" pane |
| `profile-history` | Profile "History" pane after one synthetic apply |

BEFORE screenshots intentionally show the surviving hard-coded Vietnamese
dynamic-panel copy while the static shell is English; AFTER screenshots show
the localized English panel copy. Each image is named
`before-<scenario>-1280x900-en.png` or `after-<scenario>-1280x900-en.png`.

The same verifier also checks the candidate fix for unsaved input on live locale
changes: switching VI/EN preserves the typography prefix, region translation and
source, advanced-open state, profile draft note, AI-assistant instruction
(including HTML-sensitive characters), AI-assistant checkbox, and active tab;
the rebuilt typography, region and profile panels relabel immediately; and
reopening the profile modal resets the assistant instruction and checkbox.

## Actual native Windows run

- Runner: installed Chrome `159.0.8154.113`, Playwright Python, native Windows.
- Command: `python -B -X utf8
  verification/ui-locale-batch2/check-browser.py --chromium
  "C:\Program Files\Google\Chrome\Application\chrome.exe" --capture-dir
  verification/ui-locale-batch2/screenshots`
- Result: PASS, exit 0, 18 paired PNGs (9 scenarios x BEFORE/AFTER) plus
  `screenshots/receipt.json`.
- Candidate staged tree at capture time is recorded in
  `screenshots/receipt.json` (`candidate.candidateTree`); it includes the
  application, test, verifier and this README. The final commit adds only the
  generated screenshots and receipt from that run. Source hashes for
  `src/main.js` and the other loaded application files are in the receipt.

## Unit and integration tests

- `node --test test/ui-locale.test.js test/ui-locale-regression.test.js`:
  25 passed, 0 failed, 0 skipped. Includes a new actual VM-rendered
  `renderProfileAssistantPane` test proving the instruction survives a pane
  rebuild with HTML escaping and the checkbox retains its unchecked state, plus
  reset on reopen.
- `npm test` on native Windows Node 26.13.0 (worktree has no local
  `node_modules`, so `NODE_PATH` pointed at the existing parent dependency
  directory): 389 passed, 2 failed, 4 skipped. Both failures are outside this
  change and reproduce environment constraints: `test/release-github-releases.test.js`
  failed because the `python3` alias exits 9009 on this host (already documented
  in the #130 README), and `test/release-version.test.js` timed out in the
  bounded Git history oracle (`verification/release-version/check.mjs --history`)
  at about 64 seconds. Neither failing test imports or exercises the locale code
  changed here.
- `git diff --check`: PASS.

## Limits

- This is a Windows desktop Chrome capture only; mobile viewports, dark theme,
  and real manga pages are not claimed.
- The closed fixture projection intentionally omits external fonts/icons, so
  fallback fonts are used and some icon buttons appear blank. This is the same
  fixture limitation documented for the earlier #130 evidence.
- P2 from the round-1 review (live locale refresh for dynamic panels) was already
  present in merged PR #135 head `8237edc...`; the browser verifier asserts that
  behavior in candidate source, and the candidate patch additionally preserves
  the unsaved AI-assistant instruction/checkbox across that rebuild.
- No remote CI, release, deployment, or production behavior is inferred from
  this local synthetic evidence.
