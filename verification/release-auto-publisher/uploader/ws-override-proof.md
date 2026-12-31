# Scoped uploader WebSocket remediation

The exact uploader parent is Wrangler 4.176.1 -> Miniflare
5.20261217.0 -> ws 8.23.1 (exact upstream dependency, not a range).
Official stable registry metadata showed Wrangler 4.176.2 and 4.177.0
still pin Miniflare 5.20261217.1, which also pins ws 8.23.1.
The owner approved the scoped npm override only for Miniflare
5.20261217.0 to ws 8.23.4. No general ws override or upstream registry
manifest edit. Revisit when a normal supported parent includes the fix.

Exact automatic OSV diagnostic run 52954826445 at base
cc9dd932a00b7b26633cc3719b0f895ca5efa822, archive
3bb13d1cb42ad78816ea1ca55e6bf72b555686be72995e1f28a39beb660dd307:
four agreeing uploader tuples ws@8.23.1, root no matching tuples,
identity guard global HOLD unchanged.
GHSA-25qv-j4h4-x525 and GHSA-8862-65x6-997w have 8.x fixed
floor 8.23.4; GHSA-rx28-c24h-x234 and GHSA-w7p6-25gg-jppr
have 8.x fixed floor 8.23.2, per the independently retained older public
archive and exact observed tuple IDs. No claim of complete security
clearance or identity-guard resolution.

## Reproduction and scope

- Node 24.22.3 and npm 11.20.0: ordinary offline npm install
  --package-lock-only --ignore-scripts --no-audit --no-fund generated
  the exact single ws row and scoped manifest override. No hand edits
  to lock. 136 rows remain, all other lock bytes reconstructed to
  exact baseline SHA256 b12a77b4a43a2817b2a918ec6c0538f0f08d0af7deda739f6a22ecf009b01388.
- The approved seven missing public tarballs were acquired once, total
  50,500,886 bytes, all locked SHA512 verified; 75 other eligible artifacts
  were already verified in cache. No resolver or install scripts.
  Fresh native frozen npm ci --offline --ignore-scripts --no-audit --no-fund
  succeeded (79 packages), lock unchanged. Earlier cache-only attempt
  ENOTCACHED and partial cleanup EPERM retained separately, not retried
  in that checkout.
- Actual npm ls ws --all --offline shows exactly Wrangler 4.176.1 ->
  Miniflare 5.20261217.0 -> ws 8.23.4, overridden. The ws artifact
  was independently verified (36,752 bytes, locked SHA512).
- Rerun independent graph/byte oracle:
  `node --test test/release-uploader-ws-override.test.js`.
  One exact positive, eleven intentional wrong graph/manifest/lock
  mutations rejected; six literal neighboring-patch cases (24 decisions)
  with FP/FN 0 in this bounded case set.
- Rerun optional installed local compatibility proof only after an
  authorized frozen install in a separate native Windows directory:
  `node verification/release-auto-publisher/uploader/ws-override-smoke.cjs <absolute-fresh-uploader-dir>`.
  Exact manifest/lock bytes checked. Local ws echo, Miniflare v5 worker
  loopback dispatch 200, and Wrangler version-only 4.176.1 pass.
  No external provider; telemetry and worker outbound disabled,
  CLI child isolated environment and JS network APIs refused. This is
  not a real deploy, provider or OS-wide network-isolation proof.
  Initial stale README-era Miniflare fixture failed validation;
  corrected using installed v5 schema, actual rerun passed.
- Existing pure uploader check: `node verification/release-auto-publisher/uploader/check.mjs`
  native success 136 entries and five negative lock controls. POSIX stage
  checks not applicable to Windows; WSL Node unavailable. No Linux
  uploader runtime or hosted release.
- Existing release-specific native suite: 59 tests, 55 passed, four
  intentional Linux-only skips, zero failed. First run had 54 passes
  and one unchanged wrapper exit 9009 because Windows resolved python3
  to an unavailable Store alias. Direct existing Python 3.12 normal/-O
  receipt transport passed; one owner-approved process-only exact
  python3 executable alias (same SHA256
  42ac541168e97dedb9aabd8be335539fc41c682e414b9e8d137b164fb68683b0,
  same Python 3.12.0 base prefix) corrected the environment. The exact
  unchanged test wrapper then passed; no source waiver or global config.
- Existing OSV proof normal/-O and canonical 12/12 each passed offline.
  Its tracked HEAD inventory is deliberately the pre-commit base, not
  a claim that the existing scanner tested the candidate. Direct
  canonical parser and independent literal candidate inventory both
  agree 136 pairs, only ws@8.23.1 -> ws@8.23.4, candidate raw lock
  SHA256 79c496cbfe2e46f7033bbebda42c78c79f2fc9ef362712997eb80cc90493dd24,
  tuple SHA256 23a0c6b9742b43fd8f7ce192b491d16e0cb2822a6944939b2e4b41d1032d5b63.
  The proof in the test file reconstructs the exact old lock byte digest
  and verifies the new ws pin. This is not a scan.


No root lock, release workflow, application version, Cloudflare/Pages
architecture, production, release, scan or hosted CI was changed or
executed in preparing this candidate. Actual hosted acceptance and
global advisory identity HOLD remain separate.
