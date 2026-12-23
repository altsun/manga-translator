import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isReleaseChange, matchesKnownAllocation, nextPatch, writeVersionFiles } from '../../scripts/prepare-release.mjs';

// Independently projected from the public merged #62 PR and exact commit
// receipts, not from the matcher under test. Promotion authority is always false.
const knownAllocation = {
  commit: '16477c630f29aa1b7ff108716c51c4828771e61c',
  parent: '2ff20ca201151794be767755872ada90123fddbb',
  tree: 'ab6510168e258b93418047573c5800c02c30a53e',
  version: '0.14.108',
  subject: 'chore(release): bump version to 0.14.108 (#62)',
};
const knownTuple = [true, ...Object.values(knownAllocation)];
const swapped = [false, '1'.repeat(40), '2'.repeat(40), '3'.repeat(40), '0.14.109',
  'chore(release): bump version to 0.14.108 (#63)'];
function assertAllocationMatcher(matcher) {
  for (let mask = 0; mask < 64; mask++) {
    const tuple = knownTuple.map((v, bit) => mask & (1 << bit) ? swapped[bit] : v);
    assert.equal(matcher(...tuple), mask === 0, `historical allocation minus evidence mask ${mask}`);
  }
}
assertAllocationMatcher(matchesKnownAllocation);
for (const omit of [0, 1, 2, 3, 4, 5]) {
  assert.throws(() => assertAllocationMatcher((...args) => matchesKnownAllocation(
    ...args.map((v, i) => i === omit ? knownTuple[i] : v))), { code: 'ERR_ASSERTION' });
}
for (const subject of [
  'prefix chore(release): bump version to 0.14.108 (#62)',
  'chore(release): bump version to 0.14.108 (#62) extra',
  'chore(release): bump version to 0.14.108 (#062)',
  'chore(release): bump version to 0.14.108 (#62) (#63)',
  'chore(release): bump version to 0.14.108 (#62) ',
]) assert.equal(matchesKnownAllocation(...knownTuple.slice(0, -1), subject), false);

const population = ['README.md', 'docs/build.txt', 'test/spec.mjs', 'src/main.js',
  'src/AGENTS.md', '.agents/guide.md', '.github/workflows/ci.yml', 'unclassified',
  'verification/optional-experiments/README.md', 'verification/release-version/check.mjs',
  'src/runtime-input.md', 'verification/fixtures/example.md'];
const releasePaths = new Set([2, 3, 6, 7, 9, 10, 11]); // Independent path inventory for this finite model.
const expectedSets = Array.from({ length: 2 ** population.length }, (_, state) =>
  population.filter((_, i) => Math.floor(state / (2 ** i)) % 2 === 1 && releasePaths.has(i)));
const observed = classify => expectedSets.map((_, state) => population.filter((p, i) =>
  (state & (1 << i)) && classify(p)));
assert.deepEqual(observed(isReleaseChange), expectedSets);
for (const mutant of [() => true, () => false, p => !p.startsWith('test/') && isReleaseChange(p),
  p => p.startsWith('verification/') || isReleaseChange(p),
  p => !p.endsWith('.md') && isReleaseChange(p)]) {
  assert.notDeepEqual(observed(mutant), expectedSets);
}
assert.equal(nextPatch('2.8.9999999999999999'), '2.8.10000000000000000');
assert.throws(() => nextPatch('1.02.3'));
assert.throws(() => nextPatch('1.2.3-beta.1'));

