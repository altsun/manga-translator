# Manual address role scope

Run offline with Node.js: `node verification/manual-address-scope/check.mjs`.
The same check is included in `npm run verify:dialogue-exceptions` and therefore
`npm run verify:formal`.

## Properties and controls

This follow-up to PR #53 separates independent observations:
- English possessive `your` is not evidence that a bare object is a direct
  address. A corroborated Vietnamese title + name is a noun phrase even when
  an independent `you` occurs elsewhere. An explicit Vietnamese possessive
  `của` still permits a genuine role warning.
- An embedded Vietnamese subject requires both an anchored predicate and an
  aligned source subject. Uncorroborated plausible roles emit an unverified
  warning rather than a violation or being counted as omitted. Embedded
  reflexive “mình” likewise needs independent evidence of the speaker as the
  embedded subject; a third-party or second-person reflexive is not evidence
  of a first-person mismatch. Quoted roles
  do not supply direct speech evidence.
- A confirmed role only creates a mismatch under the active locked arc and
  comparison is not influenced by stale applied terms.

The finite oracle is declarative: the role/state is attached to each sentence
construction before substitution. It does not use the recognizer or reuse its
lexical rules. The test enumerates 16 constructions × 3 names × 4 terms × 2
Unicode forms (384), and executes the validator across 3 chapter scopes × 2
opposing stale-metadata states (2,304). Four explicit embedded-self witnesses cover both attributed and ambiguous
reflexives. The seven source mutants must each compile
and return a differing result for a previously passing witness; deleting a test
or replacing a meaningful warning with an unverified warning is not success.
The existing 80-case and 120-case frozen corpora and their hashes are unchanged.

This is a bounded recognition contract, not Vietnamese grammar coverage or a
production accuracy estimate. Unsupported word order, casing conventions,
named entities, quoted/reported perspective, sentence alignment and languages
other than the covered synthetic source patterns can yield abstention or misses.
Proper name recognition relies on corroboration from the source. This verifier
does not exercise browser storage; use the separate browser acceptance check.
