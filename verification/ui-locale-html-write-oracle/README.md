# Locale application plain-text DOM-write oracle

Risk L2 test-only robustness follow-up, references #143/#144 and exact
review comment [8294613570](https://github.com/altsun/manga-translator/pull/144#issuecomment-8294613570).
The current runtime does not contain the reported defect. This corrects the
test oracle, not application behavior. No version, source, HTML, workflow,
dependency, UI or release changes.

Base fork-main 104e38bb70d4c530e8bbaeca9db9b42a502e46ba,
tree 17a645ec77ffe83d370fe3d10dcf8863311b16fe. The previous source regex
removed apparent comments before checking for innerHTML. On the reviewer
examples a string containing a double slash or paired block-comment
markers masked an actual subsequent innerHTML assignment. Real explanatory
comments should not fail the contract. Do not implement a general JavaScript
lexer using another regex.

## Invariant and independent bounded oracle

For this fixture universe, invoking the actual applyUiLocale must only
perform the expected plain text/attribute operations and must not assign
innerHTML to any observed DOM target. Define the bounded universe as 19
keys (the exact 17 batch-3 entries plus known menu.save and an unknown
synthetic HTML-sensitive string), 3 requested locales (en, vi, invalid
fallback), 6 target paths per key (plain element, existing icon text,
icon-only append, title, placeholder, aria-label), plus 2 language/return
checks per locale. This yields 348 independently counted behavior checks
per world. The expected value for menu.save and the unknown synthetic
literal is a direct independent literal; the other values use the existing
catalog lookup as an input, not the DOM application result. Explicit
checks preserve icon identity, text node identity, append count, and
unchanged containing text for icon paths. Existing catalog translation,
static markup, key coverage and batch-4 whitespace tests remain unchanged.

The DOM double records writes on its own innerHTML setters, independent of
source spelling, without interpreting HTML. The actual unchanged module
uses textContent, createTextNode/append or setAttribute. Those observed
paths do not invoke the setter. An injected real assignment must invoke
the setter even when preceded by comment-like string literals. This is an
exhaustive comparison over the declared finite paths and source worlds,
not proof for arbitrary JavaScript, unmodeled branches, other HTML sinks,
browser parser behavior, or general XSS absence. The fixture intentionally
allows the original text write after each mutation; detection therefore
depends on the independent write counter, not a missing translation.

Nine actual module worlds are tested in memory: unchanged, a line comment,
a harmless slash-containing literal, a block comment, both concrete
reviewer masking defects, bracket-property write, icon-branch write and
attribute write. Exact independent expected forbidden assignment counts
are 0,0,0,0,57,57,57,114,171. The first four accepted worlds and all five
rejected worlds establish non-vacuity; FP/FN 0/0. There are 3,132 behavior
comparisons across these worlds, all matching, in addition to the actual
imported entry's 348 checks. The two historical masking mutations are
executed at the original unique assignment site and detect actual writes,
rather than static token matching. Each module instance is imported only
from the exact self-contained local source with the literal inert mutation;
no external module or real data is fetched. No program or fixture writes
to any real DOM or network destination.

## Reproduce and actual evidence

From the repo root using existing supported Node:

    node --test test/ui-locale.test.js test/ui-locale-regression.test.js

Native Windows previously verified Node 24.22.3 and existing Node 26.13.0
each passed 30/30 tests (0 failed, 0 skipped), including all nine source
worlds, five negative mutations detected, exact counts and FP/FN 0/0.
Existing locale-regression controls for storage and literal warnings also
passed. WSL native Node was not available on PATH or checked existing
supported locations: Linux suite NOT RUN (no installation/download).
Full suite/formal pipeline and hosted CI NOT RUN; targeted regression is
the relevant local lane and routine CI remains a separate gate. There is
no visible UI change, so screenshot evidence is not applicable; previous
#144 screenshot evidence is unchanged. No actual manga/provider data,
secrets, remote write, runtime or production action.

Independent designated Astra source review: exact candidate tree
edf3759eb94608444122bd14c96c8f3e699935fc, independently verified 61 source
blobs, reproduced both historical comment-strip false accepts, and replayed
all nine actual source worlds. Existing cloud Linux Node 24.24.0 targeted
suite 30/30 passed, no installation/download. This is the independent
Linux lane, not native WSL; native WSL remains NOT RUN. This factual receipt
is appended without changing executable test or application source.