// Independent fault oracle: any destination changed by the forward attempt must end
// with its original bytes, unless its own recovery failed and was explicitly reported.
const fileNames = ['package.json', 'package-lock.json', 'src/version.js'];
function rollbackScenario(subject, failAt, partial, denied) {
  const original = fileNames.map(path => Buffer.from(`old:${path}`));
  const updated = fileNames.map(path => Buffer.from(`new:${path}`));
  const bytes = original.slice();
  const attempted = [];
  const restores = [];
  const failure = Error('injected forward failure');
  const io = {
    read: path => bytes[fileNames.indexOf(path)],
    write: (path, value) => {
      const i = fileNames.indexOf(path);
      if (value === original[i]) {
        restores.push(i);
        if (denied & (1 << i)) throw Error('injected restore failure');
      } else {
        attempted.push(i);
        if (i === failAt) {
          if (partial) bytes[i] = Buffer.from('truncated');
          throw failure;
        }
      }
      bytes[i] = Buffer.from(value);
    },
  };
  let error;
  try { subject(fileNames, original, updated, io); } catch (caught) { error = caught; }
  return { original, updated, bytes, attempted, restores, error, failure };
}

function assertRollback(subject, failAt, partial, denied) {
  const { original, updated, bytes, attempted, restores, error, failure } =
    rollbackScenario(subject, failAt, partial, denied);
  const indexes = fileNames.map((_, i) => i);
  if (failAt === -1) {
    assert.deepEqual(attempted, indexes);
    assert.deepEqual(restores, []);
    assert.deepEqual(bytes, updated);
    assert.equal(error, undefined);
    return;
  }
  assert.deepEqual(attempted, indexes.slice(0, failAt + 1));
  assert.deepEqual(restores.slice().sort(), indexes.slice(0, failAt + 1));
  const incomplete = indexes.filter(i => (i < failAt || i === failAt && partial) && denied & (1 << i));
  assert.deepEqual(indexes.filter(i => !bytes[i].equals(original[i])), incomplete);
  if (incomplete.length) {
    assert.equal(error.cause, failure);
    assert.match(error.message, /Release write failed: injected forward failure; rollback incomplete:/);
    for (const i of indexes) assert.equal(error.message.includes(`${fileNames[i]}:`), incomplete.includes(i));
  } else {
    assert.equal(error, failure);
  }
}

let rollbackStates = 1;
assertRollback(writeVersionFiles, -1, false, 0);
for (const failAt of [0, 1, 2]) {
  for (const partial of [false, true]) {
    for (let denied = 0; denied < 2 ** (failAt + 1); denied++) {
      assertRollback(writeVersionFiles, failAt, partial, denied);
      rollbackStates++;
    }
  }
}
// Mutation control: the replaced implementation aborted on the first failed restoration.
function stopAtFirstRestoreFailure(paths, original, updated, { write }) {
  const attempted = [];
  try {
    for (const [i, path] of paths.entries()) {
      attempted.push(i);
      write(path, updated[i]);
    }
  } catch (error) {
    for (const i of attempted.reverse()) write(paths[i], original[i]);
    throw error;
  }
}
for (const failAt of [1, 2]) {
  assert.throws(() => assertRollback(stopAtFirstRestoreFailure, failAt, false, 1 << failAt),
    { code: 'ERR_ASSERTION' });
}

const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-version-')));
const toolsRoot = realpathSync(mkdtempSync(join(tmpdir(), 'release-version-tools-')));
const emptyConfig = join(toolsRoot, 'empty.gitconfig');
writeFileSync(emptyConfig, '', { flag: 'wx', mode: 0o600 });
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/iu.test(name)));
Object.assign(gitEnv, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: emptyConfig,
  GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
const entry = fileURLToPath(new URL('../../scripts/prepare-release.mjs', import.meta.url));
const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=Fixture',
  '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false',
  '-c', 'core.hooksPath=.git/no-hooks', ...args], { encoding: 'utf8', env: gitEnv }).trim();
