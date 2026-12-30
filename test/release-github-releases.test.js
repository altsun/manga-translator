// Targeted wrapper for the offline GitHub Releases verification entry points.
// Each checker contains its own independent oracle, positive/negative controls,
// synthetic fixtures and mutation checks. No network or live release is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function run(executable, args) {
  const result = spawnSync(executable, args, {
    cwd: root,
    stdio: 'inherit',
    timeout: 120000,
    windowsHide: true,
  });
  assert.equal(result.error, undefined, String(result.error));
  assert.equal(result.status, 0, `${executable} ${args.join(' ')} failed`);
}

test('GitHub Release policy admission, idempotency, transaction and mutations', () => {
  run(process.execPath, ['verification/release-github-releases/check-policy.mjs']);
});

test('fixed GitHub Releases adapter transport, credentials and mutations', () => {
  run(process.execPath, ['verification/release-github-releases/check-adapter.mjs']);
});

test('previous release baseline real-Git derivation, controls and mutations', () => {
  run(process.execPath, ['verification/release-github-releases/check-baseline.mjs']);
});

test('staged GitHub Release workflow, handoff and original-run observation', () => {
  run(process.execPath, ['verification/release-github-releases/generate-workflow.mjs', '--check']);
  run(process.execPath, ['verification/release-github-releases/check-workflow.mjs']);
});

test('GitHub Release writer remains staged and installed read-only observer matches review', () => {
  const staged = readFileSync(
    new URL('../verification/release-github-releases/release-github-release.yml', import.meta.url),
    'utf8');
  assert.match(staged, /workflow_run:/u);
  assert.equal(existsSync(new URL('../.github/workflows/release-github-release.yml', import.meta.url)), false);
  const observerActive = new URL('../.github/workflows/release-owner-observation.yml', import.meta.url);
  const observerStaged = new URL('../verification/release-github-releases/release-owner-observation.staged.yml', import.meta.url);
  assert.equal(existsSync(observerActive), true);
  assert.equal(readFileSync(observerActive,'utf8').replaceAll('\r\n','\n'),
    readFileSync(observerStaged,'utf8').replaceAll('\r\n','\n'));
});

test('attested subject bridge synthetic positive and negative controls (normal and -O)', t => {
  const candidates = process.platform === 'win32' ? ['python'] : ['python3', 'python'];
  const python = candidates.find(name => {
    const probe = spawnSync(name, ['--version'], { stdio: 'ignore', timeout: 10000 });
    return probe.status === 0 && !probe.error;
  });
  if (!python) {
    t.skip('Python interpreter unavailable for synthetic bridge fixture');
    return;
  }
  const script = 'verification/release-github-releases/check-attested-subject.py';
  run(python, ['-B', script]);
  run(python, ['-B', '-O', script]);
});

test('served-baseline receipt synthetic trust boundary',()=>{run(process.execPath,['verification/release-github-releases/check-served-baseline-receipt.mjs']);});

test('staged receipt producer/reader, projection and workflow permit only exact immutable identities',()=>{run(process.execPath,['verification/release-github-releases/check-receipt-run.mjs']);});
test('staged receipt transport and cryptographic evidence parser normal/-O',()=>{run('python3',['-B','verification/release-github-releases/check-receipt-transport.py']);run('python3',['-O','-B','verification/release-github-releases/check-receipt-transport.py']);});

test('staged prepare entry refuses invalid hosted context before all source, REST and receipt access',()=>{run(process.execPath,['verification/release-github-releases/check-prepare-entry.mjs']);});

test('read-only owner observer Python contexts refuse before provider or path access',()=>{
  const python = process.platform === 'win32' ? 'python' : 'python3';
  run(python,['-B','verification/release-github-releases/check-owner-bridge-context.py']);
  run(python,['-O','-B','verification/release-github-releases/check-owner-bridge-context.py']);
});
