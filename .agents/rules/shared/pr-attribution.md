## Agent-created pull request attribution

For a new PR actually created by an agent under this adopted rule, add these
repository **GitHub labels**, subject to authorization and the checks below:

- Exactly one `agent-authored` marker.
- An optional `agent:<stable-public-slug>` for the original, publicly named
  primary creating agent (for example `agent:mana`). Omit if unnamed,
  unknown, ambiguous, or nonpublic.
- Exactly one `model:<observed-normalized-id>`, or `model:unknown`.
- Exactly one `harness:<stable-public-slug>`, or `harness:unknown` (for
  example `harness:chatgpt-dot` for the observed ChatGPT Dot harness).

Only use an explicit observation of the actual primary **creator**, not the
reviewer, later contributor, user's account, other co-author, model wish,
routing guess, or the model that reviewed the PR. If the PR is known to be
agent-created but the primary creator cannot be uniquely established, omit
the agent name and use both unknown labels. Human-created PRs, Dependabot,
external contributors and PRs created before the rule's adoption are exempt;
do not retroactively mass-label or relabel another author's PR. If rule
applicability itself is uncertain, report HOLD instead of guessing labels
or claiming exemption. A later agent edit or review does not transfer authorship.

Normalize only explicitly observed, public, non-sensitive values: strip
surrounding ASCII spaces and lowercase ASCII letters. A canonical slug is
1-32 ASCII characters, starts and ends with an alphanumeric character, and
uses only lowercase letters, digits, period, underscore and hyphen internally.
Do not replace punctuation, collapse separators, transliterate, truncate,
invent or guess. Unsupported, unobserved, ambiguous, or nonpublic values
are unknown (omit the optional agent). The reserved slug `unknown` is not
an agent name. When normalization changes an observed public model ID, retain
its exact safe public spelling in the PR body as declared source context;
do not publish unsafe raw content. More detailed public self-declared context
may go in the PR body when useful; do not create cross-product, model-version
history, private account/session/device IDs, personal paths, credential,
prompt or billing labels. A declared label is searchable attribution, **not**
cryptographic identity, model provenance, billing evidence, security proof,
or approval.

Before applying labels, read the exact PR and complete current label snapshot.
The canonical marker and `agent:`, `model:`, `harness:` namespaces are
reserved for this convention. Check their case variants, bare namespaces and
malformed reserved names as conflicts, not unrelated labels. An existing
conflicting, duplicate, unexpected or malformed reserved label must not be
silently accepted or destructively removed. Preserve all unrelated labels and
other authors' labels; report the conflict and obtain explicit authorization
for any correction. Never infer an existing label is true merely because it
was present.

Use authorized existing label definitions and attach only the missing exact
labels. Creating missing definitions requires explicit authorization; do not
create case variants or alter existing definitions/settings without approval.
A complete/current observation of the exact PR and its expected labels
(including required unknown values, without conflicts) is necessary to
report label presence. If it already shows the complete exact set, no
write permission or separate label-definition inventory is needed: no
mutation is required. If a missing label requires a write and its exact
definition or write permission is unavailable, or the complete/current PR
label observation cannot be established, report attribution incomplete
(HOLD for merge readiness under this rule, unless a named applicable
exception is explicitly approved and recorded). A partial/ambiguous write
is not success. Re-read the actual PR labels after an authorized action;
only a complete exact set counts as present. Do not relax the independent
review, CI, signing, merge, or deploy gate. This rule grants no new write
permission or automated action.

The [offline attribution decision checks](../../../verification/pr-attribution/README.md)
exercise the bounded contract without GitHub requests or live label writes.