const write = (path, contents) => {
  const f = join(root, path);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, contents);
};
const json = value => JSON.stringify(value, null, 2) + '\n';
const read = path => readFileSync(join(root, path), 'utf8');
// Test-only memoization of Git observations addressed exclusively by full
// object IDs. The disposable fixture has no concurrent writer and the planner
// disables replacement objects. No runtime/module shipped to users uses this.
function immutableQuery(args) {
  const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
  const full = value => typeof value === 'string' && oid.test(value);
  const allFull = values => values.every(full);
  const [cmd, ...rest] = args;
  switch (cmd) {
    case 'rev-parse':
      return rest.length === 1 && /(?:\^1|\^\{tree\})$/u.test(rest[0]) &&
        full(rest[0].replace(/(?:\^1|\^\{tree\})$/u, ''));
    case 'rev-list':
      return (rest.length === 3 && rest[0] === '--parents' && rest[1] === '-n1' && full(rest[2])) ||
        (rest.length === 3 && rest[0] === '--first-parent' && rest[1] === '--max-count=129' &&
          rest[2].split('..').length === 2 && allFull(rest[2].split('..')));
    case 'merge-base':
      return rest.length === 3 && rest[0] === '--is-ancestor' && allFull(rest.slice(1));
    case 'show':
      return (rest.length === 3 && rest[0] === '-s' && rest[1] === '--format=%s' && full(rest[2])) ||
        (rest.length === 1 && full(rest[0].split(':')[0]) &&
          ['package.json', 'package-lock.json', 'src/version.js'].includes(rest[0].split(':')[1]) &&
          rest[0].split(':').length === 2);
    case 'ls-tree':
      return rest.length === 3 && full(rest[0]) && rest[1] === '--' && rest[2] === 'scripts/prepare-release.mjs';
    case 'diff': {
      const separator = rest.indexOf('--');
      if (separator < 2 || !allFull(rest.slice(separator - 2, separator))) return false;
      const options = rest.slice(0, separator - 2);
      const paths = rest.slice(separator + 1);
      const exact = (actual, expected) => actual.length === expected.length &&
        actual.every((part, i) => part === expected[i]);
      return (exact(options, ['--no-ext-diff', '--name-only', '--no-renames', '-z']) && paths.length === 0) ||
        (exact(options, ['--summary', '--no-ext-diff', '--no-renames']) && paths.length === 0) ||
        (exact(options, ['--no-ext-diff', '--name-only']) &&
          exact(paths, ['package.json', 'package-lock.json', 'src/version.js']));
    }
    default:
      return false;
  }
}
const fixtureOid = 'a'.repeat(40);
assert.equal(immutableQuery(['show', fixtureOid + ':package.json']), true);
for (const command of [
  ['rev-parse', '--verify', 'HEAD^{commit}'], ['status', '--porcelain=v1'],
  ['show', 'HEAD:package.json'], ['show', fixtureOid + ':src/main.js'],
  ['diff', '--no-ext-diff', '--name-only', fixtureOid, 'HEAD', '--'],
  ['diff', '--no-ext-diff', '--name-only', fixtureOid, fixtureOid, '--', 'src/main.js'],
  ['rev-list', '--first-parent', '--max-count=129', fixtureOid + '..fork-main'],
  ['diff', '--no-ext-diff --name-only', fixtureOid, fixtureOid, '--',
    'package.json', 'package-lock.json', 'src/version.js'],
  ['mktree'],
]) assert.equal(immutableQuery(command), false, command.join(' '));

