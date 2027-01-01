# Exact #130 locale correction — offline L3 scope

Original head 2102bc9257867769345f4a108a4928fb448a0814, tree
4ddb31dc4fbff3ca042c14832829ed430f594cb9; merge base
7cc568877ea9926a908c583ffe0ef16f7d46d9d2. The original PR/branch,
version, release and Pages workflows are not changed by this
offline preparation.

## Intended invariants

- Fix the existing Pages checker fixture closure: the disposable CLI
  checkout must copy the new direct dependency of browser-deps.js,
  ui-locale.js, without changing the existing assertions.
- UI locale change writes only the locale preference. Theme label
  is refreshed separately from theme persistence. Refresh current
  chapter options/status in place, keep-page label/title, page-info
  summary, and fit-zoom option. No full renderActive/renderAll,
  workspace save, evaluator/model/API action, editor field rebuild,
  selection or project mutation in the locale handler.
- Manual chapter count gets a bilingual template. Existing chapter
  option values and selection are preserved.
- Fix all 11 canonical template calls passing the extra undefined
  positional argument; canonical warning/message values remain the
  default Vietnamese independent of UI locale, because warning
  identity includes message bytes. Address-conflict message also
  becomes canonical instead of locale-dependent. Existing user
  source/translation bytes and warning-code semantics preserved.
  Broader translation of canonical warning display and the other
  disclosed untranslated panes is not claimed here.

## Actual local verification (Linux cloud)

- node --test: 384 passed, zero failures/skips. Includes all existing
  381 tests and three new actual handler/canonical warning tests.
- node --test test/ui-locale-regression.test.js: actual source slices
  execute the locale event with independent literal UI expectations,
  synthetic project JSON and exact storage-write spy. Both EN and VI
  observed; five source omissions (theme write, chapter, keep label,
  page info, fit label) rejected. Actual warning validation verifies
  literal glossary, address, conflict and profile messages and stable
  warning keys in both locales; two actual source mutants rejected.
  A previous oracle-literal mistake ("Light theme" versus existing
  catalog "Light background") was corrected before final PASS.
- node verification/pages-hosting/check.mjs: existing complete
  checker passed (staging, artifact leaks, 64 file-set worlds, 12
  entry identity, 32 root identity, strict Git and build provenance).
  Independently replaying the original exact check.mjs in a disposable
  same-directory file reproduces ERR_MODULE_NOT_FOUND for ui-locale.js;
  no assertions were removed. Native Windows NOT RUN.
- Full npm run verify:formal did not complete: safety reviewer blocked
  an attempted registry.npmjs.org request contrary to offline scope.
  No retry, workaround or dependency acquisition. Do not claim PASS.

## Browser acceptance remains HOLD

Reproducible proposed browser entry:
`python -B verification/ui-locale-regression/check-browser.py --chromium
PATH_TO_INSTALLED_CHROMIUM --capture-dir FRESH_DIR`.

It uses the exact original source plus candidate, existing closed
fixture HTML projection, generated 64×32 synthetic PNG (not manga),
native locale selection, localStorage and IDB write spies, read-only
synthetic project snapshot and matched desktop/mobile captures.
This browser verifier is **NOT RUN through the UI**: one ordinary
sandbox-enabled launch of the installed cloud Chromium wrapper
failed before any page (actual /usr/lib/chromium/chromium missing,
exit127). Official existing Playwright browser executable paths also
absent. No screenshots, no native Windows/iOS acceptance, no bypass,
package/browser download, external resources, real project, live
provider, PR/CI/deployment or scanner. The proposed browser oracle
itself still needs actual execution/validation. Formal source/fixture
evidence is not browser acceptance.

## Native-transfer revision (verification only)

The correction source and Pages fixture remain byte-identical to the
earlier reviewed tree b5c3070df342ae6491371e1a3ee055d1ee745a26.
A fourth unit test adds independent literal witnesses for every
remaining canonical interpolation call (all 11 call sites in total)
in both locales, including ambiguous manual speech. The first test
input used a phrase correctly classified as omitted; it was corrected
to an actual incomplete quotation for the unverified case.
Cloud Linux Node full suite: 385/385 PASS, zero failed/skipped.
The original five locale event and two canonical warning mutations
still fail for the expected reason. No full formal retry.

The browser entry now demands both immutable historical trees:
7cc568877ea9926a908c583ffe0ef16f7d46d9d2 (tree
d2b070a64b297432a3b889b8d2549046f3e253c3, Vietnamese only) and original
PR 2102bc9257867769345f4a108a4928fb448a0814 (tree
4ddb31dc4fbff3ca042c14832829ed430f594cb9). Candidate bytes must equal
the current Git index. Historical file lists derive from their own
trees, not the candidate's. No lazy fetch; missing object/unsupported
fixture projection fails before browser launch. For each desktop and
mobile viewport, capture merge-base VI, original PR VI and EN,
candidate VI and EN (10 screenshots), paired synthetic state only.
Source file SHA256, screenshot SHA256, revision and viewport in
receipt. Existing candidate state/write assertions remain. Existing
region fields contain hardcoded Vietnamese markup and locale handler
does not rebuild fields; broader region/field translation remains
outside this scoped correction, not an English completeness claim.

