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

After the gate passes, open the standalone HTML file in a fresh Chrome profile with connectivity off, choose the existing project through the local file chooser, and read the displayed counts. No edited project, download, screenshot, or model inference is produced. Only version-1 app ZIPs with simple STORE/DEFLATE entries and exact safe paths are accepted; aliases/ZIP64/encryption/unsupported headers abstain. The compressed archive is held locally in memory (max 256 MiB); only the manifest and eligible original PNGs at indices 12 and 13 are decompressed. PNG dimensions are checked prior to browser decoding, and animated/other formats abstain. Keep/brush pages, overlapping geometry, nonflat cleanup, and nonlocal model paths are not compared.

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

The reader accepts flat opaque basenames under `images/`, including the
native exporter's brackets, punctuation and Unicode labels. Exact names
are used solely as in-memory keys; there is no path extraction, URL
construction, decoding of percent escape sequences, or rendering of
names. Canonical Unicode/case aliases, empty/relative components,
embedded separators, control characters, and other entry locations
still abstain. Names keep the existing ZIP header size limit. The only
accepted optional extra is JSZip's native version-1 UTF-8 path copy,
with exact local/central bytes and checksum. Original/image roles come
from manifest fields, not the literal `.clean` suffix; the two target
originals must not alias any other original or any declared clean image.
The original gets the same PNG-only check before use.

Node tests check 135 finite path cases, 28 role-reference controls, and
native Unicode-header mutations. The hosted Chrome gate covers a fresh
synthetic export from the pinned exporter with a punctuation-rich page
ID and a legitimate original basename ending in `.clean.png`. A refusal
reports only static scope, basename, length, character or alias codes.
