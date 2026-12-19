# Cloudflare Pages for the fork

Prepare from a clean `fork-main` checkout with Node 20+:
`npm ci --ignore-scripts --no-audit --no-fund`, then `npm run verify:pages`
and `npm run build`. The build replaces any existing
`.hosting-dist` atomically, so stale files and old `src/version.js` values cannot
survive a rebuild. Use the contents of `.hosting-dist` for
Cloudflare Pages Direct Upload. If uploading a ZIP, ensure `index.html` and
`_headers` are at its root (not inside an enclosing directory). Rebuild the
directory before each release. Direct Upload is manual; pushing does not publish.

Use that same locked install command and `npm run build` for a Git-connected
static build, with `.hosting-dist` as the output directory. The repository
`.npmrc` also disables dependency lifecycle scripts when the hosting provider
runs its automatic npm install. The output allowlist
contains the lazy JSZip and Tesseract entrypoints, Tesseract worker and license
notices, not `node_modules` or model/WASM binaries. Detection and AI cleanup
still load the versioned ONNX wrapper, WASM and model separately on demand.

This branch does not carry the inherited Firebase targets or workflows.
Keep `main` available for upstream synchronization.

## Moving an existing workspace to a different origin

A Pages deployment does not migrate IndexedDB. If you already use Manga
Translator at another URL (including Firebase), open that URL in the same
browser profile that has your saved work. Publishing this fork does not
redirect, change, or retire the upstream site.

1. On the old URL, open **Menu → Xuất project** (Export project) and keep the
   downloaded `.mtproj` as your backup.
   - If the old version has no pages and Export does nothing, first check that
     your glossary or translation memory is visible. Add one blank PNG as a
     temporary page via **Ảnh** (Images), then export. Do not start a new project
     or delete anything from the old workspace. This works with the old
     page-required export UI without changing the old site.
2. On the Pages URL, use an empty browser profile, or export and verify a
   backup of any existing destination workspace first. **Mở project** (Open
   project) replaces the current workspace; it is not a merge.
3. Open the exported `.mtproj`. Confirm the expected page count and original
   images, plus a few known glossary and translation-memory entries. If you
   used a blank temporary page, remove it only on the destination, after
   verification. Save and reload the destination to verify the restored state.
4. Keep the original backup. Leave the old origin usable wherever you control
   it until the destination has been verified; never clear its site data as
   part of deploying this fork. If the old origin is unavailable, the Pages
   app cannot read its browser storage. Use an existing `.mtproj` backup or
   regain access to the old origin before proceeding.

Transfer project data with the archive; review browser-local credentials
separately. Do not copy or commit API keys.

## Verification

The bounded file-set model exhausts 64 combinations of allowed and excluded
fixture files and asserts the exact staged set and response header rules.
It also checks atomic replacement of an existing output folder, removal of
stale assets, and rejection of a file or symlink at the output path, a public
asset symlink, and a missing entry module. The checker passed offline. It does not verify CDN asset
availability, cloud access, or actual OCR. After publishing, verify the live
root and module URLs and both response headers.

[Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) ·
[Header configuration](https://developers.cloudflare.com/pages/configuration/headers/)

### CLI entry point

The verifier also checks 12 entry-identity states: staging runs only when
the resolved entry is the staging module. It runs four real Node invocations
(direct, symlinked checkout, imported from an aliased driver, and imported
from an eval with a non-file argument). The old lexical guard is a negative
control: it exits successfully without staging under the symlink. These
are local filesystem checks, not Cloudflare deployment or browser OCR tests.
