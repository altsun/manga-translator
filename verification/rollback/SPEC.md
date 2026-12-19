# Rollback compatibility verification (PR #23)

**Risk L4 (fail closed):** an old-site rollback removes lazy vendor URLs needed by
already-open editors; unsaved work can become stranded. Existing data is not
automatically lost by a missing asset, but forcing a reload before persistence
completes can lose edits. No production action follows from this verification.

## Model and assertions

Let B be a trusted older static file map and M the trusted manifest of all required
PR #23 executable URLs and notices. For each name in M, N is the active build's
regular file whose SHA-256 matches M. Precondition: immutable, isolated input
artifacts with trusted provenance and a distinct, absent output directory.
The PR #23 generation is pinned to the actual versioned names in fd1eb5e1
(0.14.34), independent of subsequent package upgrades. The desired output O
has an exact-case file domain B ∪ M, O[p] = B[p] for every old file, and
SHA256(O[p]) = M[p] on every retained path. A collision with different bytes,
missing or wrong hash, unsupported name, case aliases of files or directory
prefixes, or unsafe file/output is rejected;
inputs remain unchanged. SHA-256 equality is used as a computational integrity
assumption, not a mathematical proof of byte equality.

For the three executable names, each old path independently has three states:
absent, same bytes, conflicting bytes. Exhaust 3^3 = 27 states. The independent
oracle accepts iff none conflicts: exactly 2^3 = 8 valid states and 19 invalid
states; all valid outputs must retain all three executables, both required
notices and the old root/source files, without extraneous files. Witnesses:
absent/absent/absent, same/same/same, and conflict/absent/absent. Separate
negative checks cover missing/wrong hashes (each required file), unexpected key,
missing companion notice, pre-existing and nested output, and symlink (POSIX).
Eight concrete case controls include empty and populated aliases of the old
vendor directory, a matching old asset under the wrong spelling, and one
mislabeled active asset. The standalone CLI positive witness has no access to
current browser dependency modules, yet must accept the literal historical
fixture. The checker tests concrete implementation on this bounded domain; it
does not prove arbitrary filesystem concurrency, browser correctness, or
Cloudflare. Seven targeted mutants exercise collision, exclusive output,
companion notice, completeness, filename case, actual output domain, and pin
drift; each must fail the intended control. Isolated
immutable local inputs are required; do not run against a live deployment.

## Browser regression (must run before merge)

On a machine with Chromium/Playwright, Python Pillow, local npm artifacts
installed from the exact PR #23 lock and a local English Tesseract model:
prepare both exact static builds; provide OLD_DIST, ACTIVE_DIST,
RETAINED_DIST (actual prepared compatible artifact), LOCAL_NODE_MODULES
(the exact active install), CHROMIUM_PATH, TESSDATA_ENG, ROLLBACK_FONT_PATH,
and ROLLBACK_FIXTURE_DIR. Run `python verification/rollback/browser.py`.
Never point it at a live hostname. It uses same-origin loopback HTTP, no-store,
separate browser contexts, blocks external egress, and locally fulfils pinned
CDN fixtures. It asserts failed cold operations, retryable URL failures,
warm launcher/cold worker, saved edits on reload, successful retained-asset
operations, downloaded real ZIP/MTProj contents (Python zipfile/Pillow),
and direct IndexedDB values and SHA-256 of the known image/clean-image bytes.
OCR expected text is the literal drawn on the synthetic image. Inspect each
case, including timeout/stall, and verify every result. Native workers and
browser-version differences may require fixture harness adjustments.

This browser script was syntax-checked only in the offline proposal
environment: the Chromium executable was absent and the exact lockfile
installation could not be completed. Do not interpret the module/transport
fixture results as a browser PASS.

### Proof sketch for the bounded file-map model

Given validation success, initialize the copy map with one entry for every file
of B. The loop adds an entry for m ∈ M only if m is absent. Therefore no B entry
is overwritten (induction over manifest iteration), and the resulting domain
is exactly dom(B) ∪ dom(M). If m existed, the collision guard establishes its
digest equals the trusted digest; otherwise its validated source is copied.
The post-copy checks enumerate actual file paths and require exact equality
with the planned domain before comparing every original file digest and every
retained manifest digest. The pre-copy spelling guard also prevents a
case-folding filesystem from silently redirecting a canonical vendor path
through an old differently spelled directory. So, under immutable inputs and
successful copy/check operations, the preservation invariants hold. The tests instantiate every
case of the three executable collision variables; the proof sketch abstracts
license/path/OS errors and does not cover crashes, symlink races, storage quota,
or external provider behavior. Those require separate controls and acceptance.
