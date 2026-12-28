# Exact shared screenshot-policy adoption

Canonical source: [Agent Ops merged rule](https://github.com/altsun/agent-ops/blob/28ce57b54b022b04572abd018be936395418f13a/catalog/rules/core/verification.md), Git blob `342cb5bcf6cf8a1dd880ba7d22f8315dfdc7f65a`.
Consumer base: `32871e502321809c466b0d054f6b44a39b267433` (fork-main); previous source revision `cf45125c85b0ed0639bea990ed99b67ebdc015d8` and canonical blob `50035f0dd5e8453e4c2f9b0d0dd5508f4b05aa85`.

Risk L2 shared-policy adoption; exactly one old source SHA in AGENTS changes to the new immutable SHA. Copied snapshot must have the exact new canonical blob; old snapshot must have the exact old blob. Existing Git attribution pin and all other AGENTS bytes are preserved. Exact allowed diff is the pin, snapshot, and this evidence pair; historical receipts and runtime/CI files are unchanged.

The canonical [finite model and receipt](https://github.com/altsun/agent-ops/tree/28ce57b54b022b04572abd018be936395418f13a/verification/shared-rule/ui-screenshot-evidence) cover 6,144 worlds, 13 known-answer witnesses and 13 modeled mutants; unchanged canonical bytes allow reuse. The local checker derives expected paths and source SHA/blob from the reviewed source and base, compares exact Git blobs and the single-token AGENTS relation, and exercises independently specified rejection outcomes for missing/extra paths, stale/wrong pin, altered local guidance, stale/tampered/new and drifted-old snapshot. No data, screenshots, browser, runtime or production behavior tested. No visual UI change; screenshots not applicable. No overall security/CI/deployment/adoption beyond this repo claimed.

Replay from the candidate checkout:
- `python -I -B verification/shared-rule-ui-screenshot-adoption/check.py HEAD` (signed candidate commit; use `--staged` before commit).
- `python -I -B -O verification/shared-rule-ui-screenshot-adoption/check.py HEAD` must exit 1.

Native Windows Python 3.12.0 receipt (staged candidate, before commit):
Normal exit 0; optimized exit 1 (expected assertion-mode guard).

```json
{"agent_blob": "9349562028b27977860fa4037328829b7f31f7c3", "base": "32871e502321809c466b0d054f6b44a39b267433", "changed_paths": [".agents/rules/shared/verification.md", "AGENTS.md", "verification/shared-rule-ui-screenshot-adoption/README.md", "verification/shared-rule-ui-screenshot-adoption/check.py"], "controls": ["missing-diff-path", "extra-historical-path", "stale-pin", "wrong-pin", "tampered-existing-guidance", "stale-snapshot", "tampered-snapshot", "drifted-old-snapshot"], "limits": "local policy identity only", "negative": 8, "positive": 1, "snapshot_blob": "342cb5bcf6cf8a1dd880ba7d22f8315dfdc7f65a", "source": "28ce57b54b022b04572abd018be936395418f13a", "source_blob": "342cb5bcf6cf8a1dd880ba7d22f8315dfdc7f65a", "status": "PASS"}
```
