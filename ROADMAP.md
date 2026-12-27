# Manga Translator roadmap

Updated 2026-12-27 | Released baseline [0.14.116](https://github.com/altsun/manga-translator/tree/cf82aa9bb504528380df6de1520d51ab3c46b689) | Priority order, not dates

## Direction

Make a long-running series easier to edit without losing the artist's work,
the editor's corrections, or character voice. Prioritize the actual editor
workflow over another model or importer: **readable lettering, safe cleanup,
durable edits, and trustworthy review**. Keep the browser-local path useful
without paid APIs. Product capabilities and caveats are in [README.md](README.md).

Primary outcome: median active editing minutes per 100 dialogue regions
through an approved export; record waiting time separately. Compare matched
chapters with similar density/artwork, alternate which version is used first,
and use a second reader where available. A speedup does not count if readability,
artwork preservation, or address correctness deteriorates. For each milestone,
record the baseline and candidate revision, fixture/labels, device/browser,
raw counts, failed cases, and what was not run. Do not describe synthetic
success as measured production quality.

## Where we are

| Area | Status and evidence | What remains |
| --- | --- | --- |
| Lettering | **Shipped**: safe full/partial balloon expansion in [#86](https://github.com/altsun/manga-translator/pull/86), bounded Latin compound-name auto-fit in [#88](https://github.com/altsun/manga-translator/pull/88). [Native synthetic evidence](verification/balloon-contour/compound-name-native-receipt.json) compares identical geometry: 12 to 20 px mixed-case, 13 to 23 px uppercase compound, 12 to 20 px typographic separator; fixed/readable/non-Latin cases and preceding synthetic visual lanes unchanged. | Validate readability on representative editor workflows, varied fonts/scripts and irregular balloons. The user's specific detected page was not replayed; the fixture does not certify arbitrary fonts or detector geometry. |
| Cleanup | **Shipped**: conservative reconstruction and [uncertain cleanup review](verification/cleanup-review/README.md), with an immutable source and bounded protected-pixel controls. The [100-crop cleanup baseline](verification/cleanup-baseline/README.md) and development mask comparisons exist. | Human artwork review and fresh reserve tests; segmentation-assisted/line-mask experiments are not certified replacements for current runtime routing. |
| Local data | **Shipped**: autosave generation receipts, persistent failure/retry ([#71](https://github.com/altsun/manga-translator/pull/71)); historical brush-omission warning preservation ([#40](https://github.com/altsun/manga-translator/pull/40)); portable archive and page identity checks. [Autosave evidence](verification/autosave/README.md) includes 38,977 bounded traces and isolated native IndexedDB acceptance. | Larger representative projects, storage-failure recovery and compatibility boundaries, without treating export as a save receipt or reconstructing unavailable old brush pixels. |
| Vietnamese review | **Shipped scoped corrections**: manual edit warning re-evaluation and bounded address-role follow-ups ([#66](https://github.com/altsun/manga-translator/pull/66)). The [frozen 120 synthetic cases](verification/manual-pronoun-edit/README.md) now match 120/120 exact warning sets including uncertainty, 60/60 confirmed address and 7/7 glossary; nine unverified cases are separate. | Real language precision/recall, other context patterns and the documented missing native debt-role receipt; the older frozen-80 glossary differences are not silently declared resolved. |
| OCR, reader feedback, speaker suggestions | **Evaluated / prototype**: the [12-crop OCR comparison](verification/ocr-benchmark/README.md) does not justify replacing Tesseract.js. [Reader feedback](verification/reader-feedback/README.md) is a local one-way text-layer prototype; [speaker suggestions](verification/speaker-suggestions/README.md) evaluate speaker and listener separately on 12 synthetic regions with abstention. | Editor-labelled OCR, authenticated live reader routing, and larger human-labelled speaker/listener evaluation; no default OCR swap, live feedback service, automatic role assignment, or multi-editor synchronization decision. |
| Release | **Shipped**: [#89](https://github.com/altsun/manga-translator/pull/89) allocated .116. Exact [Ubuntu](https://github.com/altsun/manga-translator/actions/runs/52134558347) and [Windows](https://github.com/altsun/manga-translator/actions/runs/52134558503) push CI passed. Existing [release run](https://github.com/altsun/manga-translator/actions/runs/52134558413) completed build, attestation and publish with publisher receipt `published-verified`, one attempt, no rollback, deployment `a05b9ad2-3d62-4a48-a3a3-6512c89c8ac6`. | This is deployment evidence at publication time, not a freshly queried live state or broad quality/security verdict. Continue the exact [artifact-first release gate](docs/release-version.md). |

## P0 - Readable lettering and clean artwork

These two workstreams are next. Do not reopen the shipped fixes unless a new
reproduction identifies a regression or a remaining boundary.

### 1. Typography that stays readable inside the available balloon

- Build an independent synthetic matrix around the reported difficulties:
  long Latin names with existing hyphens and punctuation, Vietnamese diacritics
  and combining marks, CJK/other supported scripts, explicit breaks, different
  weights/fonts, very narrow or irregular bubbles, shared detections, kept and
  manual text, rotated or off-page geometry. Keep the existing compound/partial
  fixtures frozen and use fresh cases for new tuning.
- Diagnose whether the bottleneck is word wrapping, line-height, available safe
  geometry or the detector; improve only the proven constraint. Preserve manual
  sizing, alignment, typography, source text and saved geometry. Do not enlarge
  into unknown artwork or a reserved peer to win font size.
- Measure actual **preview, zoom, exported PNG and revisit** using representative
  synthetic geometry, native browser font metrics and independent ink masks.

**Synthetic acceptance:** no new clipped glyphs, overlapped peer ink or ink
outside the admitted frame; no dropped accents or changed literal punctuation
(exclude only a recorded discretionary line-break separator); no overwritten
manual edits or source geometry; no font reduction on known valid improvement
cases. Retain the #86/#88 improvements and previous refusal/negative controls.
Measure font-size distribution (especially tiny-font cases), overflow and
manual correction count, not just the largest font. If safe fit is impossible,
keep the safe layout and make the editor's decision apparent rather than
silently claiming a fit.

**Human acceptance:** with consent, an editor can review their own pages
locally for readability, visual spacing and names; report only consented
aggregate outcomes or a minimal synthetic reproduction. No private manga,
project files, screenshots or page content go into public fixtures or APIs.
Until such human review occurs, report synthetic acceptance only.

### 2. Cleanup without spilling into surrounding artwork

- Reuse the [frozen 100-crop corpus](verification/cleanup-baseline/README.md)
  (80 development / 20 reserve, not a blind real-world holdout),
  [reconstruction contracts](verification/reconstruct-cleanup/SPEC.md) and
  [review flow](verification/cleanup-review/README.md). Expand fresh independently
  labelled synthetic boundary cases for clipped glyphs, borders, tails,
  halftones, gradient, reverse text and neighboring artwork.
- Compare mask candidates separately from compositing/reconstruction; inspect
  failure examples before changing routing. Keep the source immutable and
  existing keep-original/retry-on-copy review, preserve unrelated brush edits.
- On uncertain regions, surface the original/mask/result and honest refusal;
  never automatically publish an untrusted or unapplied candidate.

**Synthetic acceptance (prior proposed gate, retained):** <=0.5% residual
source glyph pixels per automatically accepted labelled crop where the clean
reference differs, zero protected-pixel changes in lossless compositing, and
per-category automated acceptance coverage no worse than baseline (flagging
everything is not a pass). Reject order-dependent restoration and unintended
modification. Report accepted/flagged/missed counts, latency and peak memory
where measurable; separate WASM/WebGPU and record not-run backends. Existing
line-mask/segmentation comparisons remain experimental pending adequate evidence.

**Human acceptance:** editor review of artwork and cleaned edges on their
own lawful material, locally and with permission; compare original and result,
with no private page or workspace transfer. Flag subjective art damage even
when exact synthetic pixel checks pass.

## P1 - Protect work and reduce proofreading

### 3. Autosave, recovery and portable projects

Retain the existing generation-bound IndexedDB save/retry behavior and
historical brush warning. Extend only gaps reproduced by synthetic quota,
abort, encoder failure, cross-tab conflict, rapid edit/project switch or
archive import/reopen tests. Test old and current archive formats on disposable
projects with independent asset hashes, chapter/page order and IDs using
[workspace archive](verification/formal/workspace-archive.md),
[page identity](verification/formal/workspace-page-ids.md),
[autosave](verification/autosave/README.md) and [brush commit](verification/brush-commit/README.md)
evidence. No claim that old omitted pixels can be recovered.

**Acceptance:** no old or failed receipt can acknowledge a newer edit, no
silent loss of existing metadata/PNG/brush history, explicit retry/refusal
when durability is uncertain, export without save authority or modification
of the source DB. Reopen and import/export must preserve expected image bytes,
order and supported IDs; report deliberate reallocation or refusal separately.
A real large-project session is optional and user-controlled, never a private
workspace copied into tests.

### 4. Vietnamese address, character voice and glossary

Retain manual-correction priority, source/series/arc metadata, explicit
exceptions, warning identities and locked glossary semantics. Expand a fresh
editor-labelled synthetic holdout for role reversals, implicit pronouns,
groups, arc transitions, debt/possessive ambiguities and glossary exceptions.
Replay the existing [manual-edit corpus](verification/manual-pronoun-edit/README.md)
without changing its labels; use own or approved editor annotations, not a
paid translation API.

**Acceptance:** no regression on frozen scoped warning sets, zero overwritten
manual corrections in reprocess/save/reopen/export, distinct counts for
confirmed violations and unverified roles, false positive/negative rates and
exact warning-set accuracy per fresh class (not inferred from training
fixtures). New detector rules require independent labels and the relevant
real edit/persistence path. Hold uncertain roles rather than invent speakers.

## P2 - Selective improvements only with evidence

- **OCR:** keep Tesseract.js default; the development-only PaddleOCR comparison
  had a speed/memory/download tradeoff and difficult rotated/vertical cases
  remain unresolved. Expand consented editor-labelled *synthetic* crop sets by
  language/orientation and measure CER, correction time, cold assets, RAM and
  latency. Change default only after representative-device improvement; no new
  runtime or model download is authorized by this roadmap.
- **Reader feedback:** keep the existing local versioned stable-ID prototype,
  stale-revision/expired-link refusal and export independence. A live
  authenticated reader route/signature design is separate work with explicit
  approval and read-only synthetic fixtures; no implicit write-back or
  multi-editor sync.
- **Speaker suggestions:** preserve unknown/off-panel/narration/group
  abstention and separate speaker/listener labels. The 12 synthetic regions
  established a precision/coverage tradeoff, not production attribution.
  Larger independent editor labels, coverage, precision/recall and false found
  roles precede any address-rule integration; automatic assignment remains
  deferred.
- **PDF/CBZ import and local LLM:** retain the existing
  [defer decision](verification/optional-experiments/README.md). Reassess
  only when measured chapter preparation dominates (e.g. median >=50% of
  active time across at least ten chapters) or representative device/quality
  evidence justifies a separate model trial. No feature-churn release,
  parser, model runtime or dependency introduced by this document.

## Release and evidence discipline (cross-cutting)

1. Select the next reproducible editor pain point, baseline it with independent
   synthetic labels, and agree what will not change. Record human validation
   separately from automated checks.
2. Use the [shared verification policy](.agents/rules/shared/verification.md):
   risk-based independent oracle, positive/negative controls, relevant mutations,
   non-vacuity and reproducible evidence in each PR. CI green alone is not formal
   verification; exact scoped reviewer approval is not an overall security PASS.
3. Merge normal fixes only behind current-HEAD gates; then batch into one
   version-only release commit, exact subject, signed history and both exact
   protected main CI lanes. Publish only the attested artifact under the
   one-shot publisher gate; unknown provider/receipt evidence means hold, not
   retry or bypass. A documentation-only update does not allocate a version
   or trigger a release. See [release runbook](docs/release-version.md).
4. Each milestone ends with **adopt**, **revise**, or **defer**, evidence and
   limits. Prefer the smallest measured improvement over feature churn.
   No paid APIs, real/private manga or project data in tests/public artifacts,
   production access, settings changes, deployment or version change are
   granted by this roadmap.

<details>
<summary>Documentation change verification (L1)</summary>

Scope: only `ROADMAP.md` changes; the 20 December historical roadmap remains
byte-identical within the archive below. The base is
`cf82aa9bb504528380df6de1520d51ab3c46b689`. On the committed candidate, run
the following from the repository root (independent Git tree/blob identity,
local Markdown file-target existence; no external link requests):

```python
import re
import subprocess

base = "cf82aa9bb504528380df6de1520d51ab3c46b689"
def git(*args):
    return subprocess.check_output(["git", *args])
def tree(ref):
    return dict((row.split(b"\t", 1)[1], row.split(b"\t", 1)[0])
                for row in git("ls-tree", "-rz", ref).split(b"\0") if row)
if not __debug__:
    raise RuntimeError("Run the scope check without Python optimization")
def scope(old, new):
    return (set(old) == set(new) and old[b"ROADMAP.md"] != new[b"ROADMAP.md"]
            and old[b"ROADMAP.md"].split()[0] == new[b"ROADMAP.md"].split()[0]
            and all(old[k] == new[k] for k in old if k != b"ROADMAP.md"))
def valid_links(links, entries):
    return bool(links) and all(s in entries for s in links)
old, new = tree(base), tree("HEAD")
assert scope(old, new)
historical = git("show", base + ":ROADMAP.md")
roadmap = git("show", "HEAD:ROADMAP.md")
assert roadmap.count(historical) == 1
current = roadmap.rsplit(b"<summary>Historical roadmap", 1)[0].decode("utf-8")
links = [s.encode() for s in re.findall(r"\]\(([^):# ]+)\)", current)]
assert valid_links(links, new)
# Negative controls: a synthetic wrong blob/mode and missing relative target.
probe = dict(new)
probe[b"README.md"] = b"wrong"
assert not scope(old, probe)
assert not valid_links(links + [b"not-a-real-roadmap-target.md"], new)
print("PASS:", len(old)-1, "unchanged paths,", len(links), "local links, archive, two controls")
```

Observed staged-tree result: **PASS**, 460 unchanged tracked paths,
21 local link occurrences, exact historical archive, two rejected negative
controls. This checks tracked document scope, not the truth of all product
claims or external link availability. The historical references are unchanged; current
GitHub PR/run/source links are based on the repository evidence listed above.
No software behavior, dependencies, version, configuration or release
authority changes.

</details>

<details>
<summary>Historical roadmap (20 December 2026, 0.14.39) — retained as originally recorded</summary>

# Manga Translator roadmap

Updated 2026-12-20 · Baseline [0.14.39](https://github.com/altsun/manga-translator/tree/bb633703e41cddf96cf7f3da8bbbb453da71f152) · Proposed priorities, no release dates

## Who we build for

A Vietnamese editor translating a long-running series should be able to finish the next chapter faster while preserving the artwork, character voices and corrections made in earlier chapters. The first audience is an individual editor working in a browser.

**Primary measure:** median active editing minutes per 100 dialogue regions through approved export. Record processing wait time separately. Compare matched chapters with similar artwork and dialogue density, alternate which version editors use first, and have a second reader review anonymous exports. A speedup only counts if the reviewer finds no increase in artwork damage, clipped text or incorrect forms of address.

## What could set us apart

The [current feature set](README.md) supports the following hypotheses. No head-to-head quality advantage has been measured.

| Available today | Why it matters | How to test the advantage |
| --- | --- | --- |
| Series profiles, pair and group address rules, arc overrides and glossary warnings | The same “I told you” may be “Em đã bảo anh rồi mà” or “Anh đã bảo em rồi mà”. A change of relationship can alter both pronouns midway through a series. | Compare corrections per 100 independently labelled lines with profiles on and off, including reversed speakers and arc boundaries. |
| Manual overrides, source style matching, Vietnamese fonts and reusable projects | Editors can carry decisions forward and retain control when a page needs another pass. | Count repeated formatting edits and lost overrides after reprocessing, saving and reopening. |
| Browser-local processing, optional Gemini, chapter import from manga-reader and portable .mtproj files | An editor can resume a series without a dedicated inference server. Cloud translation and remote imports have separate data flows. | After assets are cached, block external requests and exercise local import, editing, save, reopen and export. Test reader transfer separately. |

The most durable asset is the editor’s reviewed series knowledge. Keep it portable and under the editor’s control. Browser execution and individual models are available elsewhere.

## P0 — Make cleanup trustworthy

1. **Build a baseline before changing models.** Freeze 100 licensed or synthetic crops across plain balloons, reversed lettering, screentones, adjacent line art and overlapping regions. Reserve 20 unseen cases, four per category. Keep source images, clean references, glyph masks and protected artwork labels independent of candidate output. Use synthetic pairs for exact pixel checks and blind review where a real clean reference is missing.
2. **Compare mask strategies.** Run the current algorithm, line-aware connected components and a segmentation-assisted variant on identical inputs. Hold the inpainting stage fixed. Inspect masks separately from final composites to distinguish missing strokes from reconstruction artifacts.
3. **Route uncertain regions to review.** Show the original crop, proposed mask and result together. Allow retry on a copy or keep-original. Reprocessing must preserve hand edits and unrelated regions.

**Proposed gate:** on labelled, automatically accepted cases, leave at most 0.5% of source glyph pixels per crop visibly unchanged where the clean reference differs. Change zero protected pixels in the lossless composite. Report accepted, flagged and missed cases by category. Require automatic acceptance coverage at least as high as baseline, so flagging everything cannot pass. Reject a change that restores a previously erased glyph when region order is reversed. Record latency and peak memory where measurable for WASM and WebGPU separately.

## P1 — Reduce manual lettering and proofreading

- **Fit text to the balloon contour.** Compare per-line available widths with the current box layout. Protect tails, accents, intentional breaks and alignment. Require zero clipped glyphs on the fixture set, check exported images at native size and report font sizes to catch shrink-to-fit regressions.
- **Review Vietnamese dialogue by exception.** Group suspected address conflicts and glossary violations by character pair and arc. Show the matching rule and allow an explicit exception. Preserve manual corrections across profile changes and project round trips. Require zero overwritten corrections and measure false alarms against an editor-labelled set.
- **Benchmark OCR on difficult crops.** Compare Tesseract.js with PaddleOCR by language and text orientation. Track character error rate, cold download size, memory and processing time. Keep the current default until a candidate reduces correction time on supported devices.

## P2 — Connect reading and editing

- **Reader feedback.** Prototype a versioned text layer with stable chapter, page and region identifiers. Open the corresponding region from a reader correction. Reject stale image revisions and expired transfer links. Keep PNG and ZIP export independent of the reader.
- **Speaker suggestions.** Evaluate panel order and speaker attribution separately from listener inference. Include off-panel speech, narration and groups. Show unknown when uncertain. Compare accuracy and abstention rate with human labels before suggesting address rules.
- **Optional experiments.** Evaluate PDF and CBZ import if chapter preparation dominates editing time. Consider a local language model only after measuring device capacity and translation quality against the existing offline path.

## Engineering references

| Question | Projects to study |
| --- | --- |
| Which pixels belong to lettering? | [manga-image-translator](https://github.com/zyddnys/manga-image-translator), [comic-text-detector](https://github.com/dmMaze/comic-text-detector), [comic-translate](https://github.com/ogkalu2/comic-translate) |
| How should lines fit irregular balloons? | [BallonsTranslator](https://github.com/dmMaze/BallonsTranslator) |
| Which operations fit in a browser? | [ComicTL](https://github.com/kiuyha/ComicTL), [Manju](https://github.com/Vicfou-dev/manju) |
| How can speech and text be linked to the page? | [MAGI](https://github.com/ragavsachdeva/magi), [mokuro](https://github.com/kha-white/mokuro) |

Review code, model and dataset licenses separately before reuse. Keep private pages and credentials out of benchmark artifacts.

## Evidence and decisions

Start with the [P0 cleanup benchmark](verification/cleanup-baseline/README.md). Record the baseline commit, fixture manifest, independent labels, browser and hardware, raw counts by category and failure examples. Include a known-good clean composite and deliberate defects such as a residual stroke, a damaged border and an overwritten manual edit. Verify that each defect fails its intended check. Pair finite invariant checks with real browser exports and human review.

After each experiment, link the evidence here and record **adopt**, **revise** or **defer**. Reorder the next milestone using measured editing time and review errors.

- [Frozen flat line mask, Chrome development and reserve receipts](verification/cleanup-baseline/LINE-MASK.md): advance to read-only real-page validation; **defer** use in the app until real artwork and unchanged fallback are verified.
- [Three-mask flat-fill comparison on development crops](verification/cleanup-baseline/MASK-COMPARE.md): contrast segmentation matches all 64 single-region development masks and all 32 comparable flat composites; **advance** to a fresh reserve and read-only real-page validation, **defer** runtime routing until both are verified.
- [Cleanup review outcomes, safe merge and review flow](verification/cleanup-review/README.md): fallback and skipped regions are marked for review; the modal shows original/mask/result and supports accept, keep-original and retry-on-copy. **Adopt** the review boundary for uncertain synthetic cases; verify against fresh real pages before calling cleanup trustworthy.
- [Difficult-crop OCR benchmark](verification/ocr-benchmark/README.md): Tesseract.js vs dev-only PaddleOCR 3.8 on 12 synthetic en/vi/ja crops (plain, low-contrast, rotated/vertical, small). PaddleOCR improved overall English and Vietnamese mean CER only when rotated cases were included (on the nine horizontal crops Tesseract.js had mean CER 0 vs PaddleOCR 0.0333), and cost ~27× model bytes, 4–6× RSS and much slower crop inference; rotated/vertical remained poor for both. **Defer** runtime adoption; keep Tesseract.js default and validate on editor-labelled real crops before changing it.
- [Reader feedback text layer prototype](verification/reader-feedback/README.md): versioned one-way layer with stable chapter/page/region identifiers, image revision checks, expiring `readerFeedback` links, and editor target selection; stale revisions, expired links, wrong project and missing targets are rejected, and PNG/ZIP export stays independent. **Adopt** for a local prototype; live reader route/signature service and multi-editor sync remain future work.
- [Speaker suggestion prototype](verification/speaker-suggestions/README.md): separate speaker/listener evaluation on 12 synthetic editor-labelled regions with off-panel, narration, group and multi-character abstentions; abstained regions clear turn context. With panel order, speaker answered 6/12 at 1.0 accuracy and listener 1/12 at 1.0; without it speaker answered 8/12 at 0.875. **Defer** applying suggestions to address rules; gather a larger human-labelled set and keep unknown when uncertain.
- [Optional experiments decision record](verification/optional-experiments/README.md): PDF/CBZ import awaits a measured chapter-preparation-time breakdown; local language-model evaluation awaits device capacity and translation-quality measurements against the existing Transformers.js opus-mt offline path. **Defer** both; no new importer/runtime/dependency is introduced.

</details>
