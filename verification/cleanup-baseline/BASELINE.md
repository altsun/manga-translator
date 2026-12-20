# First P0 baseline receipt

Source cleanup revision: `e4285854720b5d1eb296dbb5b49e388cf81435df` (no cleanup code changes). [Hosted run 50575138510](https://github.com/altsun/manga-translator/actions/runs/50575138510/job/156055711633), PR head `aa25cd4801a49a9e7098f7193bf06f3496b99008`, GitHub tested merge ref `07bd40c40570afa8b0c5c1c336dc7bb254f7425d`, clean source worktree. Corpus SHA-256: `ff9bff3aede1144d41438cd9ae11d60ee9008dc0ef1a979def0ad37ad1091b9b`.

Run `npm run verify:cleanup-baseline` and `npm run verify:cleanup-browser -- --split all`. Chrome 158.0.8127.88, Linux x64, four logical processors as reported by the browser. Lossless Canvas-to-PNG measurements only. The CI job log retains all 100 per-crop rows.

| Category | Accepted | Flagged | Missed | Residual glyph pixels | Changed protected pixels | Reverse scored | Restored on reverse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| adjacent-art | 0 | 0 | 20 | 0 | 2114 | 0 | Not measured |
| overlap | 20 | 0 | 0 | 0 | 0 | 20 | 0 |
| plain | 20 | 0 | 0 | 0 | 0 | 0 | Not measured |
| reversed | 0 | 20 | 0 | Not measured | Not measured | 0 | Not measured |
| screentone | 0 | 20 | 0 | Not measured | Not measured | 0 | Not measured |

Development: 32 accepted, 32 flagged, 16 missed. Reserved: 8 accepted, 8 flagged, 4 missed. Combined: 40 accepted, 40 model-required, 20 missed. For this one runner, median forward pipeline time was 1.5 ms and p95 was 4.7 ms (nearest rank), including early model-required exits and excluding PNG encoding/decoding. These values do not estimate interactive or real-page latency. Peak memory, WASM/WebGPU inference and real artwork were not measured.

**Decision: adopt the benchmark, not a mask change.** All 20 adjacent-art cases would automatically publish but changed protected pixels (2,114 in total). Prioritize a line-aware mask experiment there, keep reconstruction fixed and make no claim about the 40 model-required cases. Freeze candidates before scoring the reserved split. Refuse a candidate that sacrifices measured coverage to pass by abstention or restores erased glyphs in reverse order. This is a synthetic baseline, not an assertion that the same damage occurs on every real page.
