# Offline browser witness for manual Vietnamese address warnings

Risk: Agent Ops L3 because identifying uncertainty must survive storage and
archive round trips; no claim is made about production language accuracy. The
Agent Ops rules used were catalog/rules/core/{git,verification}.md at upstream
db1bcba1cf0794a03d5490b7b473c0b172ee2550. The Manga Translator source tree
did not provide a tracked Agent Ops pin, so that source was explicitly pinned
for this review rather than attributed to the repository.

Use an installed Python Playwright and local Chromium, and the repository's
pinned JSZip 3.10.2 asset from an already populated node_modules (or LOCAL_JSZIP
to that asset). No downloads are needed by this command. Start from fork-main
d86dc1d774f100fb1e88b1378051e120bdfefe95, tree
cae4e9ad77bc04802c9b51f39e43a74567159760.

```sh
CHROMIUM=/path/to/chromium python verification/manual-pronoun-browser/check.py
CHROMIUM=/path/to/chromium python verification/manual-pronoun-browser/check.py \
  --baseline --source-root /path/to/clean/d86dc1d-checkout
npm run verify:dialogue-exceptions
```

The fresh browser context serves only the synthetic canvas, app HTML, checked
source and the pinned JSZip asset through intercepted loopback routes.
Decorative remotely hosted fonts/icons are stripped; all external requests
are blocked. The script selects real region UI, fills the real textarea,
reads persisted records through IndexedDB, reloads the UI, downloads a real
.mtproj through the menu, opens the download through the actual file input,
then verifies that correcting a violation persists without reusing stale
terms. No production extension, user cache, private pages or API is used.

Intentional omission is warning-free. An ambiguous embedded term may report
an unverified role but not a confirmed violation or an acceptable exception.
The known-bad clean baseline is required to lose both explicit mismatches
in the browser scenario. The original 80-case holdout remains byte-for-byte
frozen, and its historical 32/32 address misses are reproduced by running its
own evaluator on the clean base. Metrics and the independent known-answer
oracle are in verification/manual-pronoun-edit; the browser witness is
not a substitute for independent labels or finite-state verification.

Tested Linux Node 24.24.0, Python 3.12.16, Chromium 158.0.8127.0. Only
the represented local import/export, persistence and editor interactions are
covered; no interrupted write, large workspaces, real OCR, or language-wide
pronoun inference is claimed.
