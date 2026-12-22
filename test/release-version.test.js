import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('release batching and version-only writes satisfy the bounded Git oracle', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../verification/release-version/check.mjs', import.meta.url))],
    { stdio: 'pipe', timeout: 30_000 });
});
