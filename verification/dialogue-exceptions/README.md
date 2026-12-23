# Dialogue exception review

`validateRegionTranslation` reports locked-glossary and locked-address warnings.
This flow groups active warnings by speaker/listener pair and chapter arc (the
matching address rule's start/end range, or the current chapter when no rule
matches). The editor sees the matching rule and warning examples in a
cancellable confirmation and can grant an explicit exception to one group.

Exceptions are stored per region as `profileExceptions` entries keyed by the
exact warning code, rule id, message, speaker/listener pair, chapter,
resolved/conflicting rule ids, with an `acceptedAt` timestamp. This binds a
conflict exception to the pair/arc that was reviewed: reassigning a bubble to a
different pair cannot inherit the old approval. Group keys are JSON arrays, so
delimiter characters in imported character ids cannot merge groups, and an
unbounded matching rule is shown as `Chương 1–∞`. The UI group review covers
the active chapter only (so normal active-chapter Undo reverses the whole
group), shows the first four examples plus a count of the rest, commits a
history snapshot before saving, and reports separately whether the workspace
write succeeded; a failed save is not described as durable. The stored
region/project metadata and JSON round trips preserve exception records.
Changing a warning (including rule wording/terms) means its old key no longer
applies;
manual regions remain excluded from profile-change overwrites by the existing
`profileChangeImpact`/`markProfileStale` path, and their warning record and
exception metadata are retained.

Run:

```sh
node verification/dialogue-exceptions/check.mjs
```

The check uses 10 editor-labelled synthetic dialogue cases (compliant,
self/address violations, glossary violation, pro-drop, outside arc, soft rule,
teacher pair, multiple violations) and reports false alarms/misses. It also
checks pair/arc grouping, explicit group exceptions, JSON persistence, and
zero overwritten manual corrections across a profile change.

This is a synthetic development set, not a measurement on production or
independently editor-labelled real pages; replace it with a blind labelled
chapter set before claiming a production false-alarm rate.

## Independent synthetic evaluation

Run `npm run verify:dialogue-exceptions` for the [frozen 80-region evaluation](holdout/README.md).
It separates supplied metadata from manual text edits, counts missing and
extra warning identities and checks for regressions. To reject all editorial
mismatches, including known findings, run the strict check directly:

```sh
node verification/dialogue-exceptions/holdout/check.mjs --strict
```