**NOT RUN** browser: cloud lacks executable, MSI unavailable. Local
partial clone also lacks historical merge-base index.html blob; no
further source fetch attempted. Native run needs locally available
exact full historical Git objects and existing verified sandboxed
Chromium/Playwright. Actual fixture validation/screenshots remain
HOLD. No acquisition, workflow edit, remote write or CI action.

## Actual native MSI acceptance

Native Windows Node 24.22.3: 4/4 focused PASS. The initial full suite
recorded 380 pass, 4 expected skips and one pre-existing Python command
name failure (release-github-releases.test.js, python3 exit 9009). Using
the previously verified Python 3.12.0 executable alias via process-only
PATH, the unchanged full suite returned 381 pass, 4 expected platform
skips, zero failures. WSL Node was unavailable (127); no acquisition.
The earlier cloud Linux full 385/385 result remains separate.

Native Pages checker passed all existing models, including Windows
alias/drive controls. Direct existing pure local formal checks passed:
translationProfilePolicy 2797 states, 5 mutants rejected;
browser-deps 2000 mocked histories, 4 mutants rejected. Full formal
suite remains NOT RUN (previous denied registry attempt not repeated).

Actual sandbox-enabled native Chromium verification passed, exit 0.
Earlier fixture-only failures are retained in local logs: stale
historical chapter status is not import readiness (use 64x32 decoded
image and selected chapter); mobile CSS deliberately hides project
name (use the automatically assigned literal synthetic import name);
Unicode JSON receipt requires explicit UTF-8 on Windows. No application
code changed during these fixture corrections.

The exact tested stage was 592216f8ca33a6e61d529fe04550b13ced715887;
the final evidence-only delta adds this explanation and ten unchanged
PNG files plus their receipt. See screenshots/receipt.json for exact
historical tree identifiers, every source hash, viewport, observed
locale/write checks, browser version and PNG SHA256. All ten PNG hashes
and dimensions were independently checked; screenshots inspected for
synthetic-only content. The closed HTML projection intentionally omits
external fonts/icons, so blank icon buttons are a fixture limitation.
The responsive narrow viewport hides parts of the horizontal toolbar;
actual locale selection and DOM assertions ran via native select.
Some unconverted dynamic labels remain Vietnamese (including default
chapter title, untranslated region/overlay and status text); this is
not a claim of full English UI coverage or native iOS acceptance.
No real manga, provider, credentials, production, deployment or CI.

The raw Windows capture receipt is retained unchanged (SHA256
2b7c930e7002551698a369e9d43716357fdcb8b9ce90bffbae039de826fe6274).
The staged JSON copy normalizes only CRLF to LF for Git whitespace
checks (SHA256 0bb593ea428e798aeb992fda98cd9181f72658f805406f8d6c80fee22e64e6d1);
JSON values and all screenshot bytes are identical.

## Hosted Windows CRLF test portability correction

Exact hosted #130 correction head 05f3bd83cbdb5e5ab8cde09efa5c1c52a725cd1a
failed Windows unit job 164334789206 (run 53069927034), at
test/ui-locale-regression.test.js line 65: expected split length 2,
actual 1. The mutation anchor contained literal LF while the checked-out
application source used CRLF. Actual isolated native checkout of that
exact commit with core.autocrlf=true reproduced exit 1 and the same
assertion, with 8470 CRLF line endings in src/main.js.

Test-only correction: require a uniform LF or CRLF source; construct
both real equivalent source variants and execute the identical actual
handler oracle against both. Match each of five mutation anchors and
replacements to the variant's line endings; require exactly one anchor
and changed source, and reject each mutation for its specific observed
invariant (initialization/event storage writes, chapter options, keep
label, page info, fit label). A literal old LF multi-line anchor is
independently shown present in LF and absent in CRLF. Bare CR or mixed
line endings are not silently treated as valid. Both normal sources
pass and all ten mutated sources are rejected; no mutation is skipped.
Other two canonical message mutants and all existing assertions remain.
The first enhanced reason check revealed the theme-write mutant fires
at initialization, so the assertion now identifies that exact write
before the final successful run.

Rerun: node --test test/ui-locale-regression.test.js (4/4 PASS); full
native Windows Node 24.22.3 on actual CRLF checkout (381 passed,
4 expected platform skips, 0 failed, exit 0) with the same existing
Python 3.12.0 process-only alias described above. WSL Node unavailable;
no new package acquisition. No browser rerun is required for this
test-only change: application source, CSS, fixture browser script,
exact screenshot bytes and previous actual receipt are unchanged.
Full formal suite NOT RUN on this correction; prior directly relevant
formal receipts remain applicable to unchanged source. No remote writes.
