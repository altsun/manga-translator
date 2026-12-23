import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hook, pushArgs, pushEnvironment, verifyApprovedContext, verifyInstallation,
  verifyRemoteSnapshot } from '../../scripts/release-rehearsal-app-write.mjs';

const repo = 'altsun/manga-translator';
const controller = 'release-rehearsal-20261223';
const target = 'release-rehearsal-app-write-20261223';
const ref = `refs/heads/${target}`;
const seed = 'd86dc1d774f100fb1e88b1378051e120bdfefe95';
const candidate = '5afaad0fb816299fc5002800ace8197937e98d4d';
const control = 'a'.repeat(40);
const env = {
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY: repo, GITHUB_REPOSITORY_ID: '1469579118',
  GITHUB_EVENT_NAME: 'push', GITHUB_REF: `refs/heads/${controller}`, GITHUB_RUN_ATTEMPT: '1',
  GITHUB_WORKFLOW_REF: `${repo}/.github/workflows/release-rehearsal.yml@refs/heads/${controller}`,
  GITHUB_SHA: control, EXPECTED_APP_SLUG: 'altsun-manga-translator-release',
  EXPECTED_INSTALLATION_ID: '196332016',
};
const baseline = () => {
  const r = { id: 51226245811, repository: { id: 1469579118 }, head_repository: { id: 1469579118 },
    workflow_id: 452272213, path: '.github/workflows/ci.yml', event: 'push', head_branch: 'fork-main',
    head_sha: candidate, run_number: 1, run_attempt: 1, status: 'completed', conclusion: 'success' };
  const j = { id: 158228243295, run_id: r.id, run_attempt: r.run_attempt, head_sha: candidate,
    name: 'Unit, verification, and static build', status: 'completed', conclusion: 'success' };
  return { controller: { name: controller, commit: { sha: control } },
    target: { name: target, commit: { sha: seed } },
    ci: { runsBeforeJobs: { total_count: 1, workflow_runs: [{ ...r }] },
      runsAfterJobs: { total_count: 1, workflow_runs: [{ ...r }] },
      attemptJobs: { total_count: 1, jobs: [j] },
      branch: { name: 'fork-main', commit: { sha: candidate } } } };
};
verifyApprovedContext(env, control);
for (const k of ['GITHUB_ACTIONS', 'GITHUB_REPOSITORY', 'GITHUB_REPOSITORY_ID',
  'GITHUB_EVENT_NAME', 'GITHUB_REF', 'GITHUB_RUN_ATTEMPT', 'GITHUB_WORKFLOW_REF', 'GITHUB_SHA']) {
  assert.throws(() => verifyApprovedContext({ ...env, [k]: 'wrong' }, control), /sandbox context/);
}
const scope = { total_count: 1, repositories: [{ id: 1469579118, full_name: repo }] };
verifyInstallation(env, scope);
for (const bad of [
  () => verifyInstallation(env, { ...scope, total_count: 2 }),
  () => verifyInstallation(env, { ...scope, repositories: { 0: scope.repositories[0], length: 1 } }),
  () => verifyInstallation(env, { ...scope, repositories: [{ ...scope.repositories[0], id: 5 }] }),
  () => verifyInstallation({ ...env, EXPECTED_INSTALLATION_ID: '99' }, scope),
  () => verifyInstallation({ ...env, EXPECTED_APP_SLUG: 'another-app' }, scope),
]) assert.throws(bad, /installation/);

const rejection = [
  s => { s.controller.commit.sha = seed; },
  s => { s.target.commit.sha = candidate; },
  s => { s.ci.branch.commit.sha = seed; },
  s => { s.ci.attemptJobs.jobs[0].id++; },  // green but not independently approved
  s => { s.ci.runsAfterJobs.workflow_runs[0].run_attempt++; },
  s => { s.ci.runsBeforeJobs.workflow_runs[0].conclusion = 'failure'; },
  s => { s.ci.attemptJobs.jobs[0].conclusion = 'skipped'; },
];
let eligible = 0;
for (let state = 0; state < 2 ** rejection.length; state++) {
  const s = baseline();
  for (const [i, mutate] of rejection.entries()) if (state & (1 << i)) mutate(s);
  // Independent singleton-set oracle: only the unmodified approved observation belongs.
  if (new Set([0]).has(state)) {
    assert.deepEqual(verifyRemoteSnapshot(s, control, seed), { runId: 51226245811, attempt: 1, jobId: 158228243295 });
    eligible++;
  } else assert.throws(() => verifyRemoteSnapshot(s, control, seed));
}
const observedAfter = baseline();
observedAfter.target.commit.sha = candidate;
verifyRemoteSnapshot(observedAfter, control, candidate);

