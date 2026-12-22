# Dialogue exception review

`validateRegionTranslation` reports locked-glossary and locked-address warnings.
This flow groups active warnings by speaker/listener pair and chapter arc (the
matching address rule's start/end range, or the current chapter when no rule
matches). The editor sees the matching rule and warning examples in a
cancellable confirmation and can grant an explicit exception to one group.

Exceptions are stored per region as `profileExceptions` entries keyed by the
exact warning code, rule id and message, with an `acceptedAt` timestamp. The
stored region/project metadata and JSON round trips preserve them. Changing a
warning (including rule wording/terms) means its old key no longer applies;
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
