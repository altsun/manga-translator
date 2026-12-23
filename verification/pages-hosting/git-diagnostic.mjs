// Verification-only, scoped to one synchronous synthetic stage call.
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

export function observe(forward, record) {
  return function (...args) {
    let returned;
    try {
      returned = Reflect.apply(forward, this, args);
    } catch (error) {
      try { record(args, undefined, error); } catch { /* Do not replace the Git error. */ }
      throw error;
    }
    try { record(args, returned, undefined); } catch { /* Do not alter the Git result. */ }
    return returned;
  };
}

export function traceFixtureGit(root, rows, action) {
  const canonicalRoot = realpathSync(root);
  const original = childProcess.execFileSync;
  const observations = [];
  let inventory = [];
  const traced = observe(original, ([cmd, args], output, error) => {
    if (observations.length >= 8 || cmd !== 'git' || !args?.includes('--no-optional-locks')) return;
    const at = args.indexOf('-C');
    if (at < 0 || args[at + 1] !== canonicalRoot) return;
    const flags = args.slice(at + 2);
    const operation = flags.includes('--show-toplevel') ? 'root'
      : flags[0] === 'rev-parse' ? 'revision'
      : flags[0] === 'status' ? (flags.includes('--') ? 'status-after-stage' : 'status-before-stage')
      : flags.includes('ls-tree') ? 'inventory'
      : flags[0] === 'hash-object' ? 'staged-bytes' : null;
    if (operation === null) return;
    const sample = { operation };
    observations.push(sample);
    if (error) {
      sample.exit = Number.isSafeInteger(error.status) ? error.status : null;
      sample.kind = ['ENOENT', 'ETIMEDOUT', 'EACCES', 'EPERM'].includes(error.code)
        ? error.code : 'git-command-failed';
      return;
    }
    const value = String(output).trim();
    if (operation === 'root') {
      try { sample.matches = realpathSync(value) === canonicalRoot; }
      catch { sample.matches = false; }
      if (!sample.matches && process.platform === 'win32') {
        try {
          sample.native = realpathSync.native(value) === realpathSync.native(canonicalRoot)
            ? 'match' : 'mismatch';
        } catch {
          sample.native = 'resolution-failed';
        }
        try {
          const a = statSync(canonicalRoot, { bigint: true });
          const b = statSync(value, { bigint: true });
          sample.identity = !a.isDirectory() || !b.isDirectory() ? 'not-directory'
            : [a.dev, b.dev, a.ino, b.ino].some(id => typeof id !== 'bigint' || id <= 0n)
              ? 'unavailable'
              : a.dev !== b.dev ? 'different-device' : a.ino !== b.ino ? 'different-inode' : 'match';
        } catch {
          sample.identity = 'stat-failed';
        }
      }
    } else if (operation === 'revision') {
      sample.fullId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(value);
    } else if (operation.startsWith('status-')) {
      const records = value ? value.split(/\r?\n/u) : [];
      sample.records = records.length;
      sample.onlyStagingRecords = records.length > 0 &&
        records.every(row => /^\?\? "?(?:\.\/)?\.hosting-dist\.tmp-/u.test(row));
    } else if (operation === 'inventory') {
      inventory = value.split('\0').filter(Boolean);
      sample.entries = inventory.length;
    } else {
      const hashes = value ? value.split(/\r?\n/u) : [];
      const files = flags.slice(flags.indexOf('--') + 1).map(path => {
        const parts = path.split(/[\\/]/u);
        if (parts.at(-2) === 'src') return 'src/' + parts.at(-1);
        return parts.at(-1) === '_headers' ? 'hosting/_headers' : parts.at(-1);
      });
      sample.files = files.length;
      sample.hashes = hashes.length;
      sample.matched = files.filter((path, i) => hashes[i] && inventory.some(row =>
        row.endsWith('\t' + path) && row.split('\t', 1)[0].split(' ').at(-1) === hashes[i])).length;
    }
  });
  try {
    childProcess.execFileSync = traced;
    syncBuiltinESMExports();
    return action();
  } finally {
    childProcess.execFileSync = original;
    syncBuiltinESMExports();
    rows.push(...observations);
  }
}

export function checkObserver() {
  // These witnesses use identity, not the observer's interpretation of Git.
  const result = Buffer.from('synthetic');
  const receiver = {};
  let calls = 0;
  let seen;
  const forward = function (...args) {
    calls++;
    assert.equal(this, receiver);
    assert.deepEqual(args, ['git', ['synthetic']]);
    return result;
  };
  assert.equal(observe(forward, (args, reported) => { seen = [args, reported]; })
    .call(receiver, 'git', ['synthetic']), result);
  assert.equal(calls, 1);
  assert.deepEqual(seen[0], ['git', ['synthetic']]);
  assert.equal(seen[1], result);
  assert.equal(observe(forward, () => { throw new Error('synthetic observer failure'); })
    .call(receiver, 'git', ['synthetic']), result);
  const failure = new Error('synthetic execution failure');
  let reportedFailure;
  assert.throws(() => observe(() => { throw failure; }, (_args, _output, error) => {
    reportedFailure = error;
    throw new Error('synthetic observer failure');
  })(), error => error === failure);
  assert.equal(reportedFailure, failure);
  // A negative control: capture must not leave the global observer installed.
  const original = childProcess.execFileSync;
  assert.throws(() => traceFixtureGit('.', [], () => { throw failure; }), error => error === failure);
  assert.equal(childProcess.execFileSync, original);
}
