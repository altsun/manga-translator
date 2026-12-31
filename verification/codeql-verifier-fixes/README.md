# Defensive verifier boundary corrections (L3 scoped evidence)

Exact base 6d10090990193ba7c846a8fde7657925e2313aab. This patch
covers eleven reported verifier/test findings only, not the independent
production server finding (#12). No application runtime, version,
locks, release workflow, provider, deployment or scanner changes.

| Alert | Narrow change |
| --- | --- |
| 1–3 autosave fixture path | Canonical absolute declared root and pre-read regular-file route map; no request-selected filesystem path. Fixed index, vendor and direct source routes; same synthetic baseline option; request-target scheme/authority refused. |
| 4 served baseline receipt | Remove redundant identity replacement only; all three existing actual mutations preserved. |
| 5 workflow test digest | Name the digest input as public workflow content bytes; SHA-256 exact content identity retained, not password hashing. |
| 6 cleanup ChromeDriver path | Pre-enumerated canonical regular-file route map for allowed trees and explicitly gated workspace/vendor routes; fixed instrumentation and existing HTTP checks retained. |
| 7–8 offline diagnostic markup | Closed exact generated markup envelope, exactly one nonempty script, exact script digest in fixed CSP; no permissive tag blacklist or generic sanitizer. |
| 9–11 browser fixtures | Closed static fixture markup reader and explicit known resource projection; both preconnects, fixed font stylesheet and fixed CDN script removed, local theme/style/module retained, optional fixed Lucide stub; font fixture receives only the exact previously declared stylesheet. Unrecognized/malformed resource tags and alternate/nested comment terminators refused. Not a general untrusted HTML parser. |

## Rerun and oracle

- `node --test test/codeql-verifier-boundaries.test.js`:
  independent literal exact fixture resource/route/envelope assertions,
  malformed/extra/missing tags and resource controls, exact fixed workspace
  visibility, four actual omitted-guard witnesses with positive
  nonvacuity. Native 4/4. Exact hosted five-file staging import is inert; a literal missing-helper mutation reproduces ERR_MODULE_NOT_FOUND before any diagnostic action. Five malformed comment witnesses (including alternate terminator and nested/abrupt openings) refuse; omission admits the alternate terminator witness; normal comment admits.
- `python -B verification/autosave/check-fixture-routes.py` and
  `python -O -B verification/autosave/check-fixture-routes.py`: 5 expected
  routes, 5 absent keys, 5 request-target controls, 3 root/missing/directory
  negatives, bounded FP/FN 0/0. Native Windows and WSL both pass; actual
  symlink/realpath omission witness WSL passes in both modes; Windows
  symlink privilege unavailable (also limits Node symlink witness).
- Existing served-baseline verifier: positive 1, negatives 31, actual
  mutants 3, FP/FN 0; existing generated workflow test 3/3 applicable
  (1 Linux-only skip), exact public before/after digests unchanged.
  Initial rename omission was detected by the targeted test and
  corrected before full regression.
- Existing standalone offline page diagnostic built from its pinned
  public source in a disposable directory, checked using the revised
  literal envelope and synthetic fixtures only (README there gives
  commands). V2 uses the five files in the unchanged CI copy manifest exactly, without a sixth helper. Actual staged-copy build/check PASS: 12,000 selector admissions, rejected
  pixel-spend mutant, 42 page positions, pinned real Manga/JSZip export
  Unicode and byte-exact synthetic targets, CSP digest, strict ZIP/header/
  path/CRC/caps, PNG/APNG.
- Browser execution NOT RUN: existing autosave browser launch disables
  sandbox; ChromeDriver unavailable; font fixture requests public fonts
  and external browser network is out of scope. No alternative sandbox
  bypass, package/browser download, real manga or external resource.
  Pure finite file-map and markup proofs are not browser acceptance.
- Exact root cache-only frozen install of unchanged lock, 26 packages,
  scripts disabled, no downloads. Native Node 24.22.3 full unit suite
  365 tests, 361 pass / 4 expected Linux-only skips / 0 failed; exact V2 source. Existing Python 3.12
  process-only alias used (same previously verified executable bytes).
  Existing full formal verification, static-hosting verification and local
  static build all exit 0 on Node 24.22.3 with process-only runtime aliases.
  The existing documented editorial-conformance FAIL remains unchanged
  (no new baseline deviations); not an editorial-quality pass. No hosted
  CI or CodeQL run in this offline preparation.

These bounded checks establish the specified verifier changes, not an
exhaustive security proof or hosted alert resolution. Actual CodeQL
status remains unknown until authorized hosted review/scanning.