const bridge = join(toolsRoot, 'fixture-native-git.mjs');
writeFileSync(bridge, `
import { execFileSync } from 'node:child_process';
${immutableQuery.toString()}
const cache = new Map();
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/iu.test(name)));
Object.assign(gitEnv, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: ${JSON.stringify(emptyConfig)},
  GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
export const counts = { hits: 0, immutable: 0, fresh: 0 };
export function cachedGit(file, args, options) {
  if (file !== 'git' || args[0] !== '--no-replace-objects' || args[1] !== '-C' ||
      args[2] !== ${JSON.stringify(root)} || !immutableQuery(args.slice(3))) {
    counts.fresh++;
    return execFileSync(file, args, { ...options, env: gitEnv });
  }
  const key = JSON.stringify(args);
  if (cache.has(key)) {
    counts.hits++;
    return cache.get(key);
  }
  counts.immutable++;
  const value = execFileSync(file, args, { ...options, env: gitEnv }); // errors and unknown reads are never cached
  cache.set(key, value);
  return value;
}
`);
const { counts } = await import(pathToFileURL(bridge));
const fixtureEntry = join(toolsRoot, 'prepare-release-fixture.mjs');
const uncachedEntry = join(toolsRoot, 'prepare-release-uncached.mjs');
const pristine = readFileSync(entry, 'utf8');
const useFixtureReceipt = (record) => {
  const gitImport = "import { execFileSync } from 'node:child_process';";
  const bind = source => {
    if (!record) return source;
    const start = "const historicalAllocation = Object.freeze({";
    assert.equal(source.split(start).length, 2, 'one record to rebind in the disposable test copy');
    const [before, rest] = source.split(start);
    const end = rest.indexOf('});');
    assert.ok(end > 0);
    return before + 'const historicalAllocation = Object.freeze(' +
      JSON.stringify(record) + ');' + rest.slice(end + 3);
  };
  const exact = bind(pristine);
  const source = exact.replace(gitImport, 'import { cachedGit as execFileSync } from ' +
    JSON.stringify(pathToFileURL(bridge).href) + ';');
  assert.notEqual(source, exact, 'one test-only adapter for native immutable Git reads');
  writeFileSync(fixtureEntry, source);
  writeFileSync(uncachedEntry, exact);
};
useFixtureReceipt();
let invocation = 0;
let nativeParityCount = 0;
const nativeCli = (...args) => spawnSync(process.execPath, [uncachedEntry, ...args],
  { cwd: root, encoding: 'utf8', env: gitEnv, timeout: 10_000 });
