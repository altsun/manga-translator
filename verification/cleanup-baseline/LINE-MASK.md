# Flat line-mask pilot (frozen, synthetic only)

This experiment does not change runtime cleanup, load a model, contact a
service, or edit a project. Development used 80 fixtures. The separately
named holdout command below runs only the 20 reserved fixtures. Native PNG
comparison accepts only single-region cases with the same flat compositor
as the unchanged baseline. Routine CI compares only development data.

```sh
node verification/cleanup-baseline/check-line-mask.mjs
node verification/cleanup-baseline/check-line-mask-mutations.mjs
node verification/cleanup-baseline/chromedriver.mjs --line-mask > line-mask-dev.json
```

The last command needs a matching installed Chrome and ChromeDriver (optional
`CHROME_BINARY` and `CHROMEDRIVER` paths). It uses a loopback fixture server,
restrictive CSP and an owned deny proxy, with no model bytes or project data.
The JSON reports mask selections separately from changed PNG pixels. It counts
accepted, missed (would publish incorrect output), and flagged (not published)
results separately, with their denominators. New rows retain each side’s
inpaint counters and reason, so a model boundary, a pipeline skip, a quiet
no-output receipt, and a selector abstention are not mislabeled. Six
known-answer cases and three reporting controls test that distinction in
`check-line-mask.mjs`. Earlier logs predate these added fields. Exact source-pixel residue is not
a measure of legibility; `glyphNotClean` reports a separate cleaned-pixel oracle.

## Method and evidence

- The source-only selector checks connected dark or light marks inside a
  detector box for one geometrically supported horizontal line. It refuses
  low-confidence paper, ambiguous marks, box boundaries and manual-keep
  conflicts. It does not use fixture labels to generate masks.
- An in-memory benchmark twin changes only the shape passed to the existing
  flat fill. The browser checks that no-op tracing gives identical counters
  and decoded PNG pixels, then verifies the same color and counters for the
  candidate and no modifications outside its mask. Cases without an identical
  flat path or with more than one region abstain.
- The bounded coordinate oracle enumerates 32,256 three-glyph scenes across
  polarities, positions and each possible one-pixel keep location. Expected:
  30,336 exact masks and 1,920 refusals. It deliberately rejects three faulty
  selectors (ignored keep, shifted output, ignored box boundary). A separate
  development-fixture check expects no protected selections or missed glyphs
  in the 16 adjacent-art masks. Run results for the reconstructed verifier and
  Chrome are recorded in CI.
- This is synthetic evidence, not a claim about real Japanese lettering,
  detached punctuation, textured balloons, multiple regions, LaMa, mobile or
  unseen real artwork. Do not infer a whole-pipeline gain from the comparison.

## Development decision and frozen holdout gate

Development receipt: Actions run [50576851400](https://github.com/altsun/manga-translator/actions/runs/50576851400),
Chrome 158.0.8127.88 on Linux x64, PR head `434972f` (the checkout merge
commit adds no file changes). All 80 development cases reported an outcome;
only 32 are paired flat PNG comparisons. Candidate selector p95 was 0.90 ms across
all 80, not end-to-end or a speed comparison.

| Dev category | Existing: accepted / missed / flagged | Candidate: accepted / missed / flagged | Paired result |
| --- | --- | --- | --- |
| Adjacent art | 0 / 16 / 0 | 16 / 0 / 0 | Protected damage 1,688 → 0; residue 0 → 0 |
| Plain | 16 / 0 / 0 | 16 / 0 / 0 | No damage or exact residue in either |
| Overlap | 16 / 0 / 0 | 0 / 0 / 16 | Candidate abstains; fallback remains untested |
| Reversed | 0 / 0 / 16 | 0 / 0 / 16 | No identical flat output |
| Screentone | 0 / 0 / 16 | 0 / 0 / 16 | No comparable output |

**Decision:** advance only to a frozen synthetic holdout. The selector Git blob
`00ed80759d1af3a24be175e443cc3bb7c0ac5ee5` is byte-identical to the development
receipt. No threshold or selector changes use reserve outcomes. Before looking
at the next results, require all four reserved adjacent-art and all four plain
crops to be comparable and accepted, with no modified protected pixel and
no more than 0.5% exact original-ink residue in each crop. Other categories
are not credited as passed when they abstain; any unexpected comparable
regression blocks promotion. If the gate fails, record a revision decision and
keep these fixtures as regression evidence, rather than tuning or reusing them
as a blind reserve for another candidate.

```sh
node verification/cleanup-baseline/chromedriver.mjs --line-mask-holdout > line-mask-holdout.json
```

This is not an integration decision. A future product gate would also need
read-only real-page tests and evidence the existing route remains unchanged
whenever the new selector abstains.

## Reserved receipt and decision

Actions [50577068634 / job 156061729774](https://github.com/altsun/manga-translator/actions/runs/50577068634/job/156061729774),
PR HEAD `dbc9e68`, checkout `e64c8ba` (zero file diffs from the PR head),
Chrome 158.0.8127.88 Linux x64. Development and reserved outputs of that
run reported the same selector SHA-256 `8f1b70666422366eeed525b858aa5623a48ca995ecd211075400b118f0008b80`.

- Adjacent art: **4/4** candidate accepted, compared with **0/4** before.
  Protected damage **426 → 0** among 13,874 protected pixels; no exact
  original-ink residue in 324 labelled glyph pixels. Every candidate crop
  independently passed the published thresholds.
- Plain: **4/4** accepted by both, with zero damage and exact residue.
- Overlap, reversed and screentone: **12 abstentions**, not counted as passes.
  Only eight paired flat PNGs are comparable. No model, peak-memory bench,
  real-project check or application fallback was run.

**Advance to read-only real-page validation; defer production integration.**
The reserved set was measured once under the checked-in preregistered gate.
The optional local command remains rerunnable, but routine CI no longer
runs candidate comparisons on reserved data.
