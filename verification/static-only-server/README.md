# CodeQL #12: remove unsafe local image forwarding (L4)

Baseline: 6d10090990193ba7c846a8fde7657925e2313aab, alert
[js/request-forgery #12](https://github.com/altsun/manga-translator/security/code-scanning/12).
The old development server passed browser-supplied URLs to server-side fetch
and followed redirects. Restricting URL syntax alone did not constrain the
destination. There is no reviewed destination allowlist, so the fix removes the
outbound capability rather than introducing incomplete host or address filtering.

The local server is static-only. The retired /proxy endpoint returns a fixed
410 response without reading the query, following redirects, resolving a host,
or making an outbound connection. It does not serve a cacheable or cross-origin
response. The browser no longer attempts that route automatically on local
development. The existing browser direct strategy and explicitly opted-in
external weserv strategy keep their order, retry policy and final browser image
fallback. No new proxy service is introduced or contacted. Local CORS bypass
is intentionally unavailable; direct image loading may fail for sites without
browser CORS support. Local images, ZIP import, static source and vendor
delivery remain supported; this does not change the release or hosting policy.

## Specification and verification

    node verification/static-only-server/check.mjs
    node --test test/image-fetch.test.js

Use the existing Node 24 runtime and installed lock dependencies. The scoped
safety invariant is that **no request accepted by this server can produce a
server-originated image fetch through the retired route**: the actual route
depends only on decoded pathname equality, writes a fixed response and returns
unconditionally; the server source contains no outbound request sink. The
independent literal route contract specifies 410/no-store/no CORS and fixed
body for GET, HEAD and POST across five benign synthetic query/path variants.
The checker imports the actual server, constrains the test's listener to an
ephemeral loopback port and substitutes a rejecting fetch sentinel. It sends
15 concurrent synthetic refused requests, four static positives/404 controls
(index, exact source, absent asset and byte-exact existing JSZip vendor).
No real external network is used.

For the actual browser strategy, the checker extracts the exact function and
executes it with recording inert adapters; the independent literal oracle
specifies direct fetch then direct image with opt-in off, and direct fetch,
external proxy fetch, external proxy image and direct image with opt-in on.
Each possible first successful route or all-failure is covered, plus two
bounded retry controls. No browser or real external proxy is contacted.

Windows and Linux Node24.22.3: 21 HTTP worlds, 10 frontend worlds, zero
outbound sentinel calls, 0 FP/FN in this bounded contract, 3/3 actual retired
route mutants and 3/3 actual strategy mutants rejected. Positive static and
retry witnesses establish non-vacuity. Mutations exercise wrong refusal status,
synthetic outbound sink, missing route, missing direct attempt, unconditional
proxy use and reintroduced local auto-proxy. The outbound mutation uses only
the inert function, not a network. Existing targeted image-fetch unit tests
passed 3/3 on both platforms.

Limits: lexical sink check is scoped to this implementation (not a general JS
or dependency security scanner). Finite tests do not prove all URL parser,
browser/CORS, filesystem, network-stack, or third-party behavior. Loopback
binding and fetch replacement are test-only; no actual external request,
production service, real manga or scanner was used. No production deployment
or CodeQL closure is claimed. A rollback that reintroduces arbitrary server
forwarding violates the invariant; preserve the static-only refusal if a
follow-up changes the client import UI. Hosted acceptance and independent
review are separate gates.

## Adjacent static confinement hardening

The previously approved proxy-removal patch is preserved separately. This
additional change does not alter the listener address, add a proxy, modify
the vendor allowlist, or change the release architecture. Its risk is L4
(local server file confinement). The previous prefix test mistakenly admits
a sibling whose directory name starts with the project name. The new strict
path-relative boundary rejects the root itself, siblings, ancestors, other
drives, and non-descendants. It additionally checks every directory/file
component with lstat (no symlink or junction traversal), rejects non-regular
files and Windows alternate stream syntax, resolves both actual root and
target, verifies the physical descendant boundary and checks the resolved
target is regular. Missing paths return 404 and denied/unknown filesystem
errors return 403, without disclosing file paths. Existing exact vendor
mapping and errors remain unchanged.

    node verification/static-only-server/check-confinement.mjs
    node verification/static-only-server/check.mjs

The independent literal topology oracle contains 12 POSIX/Windows path
cases, including same-name-prefix siblings, another drive and genuine
children. The physical checker uses only its own disposable synthetic
directory, regular files and links to that same disposable fixture. It
never sends a traversal request, reads a user's file, or accesses real
manga. Actual Windows Node24.22.3: 12 lexical and 9 physical cases, two
directory junction controls, one file-symlink control skipped because
Windows does not permit its creation in this environment. Linux Node24.22.3:
12 lexical and 10 physical cases, all three link controls executed.
Both: 0 FP/FN within this bounded domain and 4/4 actual source mutants
killed (legacy prefix, missing intermediate link refusal, directory
handling, missing-file status). Existing static-only checker now has 21
actual loopback HTTP outcomes, 10 frontend worlds, 6/6 mutants, zero
outbound sentinel calls, including actual directory/unknown vendor
refusals and byte-exact static/vendor positives. No external request.

The pre-read checks do not prove atomic directory traversal against a
separate process changing symlinks/junctions between checks and reads;
TOCTOU and hard-link provenance are not claimed solved. Windows file-link
creation was unavailable in the test (directory junctions exercised).
The lexical checker models both path syntaxes, not every Windows device or
filesystem special case. Local host binding stays unchanged: README
documents localhost usage but does not establish an explicit LAN denial
policy. This fix does not assert a deployed vulnerability or CodeQL
closure and requires independent review before publication.