const node = async (...args) => {
  const entryUrl = pathToFileURL(fixtureEntry);
  entryUrl.searchParams.set('fixture', String(++invocation));
  const original = { argv: process.argv, cwd: process.cwd(), exitCode: process.exitCode,
    log: console.log, error: console.error };
  let stdout = '', stderr = '';
  try {
    process.argv = [process.execPath, fixtureEntry, ...args];
    process.chdir(root);
    process.exitCode = undefined;
    console.log = value => { stdout += String(value) + '\n'; };
    console.error = value => { stderr += String(value) + '\n'; };
    await import(entryUrl);
    assert.ok(stdout || stderr, 'actual CLI entry must run');
    return { status: process.exitCode ?? 0, stdout, stderr};
  } finally {
    process.argv = original.argv;
    process.chdir(original.cwd);
    process.exitCode = original.exitCode;
    console.log = original.log;
    console.error = original.error;
  }
};
const ok = async (...args) => {
  const res = await node(...args);
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
};
const refuses = async (expected, ...args) => {
  const res = await node(...args);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, expected);
};
const checkNativeParity = async (...args) => {
  const native = nativeCli(...args);
  assert.equal(native.error, undefined);
  const modeled = await node(...args);
  assert.deepEqual(modeled, { status: native.status, stdout: native.stdout, stderr: native.stderr });
  nativeParityCount++;
  return modeled;
};
const snapshot = message => {
  git('add', '.');
  git('commit', '-qm', message);
  return git('rev-parse', 'HEAD');
};
try {
  git('init', '-q', '--template=');
  write('package.json', json({ name: 'fixture', version: '1.2.3' }));
  write('package-lock.json', json({ name: 'fixture', version: '1.2.3', packages: {
    '': { name: 'fixture', version: '1.2.3' }, 'node_modules/inert': { version: '1.2.3' },
  } }));
  write('src/version.js', 'export const APP_VERSION = "1.2.3";\n');
  write('src/main.js', 'export {};\n');
  const release = snapshot('initial verified release');
  await checkNativeParity(release, release, '--write');
  assert.equal((await ok(release, release, '--write')).next, null);
  write('ROADMAP.md', 'optional experiments decision');
  write('verification/optional-experiments/README.md', 'defer optional experiments');
  const optionalDocs = snapshot('record gates for optional experiments');
  assert.deepEqual((await ok(release, optionalDocs, '--write')).paths, []);
  assert.equal((await ok(release, optionalDocs, '--write')).next, null);
  assert.equal(git('status', '--porcelain'), '');
  write('verification/release-version/check.mjs', '// executable verification');
  write('src/runtime-input.md', 'runtime input must count even with a prose suffix');
  const guard = snapshot('executable verifier and runtime content');
  assert.deepEqual((await ok(optionalDocs, guard)).paths, ['src/runtime-input.md', 'verification/release-version/check.mjs']);
  assert.equal((await ok(optionalDocs, guard)).next, '1.2.4');
  git('checkout', '-q', '--detach', release);
  write('docs/guide.md', 'docs');
  write('AGENTS.md', 'rules');
  const docs = snapshot('docs and instructions');
  assert.equal((await ok(release, docs, '--write')).next, null);
  assert.equal(git('status', '--porcelain'), '');
  write('src/main.js', 'export const fixture = true;\n');
  snapshot('source change');
  write('test/spec.mjs', '// test');
  const code = snapshot('independent test change');
  assert.deepEqual((await ok(release, code)).paths, ['src/main.js', 'test/spec.mjs']);
  assert.equal(git('status', '--porcelain'), '');
  await refuses(/Checkout changed/, release, docs, '--write');
  await refuses(/full immutable/, 'HEAD', code);
  await refuses(/./, code, docs);
  write('AGENTS.md', 'dirty');
  await refuses(/clean/, release, code, '--write');
  assert.equal(JSON.parse(read('package.json')).version, '1.2.3');
  git('restore', 'AGENTS.md');
  assert.equal((await ok(release, code, '--write')).next, '1.2.4');
  assert.deepEqual(git('diff', '--name-only').split('\n'), ['package-lock.json', 'package.json', 'src/version.js']);
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(JSON.parse(read('package.json')).version, '1.2.4');
  assert.equal(lock.version, '1.2.4');
  assert.equal(lock.packages[''].version, '1.2.4');
  assert.equal(lock.packages['node_modules/inert'].version, '1.2.3');
  assert.equal(read('src/version.js'), 'export const APP_VERSION = "1.2.4";\n');
  const bumped = snapshot('chore(release): bump version to 1.2.4');
  assert.equal((await ok(release, bumped, '--verify')).candidate, bumped);
  await refuses(/Checkout changed/, release, code, '--verify');
  write('docs/unrelated.md', 'not part of bump');
  git('add', 'docs/unrelated.md');
  git('commit', '-q', '--amend', '--no-edit');
  await refuses(/exactly the three/, release, git('rev-parse', 'HEAD'), '--verify');
  git('restore', '--source', bumped, '--staged', '--worktree', '.');
  const badLock = JSON.parse(read('package-lock.json'));
  badLock.packages['node_modules/inert'].version = '9.9.9';
  write('package-lock.json', json(badLock));
  git('add', 'package-lock.json');
  git('commit', '-q', '--amend', '--no-edit');
  await refuses(/more than the expected/, release, git('rev-parse', 'HEAD'), '--verify');
  git('checkout', '-q', '--detach', bumped);
  // Deployment failure/rollback: .3 remains served, but .4 is allocated on main.
  const retry = await ok(release, bumped, '--write');
  assert.equal(retry.next, null);
  assert.equal(retry.retryCandidate, bumped);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal((await ok(bumped, bumped)).next, null);
  write('src/main.js', 'export const fixture = false;\n');
  const repair = snapshot('source correction after failed deploy');
  const failedPlan = await ok(release, repair, '--write');
  assert.equal(failedPlan.released, release);
  assert.equal(failedPlan.allocated, bumped);
  assert.equal(failedPlan.version, '1.2.4');
  assert.equal(failedPlan.next, '1.2.5');
  assert.deepEqual(failedPlan.paths, ['src/main.js']);
  const fixed = snapshot('chore(release): bump version to 1.2.5');
  assert.equal((await ok(release, fixed, '--verify')).candidate, fixed);
  assert.equal((await ok(bumped, fixed, '--verify')).candidate, fixed);
  assert.equal((await ok(release, fixed, '--write')).retryCandidate, fixed);
  assert.equal((await ok(fixed, fixed, '--write')).retryCandidate, null);
  assert.equal(git('status', '--porcelain'), '');
  write('src/version.js', 'export const APP_VERSION = "1.2.6";\n');
  const broken = snapshot('mismatched metadata');
  await refuses(/must agree/, bumped, broken, '--write');
  git('checkout', '-q', '--detach', repair);
  assert.equal((await ok(release, repair, '--write')).next, '1.2.5');
  const notChore = snapshot('ordinary change tried to allocate a version');
  await refuses(/Unexpected release commit subject/, release, notChore, '--write');

  git('checkout', '-q', '--detach', release);
  write('package.json', json({ name: 'fixture', version: '1.2.6' }));
  write('package-lock.json', json({ name: 'fixture', version: '1.2.6', packages: {
    '': { name: 'fixture', version: '1.2.6' }, 'node_modules/inert': { version: '1.2.3' },
  } }));
  write('src/version.js', 'export const APP_VERSION = "1.2.6";\n');
  write('src/main.js', 'export const fixture = true;\n');
  const legacy = snapshot('legacy feature with inline version bump');
  write('scripts/prepare-release.mjs', '// marker for the actual first-parent policy cutover');
  const policy = snapshot('enable dedicated release policy');
  await refuses(/No releasable changes before version allocation/, release, policy);
  await refuses(/Cutover must be/, release, policy, '--cutover', release);
  await refuses(/Cutover must be/, release, policy, '--cutover', policy);
  await refuses(/full|incomplete/, release, policy, '--cutover', 'HEAD');
  const rollover = await ok(release, policy, '--cutover', legacy, '--write');
  assert.equal(rollover.released, release);
  assert.equal(rollover.ledgerBase, legacy);
  assert.equal(rollover.next, '1.2.7');
  assert.ok(rollover.batchPaths.includes('src/main.js'));
  assert.deepEqual(rollover.paths, ['scripts/prepare-release.mjs']);
  const cutoverBump = snapshot('chore(release): bump version to 1.2.7');
  assert.equal((await ok(release, cutoverBump, '--verify', '--cutover', legacy)).candidate, cutoverBump);
  assert.equal((await ok(release, cutoverBump, '--cutover', legacy)).retryCandidate, cutoverBump);
  assert.equal((await ok(cutoverBump, cutoverBump, '--cutover', legacy)).retryCandidate, null);

  // Historical suffix policy, exercised against actual disposable Git history.
  // Rebind only the test copy's pin to fixture objects; no production CLI knob.
  git('checkout', '-q', '--detach', repair);
  assert.equal((await ok(release, repair, '--write')).next, '1.2.5');
  const suffix = 'chore(release): bump version to 1.2.5 (#62)';
  const historical = snapshot(suffix);
  const receipt = { commit: historical, parent: repair, tree: git('rev-parse', 'HEAD^{tree}'),
    version: '1.2.5', subject: suffix };
  await checkNativeParity(release, historical);
  await checkNativeParity(release, historical, '--verify');
  await refuses(/Unexpected release commit subject/, release, historical);
  await refuses(/Unexpected release commit subject/, release, historical, '--verify');
  useFixtureReceipt(receipt);
  const adoptedResult = await checkNativeParity(release, historical, '--write');
  assert.equal(adoptedResult.status, 0, adoptedResult.stderr);
  const adopted = JSON.parse(adoptedResult.stdout);
  assert.equal(adopted.allocated, historical);
  assert.equal(adopted.version, '1.2.5');
  assert.equal(adopted.next, null);
  assert.equal(adopted.retryCandidate, null);
  assert.equal(git('status', '--porcelain'), '');
  await refuses(/Unexpected release commit subject/, release, historical, '--verify');
  useFixtureReceipt({ ...receipt, parent: docs });
  assert.match((await checkNativeParity(release, historical)).stderr, /Unexpected release commit subject/);
  useFixtureReceipt({ ...receipt, tree: '0'.repeat(receipt.tree.length) });
  assert.match((await checkNativeParity(release, historical)).stderr, /Unexpected release commit subject/);
  useFixtureReceipt({ ...receipt, subject: suffix.replace('#62', '#63') });
  assert.match((await checkNativeParity(release, historical)).stderr, /Unexpected release commit subject/);

  git('checkout', '-q', '--detach', repair);
  assert.equal((await ok(release, repair, '--write')).next, '1.2.5');
  write('docs/release-extras.md', 'not part of historical version allocation');
  const bundled = snapshot(suffix);
  useFixtureReceipt({ ...receipt, commit: bundled, tree: git('rev-parse', 'HEAD^{tree}') });
  assert.match((await checkNativeParity(release, bundled)).stderr, /exactly the three/);

  git('checkout', '-q', '--detach', repair);
  assert.equal((await ok(release, repair, '--write')).next, '1.2.5');
  const alteredLock = JSON.parse(read('package-lock.json'));
  alteredLock.packages['node_modules/inert'].version = '9.9.9';
  write('package-lock.json', json(alteredLock));
  const bundledLock = snapshot(suffix);
  useFixtureReceipt({ ...receipt, commit: bundledLock, tree: git('rev-parse', 'HEAD^{tree}') });
  assert.match((await checkNativeParity(release, bundledLock)).stderr, /more than the expected/);

  git('checkout', '-q', '--detach', historical);
  useFixtureReceipt(receipt);
  write('src/main.js', 'export const fixture = "new batch after adopted allocation";\n');
  const afterHistorical = snapshot('fresh code');
  const next = await ok(release, afterHistorical, '--write');
  assert.equal(next.allocated, historical);
  assert.equal(next.version, '1.2.5');
  assert.equal(next.next, '1.2.6');
  const futureDuplicate = snapshot('chore(release): bump version to 1.2.6 (#62)');
  await refuses(/Unexpected release commit subject/, release, futureDuplicate);
  assert.match((await checkNativeParity(release, futureDuplicate, '--verify')).stderr, /Unexpected release commit subject/);
  git('checkout', '-q', '--detach', afterHistorical);
  assert.equal((await ok(release, afterHistorical, '--write')).next, '1.2.6');
  const future = snapshot('chore(release): bump version to 1.2.6');
  assert.equal((await ok(release, future, '--verify')).candidate, future);
  assert.equal((await ok(release, future)).retryCandidate, future);
  // Replay the same version from the same base under a different valid-looking
  // suffix: tree/version equality alone may not become a second adoption.
  git('checkout', '-q', '--detach', repair);
  assert.equal((await ok(release, repair, '--write')).next, '1.2.5');
  const otherReceipt = snapshot('chore(release): bump version to 1.2.5 (#63)');
  assert.equal(git('rev-parse', 'HEAD^{tree}'), receipt.tree);
  await refuses(/Unexpected release commit subject/, release, otherReceipt);
  git('checkout', '-q', '--detach', historical);
  git('replace', historical, otherReceipt);
  // Both of the replacement-adversary observations below use fresh native
  // subprocesses, never the fixture observation cache.
  const replacedPlan = nativeCli(release, historical);
  assert.equal(replacedPlan.status, 0, replacedPlan.stderr);
  assert.equal(JSON.parse(replacedPlan.stdout).allocated, historical);
  const replacedCandidate = nativeCli(release, historical, '--verify');
  assert.notEqual(replacedCandidate.status, 0);
  assert.match(replacedCandidate.stderr, /Unexpected release commit subject/);

  assert.ok(counts.hits > counts.immutable && counts.fresh > 0, 'reuse immutable reads but always observe live state');
} finally {
  rmSync(root, { recursive: true, force: true });
  rmSync(toolsRoot, { recursive: true, force: true });
}
console.log(`Release version: 4096 path-set states, 5 path mutants, ${rollbackStates} rollback states, 2 rollback mutation controls, 64 historical tuples, 6 historical mutants, and real Git controls. Immutable Git reads: ${counts.immutable} native, ${counts.hits} reused; ${counts.fresh} fresh live/other reads and ${nativeParityCount} uncached native CLI parity witnesses plus 2 uncached replacement controls.`);
