# Independent manual-edit follow-up probes

The reviewer froze the 24 synthetic rows and their expected listener roles
before running the follow-up implementation (local label-only commit
`c322927801d6797af2ae68603d12f1bed88f857b`, SHA-256
`15894f3aa1f4c54052cf689f7c31068ee2c3a373e42a7543532bfb5fe63f901c`).
This is a separate corpus; no existing labels or hashes were edited.

```sh
node verification/manual-pronoun-edit/followup-review/review.mjs . > reviewer-after.json
node verification/manual-pronoun-edit/followup-review/review.mjs \
  /path/to/checkout/of/7c0dc8b > reviewer-before.json  # expected nonzero
node verification/manual-pronoun-edit/followup-review/compare.mjs reviewer-before.json reviewer-after.json
```

The oracle is the human-labelled file, not the implementation's recognition
rules. The checker imports the real role inference and runs the real input
handler plus validator under two distinct stale metadata seeds. Both seeds
must give identical warning sets. The 19 required cases gate these probes;
the five exploratory cases report coverage gaps and do not silently count
an unverified warning as a detected violation. This is not a benchmark of
general translation accuracy. The Playwright witness independently checks
persistence, reload and export/import on the actual UI.

The reviewer also found an embedded reflexive counterexample on the initial
follow-up candidate. Three supplemental rows in `reflexive-followup.psv`
were frozen before the correction (local label-only commit `31e4a83`,
SHA-256 `7744506ccfff17ca781826877765b36c5054bacf6382d5eee7276c5e889deba0`).
They prevent inventing a speaker violation from `mình` used for the listener
or a third person and retain self evidence when the speaker is clear.
