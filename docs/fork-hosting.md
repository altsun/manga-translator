# Cloudflare Pages for the fork

Prepare from a clean `fork-main` checkout with Node.js **24.x**; use the exact
build toolchain in [`.node-version`](../.node-version):
`npm ci --ignore-scripts --no-audit --no-fund`, then `npm run verify:pages`
and `npm run build`. The build replaces any existing
`.hosting-dist` atomically, so stale files and old `src/version.js` values cannot
survive a rebuild. Use the contents of `.hosting-dist` for
Cloudflare Pages Direct Upload. If uploading a ZIP, ensure `index.html` and
`_headers` are at its root (not inside an enclosing directory). Rebuild the
directory before each release. Direct Upload is manual; pushing does not publish.

Use that same locked install command and `npm run build` for a Git-connected
static build, with `.hosting-dist` as the output directory. Use the repository's
`.node-version` for this build as well; if the provider sets `NODE_VERSION`, keep
it aligned with that pin. `.npmrc` enforces the Node range and disables dependency
lifecycle scripts when the hosting provider runs its automatic npm install. The output allowlist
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

## Compatible rollback after lazy browser tooling (0.14.34+)

A normal rollback to a release before PR #23 removes the versioned `/vendor/`
URLs. Tabs that already loaded the newer editor can still request those URLs
for the first time (including an OCR worker after its launcher loaded). A fresh
load is not a sufficient rollback smoke test. Do not force-reload editors with
unsaved work. Confirm saving to IndexedDB and, if possible, export a verified
backup first. Never clear site data.

For an **offline compatibility artifact**, keep the complete trusted, previously
published build for each affected open-editor generation and independently
record/verify its SHA-256 vendor manifest at release time. For the PR #23
vendor generation, the following local-only command prepares a new directory:

```sh
node scripts/prepare-rollback.mjs OLD_DIST ACTIVE_DIST NEW_ROLLBACK_DIR TRUSTED_VENDOR_SHA256_JSON
npm run verify:rollback
```

The manifest is a JSON object keyed by exact vendor basenames (not paths), with
lowercase 64-character SHA-256 digests from the previously verified active
artifact. Include these five required files plus every existing allowlisted
`.LICENSE.txt` companion:

- `jszip-3.10.2-jszip.min.js`
- `tesseract.js-7.0.0-tesseract.min.js`
- `tesseract.js-7.0.0-worker.min.js`
- `jszip-3.10.2-LICENSE.txt`
- `tesseract.js-7.0.0-LICENSE.txt`

Use authentic locked builds, never the synthetic verification fixture. Check
the older artifact against its independently recorded full-build manifest as
well. The command preserves every old file byte for byte; adds only the
allowlisted vendor files and notices matching the trusted manifest; refuses
conflicting bytes, unexpected names, missing files, or an existing destination.
It neither modifies either source nor contacts Cloudflare. Use only a new output
directory after a successful exit; discard an interrupted or unverified output.
For later vendor generations, explicitly extend the compatibility matrix and
verify all affected versions before attempting a rollback.

A provider's ordinary one-click rollback cannot add these files to its old
artifact. If separately authorized, publish the verified compatibility artifact
as a new release of the older app rather than trusting a bare rollback. Keep the
same origin and isolation headers. Test in an isolated environment with fresh
and already-open tabs, both cold and with the OCR launcher already loaded:
OCR, chapter/all-chapter ZIP, project import/export, IndexedDB autosave,
restoration and matching image/translation data. A local file-set verification
does not establish browser or CDN availability; do not promote if those
required checks are missing.

If retaining compatible assets is not possible, alert users to save explicitly
and confirm the saved project before reloading into the restored release.
Do not promise recovery of edits whose save transaction has not completed.

### Cleanup-review workspace upgrade (version 0.14.65 and later)

The cleanup-review release opens the workspace IndexedDB at schema version 2
during boot, before any review is saved. After that upgrade, the previous
release's explicit version-1 open cannot read the database, including projects
that never used cleanup review. Closing older tabs lets the new tab finish the
upgrade, but it cannot make the old editor read schema version 2 again.

