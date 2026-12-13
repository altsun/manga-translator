# Cloudflare Pages for the fork

Prepare from a clean `fork-main` checkout with Node 20+:
`node verification/pages-hosting/check.mjs` then
`node scripts/prepare-pages.mjs`. Use the contents of `.hosting-dist` for
Cloudflare Pages Direct Upload. If uploading a ZIP, ensure `index.html` and
`_headers` are at its root (not inside an enclosing directory). Rebuild the
directory before each release. Direct Upload is manual; pushing does not publish.

This branch does not carry the inherited Firebase targets or workflows.
Keep `main` available for upstream synchronization.

## Verification

The bounded file-set model exhausts 64 combinations of allowed and excluded
fixture files and asserts the exact staged set and response header rules.
It also rejects reusing an output folder, publishing a symlink, and missing
the entry module. The checker passed offline. It does not verify CDN asset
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
