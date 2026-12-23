import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const releaseVerifierTimeout = platform => platform === 'win32' ? 45_000 : 30_000;

function runBoundedNode(args, timeout = releaseVerifierTimeout(process.platform)) {
  return execFileSync(process.execPath, args, { stdio: 'pipe', timeout });
}

test('release verifier wrapper preserves its platform caps and child failures', () => {
  assert.equal(releaseVerifierTimeout('win32'), 45_000);
  assert.equal(releaseVerifierTimeout('linux'), 30_000);
  assert.equal(releaseVerifierTimeout('darwin'), 30_000);
  assert.equal(runBoundedNode(['-e', 'process.stdout.write("done")']).toString('utf8'), 'done');
  assert.throws(() => runBoundedNode(['-e', 'process.stderr.write("fixture rejected"); process.exitCode = 23']),
    error => error.status === 23 && error.stderr.toString('utf8') === 'fixture rejected');
  // A slow child must time out rather than exit normally. Its own short
  // fallback exit also makes this control fail closed if the cap is removed.
  assert.throws(() => runBoundedNode(['-e', 'setTimeout(() => { process.exitCode = 24; }, 500);'], 100),
    { code: 'ETIMEDOUT' });
});

test('release batching and version-only writes satisfy the bounded Git oracle', () => {
  runBoundedNode([fileURLToPath(new URL('../verification/release-version/check.mjs', import.meta.url))]);
});
