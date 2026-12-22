import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isReleaseChange, nextPatch } from '../../scripts/prepare-release.mjs';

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

const root = mkdtempSync(join(tmpdir(), 'release-version-'));
const entry = fileURLToPath(new URL('../../scripts/prepare-release.mjs', import.meta.url));
const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=Fixture',
  '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false',
  '-c', 'core.hooksPath=.git/no-hooks', ...args], { encoding: 'utf8' }).trim();
const write = (path, contents) => {
  const f = join(root, path);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, contents);
};
const json = value => JSON.stringify(value, null, 2) + '\n';
const read = path => readFileSync(join(root, path), 'utf8');
const node = (...args) => spawnSync(process.execPath, [entry, ...args],
  { cwd: root, encoding: 'utf8', timeout: 10_000 });
const ok = (...args) => {
  const res = node(...args);
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
};
const refuses = (expected, ...args) => {
  const res = node(...args);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, expected);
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
  assert.equal(ok(release, release, '--write').next, null);
  write('ROADMAP.md', 'optional experiments decision');
  write('verification/optional-experiments/README.md', 'defer optional experiments');
  const optionalDocs = snapshot('record gates for optional experiments');
  assert.deepEqual(ok(release, optionalDocs, '--write').paths, []);
  assert.equal(ok(release, optionalDocs, '--write').next, null);
  assert.equal(git('status', '--porcelain'), '');
  write('verification/release-version/check.mjs', '// executable verification');
  write('src/runtime-input.md', 'runtime input must count even with a prose suffix');
  const guard = snapshot('executable verifier and runtime content');
  assert.deepEqual(ok(optionalDocs, guard).paths, ['src/runtime-input.md', 'verification/release-version/check.mjs']);
  assert.equal(ok(optionalDocs, guard).next, '1.2.4');
  git('checkout', '-q', '--detach', release);
  write('docs/guide.md', 'docs');
  write('AGENTS.md', 'rules');
  const docs = snapshot('docs and instructions');
  assert.equal(ok(release, docs, '--write').next, null);
  assert.equal(git('status', '--porcelain'), '');
  write('src/main.js', 'export const fixture = true;\n');
  snapshot('source change');
  write('test/spec.mjs', '// test');
  const code = snapshot('independent test change');
  assert.deepEqual(ok(release, code).paths, ['src/main.js', 'test/spec.mjs']);
  assert.equal(git('status', '--porcelain'), '');
  refuses(/Checkout changed/, release, docs, '--write');
  refuses(/full immutable/, 'HEAD', code);
  refuses(/./, code, docs);
  write('AGENTS.md', 'dirty');
  refuses(/clean/, release, code, '--write');
  assert.equal(JSON.parse(read('package.json')).version, '1.2.3');
  git('restore', 'AGENTS.md');
  assert.equal(ok(release, code, '--write').next, '1.2.4');
  assert.deepEqual(git('diff', '--name-only').split('\n'), ['package-lock.json', 'package.json', 'src/version.js']);
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(JSON.parse(read('package.json')).version, '1.2.4');
  assert.equal(lock.version, '1.2.4');
  assert.equal(lock.packages[''].version, '1.2.4');
  assert.equal(lock.packages['node_modules/inert'].version, '1.2.3');
  assert.equal(read('src/version.js'), 'export const APP_VERSION = "1.2.4";\n');
  const bumped = snapshot('chore(release): bump version to 1.2.4');
  assert.equal(ok(release, bumped, '--verify').candidate, bumped);
  refuses(/Checkout changed/, release, code, '--verify');
  write('docs/unrelated.md', 'not part of bump');
  git('add', 'docs/unrelated.md');
  git('commit', '-q', '--amend', '--no-edit');
  refuses(/exactly the three/, release, git('rev-parse', 'HEAD'), '--verify');
  git('restore', '--source', bumped, '--staged', '--worktree', '.');
  const badLock = JSON.parse(read('package-lock.json'));
  badLock.packages['node_modules/inert'].version = '9.9.9';
  write('package-lock.json', json(badLock));
  git('add', 'package-lock.json');
  git('commit', '-q', '--amend', '--no-edit');
  refuses(/more than the expected/, release, git('rev-parse', 'HEAD'), '--verify');
  git('checkout', '-q', '--detach', bumped);
  // Deployment failure/rollback: .3 remains served, but .4 is allocated on main.
  const retry = ok(release, bumped, '--write');
  assert.equal(retry.next, null);
  assert.equal(retry.retryCandidate, bumped);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(ok(bumped, bumped).next, null);
  write('src/main.js', 'export const fixture = false;\n');
  const repair = snapshot('source correction after failed deploy');
  const failedPlan = ok(release, repair, '--write');
  assert.equal(failedPlan.released, release);
  assert.equal(failedPlan.allocated, bumped);
  assert.equal(failedPlan.version, '1.2.4');
  assert.equal(failedPlan.next, '1.2.5');
  assert.deepEqual(failedPlan.paths, ['src/main.js']);
  const fixed = snapshot('chore(release): bump version to 1.2.5');
  assert.equal(ok(release, fixed, '--verify').candidate, fixed);
  assert.equal(ok(bumped, fixed, '--verify').candidate, fixed);
  assert.equal(ok(release, fixed, '--write').retryCandidate, fixed);
  assert.equal(ok(fixed, fixed, '--write').retryCandidate, null);
  assert.equal(git('status', '--porcelain'), '');
  write('src/version.js', 'export const APP_VERSION = "1.2.6";\n');
  const broken = snapshot('mismatched metadata');
  refuses(/must agree/, bumped, broken, '--write');
  git('checkout', '-q', '--detach', repair);
  assert.equal(ok(release, repair, '--write').next, '1.2.5');
  const notChore = snapshot('ordinary change tried to allocate a version');
  refuses(/Unexpected release commit subject/, release, notChore, '--write');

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
  refuses(/No releasable changes before version allocation/, release, policy);
  refuses(/Cutover must be/, release, policy, '--cutover', release);
  refuses(/Cutover must be/, release, policy, '--cutover', policy);
  refuses(/full|incomplete/, release, policy, '--cutover', 'HEAD');
  const rollover = ok(release, policy, '--cutover', legacy, '--write');
  assert.equal(rollover.released, release);
  assert.equal(rollover.ledgerBase, legacy);
  assert.equal(rollover.next, '1.2.7');
  assert.ok(rollover.batchPaths.includes('src/main.js'));
  assert.deepEqual(rollover.paths, ['scripts/prepare-release.mjs']);
  const cutoverBump = snapshot('chore(release): bump version to 1.2.7');
  assert.equal(ok(release, cutoverBump, '--verify', '--cutover', legacy).candidate, cutoverBump);
  assert.equal(ok(release, cutoverBump, '--cutover', legacy).retryCandidate, cutoverBump);
  assert.equal(ok(cutoverBump, cutoverBump, '--cutover', legacy).retryCandidate, null);

} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log('Release version: 4096 path-set states, 5 rejected mutants, and real Git controls.');
