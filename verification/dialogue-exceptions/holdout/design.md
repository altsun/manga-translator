# Frozen design, 2026-12-22

Primary evaluation uses 80 new synthetic regions with aligned explicit speaker
and listener terms. Replay those same regions through the manual text input
callback with unchanged pair and chapter. Use the same editorial gold for both.
The replay measures information loss, not another 80 independent examples.
The 4 supplementary ta/tao probes follow inspection of the implementation.
Report separately. Never pool probes, formal states, controls or development
cases into the primary denominator.

Before any detector run, fix labels, semantic annotations and inputs. S/L are
direct self/listener violations of a locked style sheet. A dash is absence.
Ignore third persons, classifiers, mentions and embedded speakers. Do not
penalize pro-drop. R/B require the named referent in English to be translated
by its aligned locked Vietnamese name (case insensitive). Adjacent letters
within another word do not trigger a match. A homograph elsewhere cannot
satisfy a missing name. O is soft. These are editorial choices for this
fixture, not universal rules or a claim about the documented API contract.

Count any-warning per region, address-only per region, glossary-only per
region and individual S/L/R/B decisions by rule. Count an exact set only if
all required identities match and there are no extras. No post-hoc exclusions.
Freeze checks use UTF-8 with LF. This is a local commitment, not a timestamp
attestation or independent human adjudication.