const temp = mkdtempSync(join(tmpdir(), 'manga-app-write-test-'));
try {
  const local = join(temp, 'local');
  const remote = join(temp, 'remote.git');
  const hooks = join(temp, 'hooks');
  const noHooks = join(temp, 'empty');
  [local, hooks, noHooks].forEach(p => mkdirSync(p));
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^git_/iu.test(name)));
  const e = { ...inherited, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0' };
  assert.equal(Object.hasOwn(inherited, 'gIt_alternate_object_directories'), false);
  const proc = (cwd, args, additions = {}) => spawnSync('git', args, {
    cwd, env: { ...e, ...additions }, encoding: 'utf8', timeout: 5000 });
  const ok = (cwd, args) => {
    const p = proc(cwd, args);
    assert.equal(p.status, 0, p.stderr);
    return p.stdout.trim();
  };
  ok(local, ['init', '-q']);
  ok(local, ['config', 'user.name', 'Offline']);
  ok(local, ['config', 'user.email', 'offline@example.invalid']);
  ok(temp, ['init', '--bare', '-q', remote]);
  const commits = ['seed', 'intermediate', 'candidate'].map(label => {
    ok(local, ['commit', '--allow-empty', '-qm', label]);
    return ok(local, ['rev-parse', 'HEAD']);
  });
  const [oldOid, midpoint, newOid] = commits;
  const current = () => ok(remote, ['rev-parse', ref]);
  const update = oid => ok(remote, ['update-ref', ref, oid]);
  ok(local, ['push', '-q', remote, `${newOid}:refs/heads/unrelated`]);
  update(oldOid);
  const launch = (where = hooks, mappedRef = ref, moreEnv = {}) => proc(local,
    pushArgs(where, remote, newOid, mappedRef),
    pushEnvironment(moreEnv, { url: remote, oldOid, newOid, ref }));
  const install = content => writeFileSync(join(hooks, 'pre-push'), content, { mode: 0o700 });
  install(hook);

  assert.equal(launch().status, 0, 'positive: exact seed fast-forward');
  assert.equal(current(), newOid);
  assert.notEqual(launch(hooks, 'refs/heads/wrong').status, 0, 'wrong ref must fail');
  assert.notEqual(proc(remote, ['show-ref', '--verify', 'refs/heads/wrong']).status, 0);
  update(midpoint);
  assert.notEqual(launch().status, 0, 'stale approval must reject a fast-forwardable descendant');
  assert.equal(current(), midpoint);
  assert.equal(launch(noHooks).status, 0, 'mutant / non-vacuity: ordinary push succeeds from that descendant');
  assert.equal(current(), newOid);

  update(oldOid);
  // Independent concurrent actor updates the ref after Git sends its advertised old OID
  // to the exact hook. It does not alter the primary command or contact any remote host.
  install(hook + 'git -C "$RACE_REPO" update-ref "$REHEARSAL_REF" "$RACE_WINNER" "$REHEARSAL_SEED"\n');
  const raced = launch(hooks, ref, { RACE_REPO: remote, RACE_WINNER: midpoint });
  assert.notEqual(raced.status, 0, 'server must reject if a competing update wins after advertisement');
  assert.equal(current(), midpoint, 'independent ref oracle: preserve concurrent winner');
  assert.match(raced.stderr, /is at .* but expected|failed to lock|cannot lock/iu);
  assert.equal(ok(remote, ['rev-parse', 'refs/heads/unrelated']), newOid);

  if (process.argv[2] !== '--canary-child') {
    const outside = join(temp, 'external-valid-checkout');
    mkdirSync(outside);
    ok(outside, ['init', '-q']);
    ok(outside, ['config', 'user.name', 'Canary']);
    ok(outside, ['config', 'user.email', 'canary@example.invalid']);
    writeFileSync(join(outside, 'sentinel.txt'), 'External checkout must not change.\n');
    ok(outside, ['add', 'sentinel.txt']);
    ok(outside, ['commit', '-qm', 'Canary baseline']);
    // Byte-for-byte oracle: capture the entire external repository, including
    // worktree, object database, index, refs, and config, without Git.
    const snapshot = dir => readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(entry => [entry.name, entry.isDirectory()
        ? snapshot(join(dir, entry.name))
        : readFileSync(join(dir, entry.name))]);
    const before = snapshot(outside);
    const dir = join(outside, '.git');
    const canary = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--canary-child'], {
      env: { ...inherited, GIT_DIR: dir, GIT_WORK_TREE: outside,
        GIT_INDEX_FILE: join(dir, 'index'), GIT_OBJECT_DIRECTORY: join(dir, 'objects'),
        gIt_alternate_object_directories: join(dir, 'objects'), GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'core.bare', GIT_CONFIG_VALUE_0: 'true' },
      encoding: 'utf8', timeout: 20000,
    });
    assert.equal(canary.status, 0, canary.stderr);
    assert.match(canary.stdout, /5 native Git witnesses/u);
    assert.deepEqual(snapshot(outside), before, 'external Git checkout changed');
    console.log('Valid external Git environment canary: unchanged byte-for-byte.');
  }
} finally { rmSync(temp, { recursive: true, force: true }); }
console.log(`Sandbox App write: 128 snapshot states (${eligible} accepting), 13 context/scope rejections, 5 native Git witnesses including after-advertisement race.`);
