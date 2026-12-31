# Exact issue attribution adoption

Risk L1 (guidance and offline proof only). This consumer adopts only the Agent Ops issue-attribution section at signed central revision 2415ba5ff57e52eb5e72416fa6374fae5c8cb8e7, source Git blob d8b1d6f2425fd84ea6e885cacc1d64b1971081aa. Its exact UTF-8 LF section (3,154 bytes; SHA-256 931e0f18532a6cef64c8c3fb85c104bf547258d819e3bcd93a5bade60f1c9b26) is copied from the literal heading to immediately before the next heading, excluding the inter-section blank line. No internal content or link rewrite. The section's relative proof link resolves to this local adoption proof; AGENTS also links the immutable central behavioral proof.

Consumer base 22d54036774be0ab25c41f89eec1157a69771f15, target fork-main, baseline AGENTS blob c931b182233da36f408065407b1c4705a539ae9e. The pre-adoption canonical PR section at 375b4d6ef149fd72670e6fec854d3d3aefab9951 was compared byte-for-byte with the same PR section at the new source pin; unchanged. Existing consumer AGENTS prefix and prior PR snapshot (where present) remain exact; the old broader Git/verification/reviewer pins are not changed.

## Rerun

Stage the four scoped files (or supply the full committed adoption SHA) in a checkout with the exact base object.

    python -I -B verification/issue-attribution/check.py
    python -I -B -O verification/issue-attribution/check.py

After commit append --revision FULL_ADOPTION_SHA to either command. The checker compares actual Git bytes, not the platform checkout's line endings, checks exact changed-path set, append, source section digest, and preserved prior rule. It requires a clean staged comparison for index mode. The independent literal truth table requires all five properties; 32 bounded combinations, one admit, ten reason controls, five guard-removal mutants. No live issue or label request, no permission, contributor, application, version, release or deployment changes. This bounded adoption proof is not an authenticated runtime issue behavior or security attestation. Canonical behavioral proof is separately pinned in AGENTS.

The AGENTS append includes an explicit prerequisite link to the unchanged existing PR attribution rule; the exact append check detects any removal or modification of that link.

Prior proof runs before adding the explicit prerequisite: Windows normal/optimized PASS (0.703/0.766s); WSL normal/optimized PASS (18.216/1.808s). MT runtime application unchanged; offline locked dependency materialization refused EBADENGINE (required Node >=24 <25, actual 26.13.0). No engine bypass/download; local MT full npm suite NOT RUN, ordinary hosted Node24 gates required. Same bounded counts; final exact checker reruns below in the PR evidence.

Final exact checker (including prerequisite removal negative): all four modes exit 0; 32 worlds/1 admit, FP/FN 0/0, 10 reason controls, 5/5 guard-removal mutants detected. Windows normal/optimized 0.875/0.578s; WSL normal/optimized 6.036/1.485s. Elapsed times are local measurements only; Git object availability required. No real issue writes or live provider acceptance.