Do not treat a same-origin rollback to the version-1 editor, or a
compatibility artifact that preserves that old application byte for byte, as
workspace recovery. Before rollout, keep a verified build capable of opening
schema version 2 available as the recovery path and ask users to export a
backup before their first load of the new release. A pre-upgrade v2 archive
preserves only an earlier copy, not edits made after the upgrade; the old
reader also cannot hydrate pages from a new v3 archive.
Format-2 backups remain importable in the schema-2-capable editor, including
legacy clean layers whose decoded dimensions differ from the original; those
layers are preserved unchanged rather than silently discarded.

### Build ID in the menu

A static build from a clean Git checkout displays the first 12 characters of
its commit next to the app version in the menu. Include that build ID in bug
reports, especially when comparing branches with the same version. The stage
writes the **complete** commit to the generated public
`/src/build-info.js` module as `BUILD_COMMIT`; the menu alone abbreviates it.
The source fallback remains `null`. A deployed legacy build with only 12
characters cannot satisfy a release gate that requires a full commit. Direct
source serving, source archives without Git, and dirty checkouts display the
version alone. The complete eligible direct source inventory, HTML and headers
are taken from the immutable Git tree; their staged paths and bytes must match.
If a sparse or skip-worktree checkout omits an eligible committed file, the
metadata is withheld even when Git status is clean.
An ignored file copied into the build or a checkout filter that changes those
bytes suppresses the ID without changing the staged asset set. Vendor assets
are handled by the existing pinned-dependency checks, not this Git comparison.
No runtime request or project data is used.
Git reads use an owned temporary empty regular global config file, rather than
an OS null-device alias, and ignore inherited Git configuration overrides.
If config setup, Git reads, or staged-tree checks fail, the module does not
claim a commit. This preserves the same behavior in a clean Git for Windows
checkout without reading the user's global Git config.

The exact canonical repository root check remains the default. A Windows path
alias is accepted only when native handle-based realpath returns the same
absolute path and two directory stat calls agree on positive bigint device and
inode. Case folding, text-prefix matching, and matching file IDs alone are not
accepted. The latter matters when a filesystem (such as ReFS) cannot guarantee
uniqueness of a truncated file ID. Missing, zero, invalid or mismatched identity
keeps provenance null. The exact revision, clean checkout and staged raw-byte
checks still apply; this is not an attestation against concurrent filesystem
mutation. `npm run verify:pages` covers 32 bounded identity cases and 19
refusal/recovery controls plus real aliases and distinct directories. Its Windows
fallback witness uses actual junction and (where applicable) drive-case aliases,
not a reproduction of the hosted runner's unidentified path spelling.

Run `npm run verify:pages` to reproduce the bounded provenance check. The
independent Git oracle verifies three reachable commits with the same version,
rebuild/dirty/untracked/no-Git states, ignored and index-hidden input changes,
missing committed assets, replacement objects, unrelated Git environment overrides,
and rejection of stale, malformed or truncated metadata. The previous
status-only implementation fails at the ignored-source control.
It checks actual staging output and source preservation, not deployment,
browser caches, tamper resistance, or uniqueness of a truncated ID.

### Native repository-root identity receipt (23 Dec 2026)

The second #59 hosted Windows diagnostic run `51299890538`, job
`158471972256`, failed with bounded observation `root: matches=false`
while unit and full formal stages passed (Git 2.56.1.windows.2). The
exact mismatch spelling is not available and is not assumed. The fix
preserves the old canonical fast path and requires both native canonical
path equality and matching nonzero directory device/inode for Windows
alias fallback; an unproven or different directory still yields null.

Native MSI acceptance of the four-file candidate tree
`4b5d6f34799bf0dc53ececf5083412b600a5d271` (synthetic local commit
`cdbc75185d38a5b643105fc367d373d274b67d75`, Git 2.45.2.windows.1,
Node 24.22.1): `npm.cmd run verify:pages` exit 0, 32 root identity
states and 19 refusal/recovery controls, real native junction alias,
drive spelling when applicable and distinct-directory controls, plus all
19 staging observations and 15 menu checks. `npm.cmd run verify:formal`
exit 0 in 61.316 s, `npm.cmd test` 273/273 exit 0 in 34.559 s,
`node scripts/prepare-pages.mjs` exit 0. Linux Git 2.56.1 verified the
bounded root controls and existing Pages checks. The prior hosted runner
has a different Git for Windows version; this native result does not
prove the hosted fix until the current exact CI completes. No production
configuration or deployment was changed.
