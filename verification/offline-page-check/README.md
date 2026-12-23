# Offline diagnostics for Manga Translator pages 13–14

This standalone file chooser is a **read-only diagnostic prototype**, not part of Manga Translator or a deployment fixture. It uses public fork-main source pinned to `ff54c5c5c6ec8f2c33f99110f9c7a78c423d5bba`. Do not add the generated HTML, synthetic archives, or any real project to static staging or commit them.

Run in an isolated temp directory:

```sh
export MANGA_DIAGNOSTIC_REPO="$PWD"
staging="$(mktemp -d)"
cp verification/offline-page-check/{build.mjs,core.js,diagnostic.js,check.mjs,check-chrome.mjs} "$staging/"
cd "$staging"
node build.mjs
node check.mjs --write-synthetic-only
node check-chrome.mjs
```

The 42-state positional model exhausts all single-page changes to the 14-page fixture over valid, absent, and out-of-scope path values. An independent positional oracle permits exactly pages 13 and 14, with explicit reachable rejection witnesses. This is not a browser proof or a general ZIP parser proof.

ChromeDriver and Chrome must be installed (optional `CHROMEDRIVER` / `CHROME_BINARY` paths). No JavaScript dependency or model is downloaded. The synthetic browser gate compares known-safe data and rejection of a duplicate filename; it verifies unchanged synthetic source files, exact two-page scope, CSP violations, no observed external page resources, and zero observed storage. Every request reaching the local deny proxy is blocked (Chrome's background startup may try connecting even without a website). The versioned Node check validates the CSP SHA-256, strict ZIP headers/path/range/CRC/actual expansion limits, and PNG/APNG safety gates separately. The browser gate requires a real executable; unit/model evidence cannot stand in for it.

After the gate passes, open the standalone HTML file in a fresh Chrome profile, choose the existing project through the local file chooser, and read the displayed counts. Disconnecting Wi-Fi is optional as an extra assurance. No edited project, download, screenshot, or model inference is produced. Only version-1 app ZIPs with simple STORE/DEFLATE entries and exact safe paths are accepted; aliases/ZIP64/encryption/unsupported headers abstain. The compressed archive is held locally in memory (max 256 MiB); only the manifest and eligible original PNGs at indices 12 and 13 are decompressed. PNG dimensions are checked prior to browser decoding, and animated/other formats abstain. Keep/brush pages, overlapping geometry, nonflat cleanup, and nonlocal model paths are not compared.

The experimental selector and unchanged flat-RGB compositor produce separate mask and PNG change counts on eligible isolated regions. It does not compare full multi-region replay, read a saved cleaned image or infer protected art without independent labels. No quality conclusion follows from a smaller mask or from abstaining. This is not a safe intake for arbitrary untrusted ZIP families.

On each page the chooser admits at most 64 selector calls and 1,048,576
requested crop pixels, checked before neighborhood and pixel work.
`selectorBudgetAbstained` counts otherwise supported regions not selected
because of this budget; it is neither a quality finding nor a selector
rejection. Node verification exhausts 12,000 admissions and rejects a
pixel-budget mutation. Chrome separately checks a 2,000-region synthetic
page and an unaffected second page.

A refusal displays only one allowlisted reason category (size limit,
unsupported ZIP, page format, browser decoder, or validation). It does not
print paths, file names, archive text, or raw error strings. For a ZIP
refusal it adds only a fixed bookkeeping code, such as `zip-name-alias` or
`zip-extra-unsupported`. A report of that code does not require sharing the file.

ZIP structure and manifest selection are separate. Canonical safe relative
keys may have nested components or occur outside `images/`. Directory/file
collisions, normalized/case aliases including ancestor components, absolute
or drive paths, backslashes, control code points, and relative/empty
components abstain. Existing archive/entry/header caps, consistent local
and central records and exact native Unicode checksums are preserved.
Names stay internal, never become OS paths/URLs and are never shown.

Only canonical root `project.json` and up to two exact relative original
references for pages 13–14 are decompressed. No filename suffix implies
image content or role: an exact legacy reference still needs static PNG
magic/header/dimensions; any clean/original reference alias abstains.
A damaged auxiliary entry is neither decompressed nor rendered. Fixed
codes distinguish absent canonical manifest, absent selected target and
unsupported selected PNG format without exposing keys or details.

Node and hosted Chrome use nested IDs produced by the actual pinned
exporter and a legacy exact-reference variant with an intentionally
damaged auxiliary payload. An independent reached-call oracle checks
the only three allowed unpack requests; additional checks cover path,
directory/file and previously supported exclusion controls.

The checked positions are always 13 and 14: shorter projects report `page-out-of-range` for the absent position and never substitute other pages. A malformed target is independently reported with a static code. A valid sibling is still evaluated unless its exact original aliases another original or clean image. Missing app/version markers and optional cached dimensions or regions are allowed for older archives; explicitly unknown markers get a static manifest code. The diagnostic derives dimensions from the bounded PNG header, confirms them after decode, does not rescale saved boxes, and warns `cachedDimensionsDiffer` when an explicit numeric cache disagrees. Missing region shape/rotation/erase mode use the app's own rect/0/text defaults; no independent labels, whole-page replay, or non-PNG decoding are added.

Chrome hooks CSP before navigation; its negative HTML has an image blocked during initial parsing. Storage APIs must be both readable and empty for the browser gate. Denied/unavailable introspection is `null`, not zero, with an executable denial control. These are bounded observations, not a browser-wide persistence proof.

The PR-only synthetic Chrome gate runs when the first-parent merge diff
changes this diagnostic, its workflow, or either root npm dependency
input (`package.json` or `package-lock.json`). It still does not run for
an unrelated file or a push, and a missing first parent fails closed.


## Fork-main integration audit

This is an L3 verification change: the diagnostic handles local archives and
the CI gate must not stage or upload its output. Reconciliation preserves the
current Node/CI/test contract and the same historical diagnostic source pin.
The extension is one read-only, pull-request-only CI step; its synthetic
HTML and fixture output go into a temporary directory, not the static stage.

| Property | Reproducible evidence | Scope |
| --- | --- | --- |
| First-parent change routing with preserved gates | `python3 verification/ci-policy/check.py` | 80 bounded event/branch states, 9 independent synthetic Git path cases and 24 rejected policy mutants. A known PR-side input change and an unrelated change are reachable; a missing parent fails closed. |
| Only positions 13 and 14; bounded per-page work | `node check.mjs --write-synthetic-only` after the temp-directory build above | 42 scoped position changes, 12,000 selector admissions and one rejected budget mutant. The independent positional oracle fixes the two allowed indices; this is not an unbounded parser proof. |
| ZIP/PNG/CSP validation and real exporter fixtures | Same Node command | Exact historical source pin, real JSZip 3.10.2, native Unicode export, CSP hash, headers/CRC/expansion caps and static PNG/APNG checks. |
| Standalone artifacts never enter the static output | `node verification/pages-hosting/check.mjs` | 8 diagnostic artifact subsets, known public app entry, and 3 rejected staged artifact leak controls. This is the local stager, not a deployment guarantee. |
| Real Chrome storage/CSP and unchanged input checks | `node check-chrome.mjs` in the same temp directory | Requires installed matching Chrome and ChromeDriver. Static/model results cannot replace this gate. |

Historical hosted receipt: [Chrome verification job](https://github.com/altsun/manga-translator/actions/runs/50718932536/job/156506440236) on PR head `7102e4fce4d0fb642d33c999da3545f17b34e0fb`, before fork-main advanced to `e3d77bf900b1f1e69b7ada7afd78bd1dc1845b8f`. The hosted run verified pages 13 and 14 only, unchanged synthetic inputs, zero observed storage or page network, CSP controls and no static staging leaks.

Local candidate rebases no history and changes no diagnostic executable. The composed policy passed 80 event/branch cases, nine Git path fixtures and 24 targeted mutants. Fresh integrated Chrome, archive replay and hosted CI are still required on the resulting exact revision; the historical pass is not proof for that revision. No private project, upload, hosting or model calls are required.
