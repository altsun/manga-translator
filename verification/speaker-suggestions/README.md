# Speaker suggestion evaluation (prototype)

`src/speaker-suggestions.js` is an intentionally conservative evaluation model
separating **speaker attribution** from **listener inference**:

- speaker suggestions use panel reading order (top-to-bottom, right-to-left)
  when enabled, a single-character panel, or an alternating two-character turn
  context; otherwise they abstain;
- listener inference is a separate suggestion field (previous speaker in a
  two-character turn) and independently returns unknown;
- off-panel speech, group speech, multi-character panels, missing context and
  non-dialogue text abstain as their own reasons; narration is labelled as a
  narrator role, never as a character listener.

## Synthetic editor-labelled set

`fixtures.json` contains 12 labelled regions across 10 shuffled panels: normal
turn-taking, a single-character panel, an off-panel line, a three-character
panel, narration, group speech and a context gap. It is a synthetic development
set, not a human-labelled production chapter.

Run:

```sh
node verification/speaker-suggestions/check.mjs
```

## Measurements

With panel order enabled (threshold 0.8):

| Field | Total | Answered | Correct | Accuracy on answered | Abstained | Abstention rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Speaker | 12 | 6 | 6 | 1.0 | 6 | 0.5 |
| Listener | 12 | 1 | 1 | 1.0 | 11 | 0.9167 |

With panel order off, the same set answered more and made more errors
(speaker 8 answered / 7 correct, listener 3 / 2); panel order therefore improved
precision here only by abstaining more, including clearing the turn context
after any abstained region. This tiny synthetic set is not evidence for a
production benefit. Listener inference was much less willing to answer than
speaker attribution and is evaluated separately rather than being folded into a
speaker success number.

## Decision

**Do not apply suggestions to address rules yet.** Keep unknown for uncertain
cases, do not auto-fill speaker/listener assignments, and gather a larger
editor-labelled real-page set including off-panel and group speech before
recommending any rule. The model outputs suggestions/reasons only; it does not
mutate project regions or address rules.
