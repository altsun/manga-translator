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
