# Flat line-mask pilot (development only)

This experiment does not change runtime cleanup, load a model, contact a
service, or edit a project. The candidate consumes only the 80 development
fixtures, not the reserved 20. It accepts only single-region cases with the
same flat compositor as the unchanged baseline.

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
results separately, with their denominators. Exact source-pixel residue is not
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
  the reserved cases. Do not infer a whole-pipeline gain from the comparison.
