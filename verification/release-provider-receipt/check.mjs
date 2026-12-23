import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openGitIsolation } from '../../scripts/git-isolation.mjs';
import { bindProviderObservations, verifyProviderBoundRelease } from '../../scripts/release-provider-receipt.mjs';

const older = 'a'.repeat(40);
const current = 'b'.repeat(40);
const other = 'c'.repeat(40);
const origin = 'https://synthetic.example.invalid';
const scope = {
  projectId: 'fake-pages-project-01', origin, candidate: current, candidateVersion: '1.2.1',
  targetOldSha: older, served: { id: 'fake-deploy-01', sha: older, version: '1.2.0' },
  ci: { runId: 17, attempt: 1, jobId: 22 },
};
const fresh = (old = older, head = current) => {
  const run = {
    id: 17, run_number: 3, run_attempt: 1, repository: { id: 1469579118 },
    head_repository: { id: 1469579118 }, workflow_id: 452272213, path: '.github/workflows/ci.yml',
    event: 'push', head_branch: 'fork-main', head_sha: head, status: 'completed', conclusion: 'success',
  };
  const job = { id: 22, run_id: run.id, run_attempt: 1, head_sha: head,
    name: 'Unit, verification, and static build', status: 'completed', conclusion: 'success' };
  return {
    project: { provider: 'cloudflare-pages', id: 'fake-pages-project-01', origin, repositoryId: 1469579118,
      productionBranch: 'release-pages', productionBuildsEnabled: true, forkMainProductionBuildsDisabled: true },
    served: { id: 'fake-deploy-01', projectId: 'fake-pages-project-01', sha: old,
      environment: 'production', status: 'success' },
    publicBuild: { origin, sha: old, version: '1.2.0' },
    target: { repositoryId: 1469579118, ref: 'refs/heads/release-pages', sha: old },
    ci: { branch: { repositoryId: 1469579118, name: 'fork-main', commit: { sha: head } },
      runsBeforeJobs: { total_count: 1, workflow_runs: [{ ...run }] },
      runsAfterJobs: { total_count: 1, workflow_runs: [{ ...run }] },
      attemptJobs: { total_count: 1, jobs: [job] },
    },
  };
};

const faults = [
  (_a, b) => { b.project.id = 'another-project'; },
  (_a, b) => { b.project.origin = 'https://preview.example.invalid'; },
  (_a, b) => { b.project.repositoryId++; },
  (_a, b) => { b.project.productionBranch = 'fork-main'; },
  (_a, b) => { delete b.project.forkMainProductionBuildsDisabled; },
  (_a, b) => { b.project.productionBuildsEnabled = false; },
  (_a, b) => { b.served.environment = 'preview'; },
  (_a, b) => { b.served.status = 'failed'; },
  (_a, b) => { b.served.id = 'replacement-same-sha'; },
  (_a, b) => { b.publicBuild.origin = 'https://other.example.invalid'; },
  (_a, b) => { b.publicBuild.sha = older.slice(0, 12); },
  (_a, b) => { b.target.sha = other; },
  (_a, b) => { b.ci.branch.commit.sha = other; },
  a => { a.served.sha = other; },
  (_a, b) => { b.target.repositoryId++; },
  (_a, b) => { b.ci.branch.repositoryId++; },
];
const expected = {
  result: 'bound-read-only-snapshots', projectId: 'fake-pages-project-01', origin,
  baseline: { id: 'fake-deploy-01', sha: older, version: '1.2.0' },
  target: { repositoryId: 1469579118, ref: 'refs/heads/release-pages', expectedOldSha: older },
  candidate: { sha: current, version: '1.2.1' },
  ci: { runId: 17, attempt: 1, jobId: 22 },
};
const worlds = 2 ** faults.length;
let accepted = 0;
for (let world = 0; world < worlds; world++) {
  const a = structuredClone(scope), b = fresh(), c = fresh();
  for (const [i, mutate] of faults.entries()) if (world & (1 << i)) mutate(a, i % 2 ? c : b);
  // Independent singleton relation: only the authored baseline inputs can land in the allowed set.
  if (new Set([0]).has(world)) {
    assert.deepEqual(bindProviderObservations(a, b, c), expected);
    accepted++;
  } else assert.throws(() => bindProviderObservations(a, b, c));
}
function rejected(change, message) {
  const a = structuredClone(scope), b = fresh(), c = fresh();
  change(a, b, c);
  assert.throws(() => bindProviderObservations(a, b, c), message);
}
rejected((_a, _b, c) => { c.publicBuild.version = '1.2.1'; }, /Public full build/);
rejected((_a, _b, c) => { c.target.ref = 'refs/heads/fork-main'; }, /Release ref/);
rejected((_a, b) => { delete b.target.repositoryId; }, /Release ref/);
rejected((_a, _b, c) => { c.target.repositoryId++; }, /Release ref/);
rejected((_a, b) => { delete b.ci.branch.repositoryId; }, /repository provenance/);
rejected((_a, _b, c) => { c.ci.branch.repositoryId++; }, /repository provenance/);
rejected((_a, _b, c) => { c.ci.attemptJobs.jobs[0].id++; }, /CI identity changed/);
rejected((_a, _b, c) => { c.ci.runsAfterJobs.workflow_runs[0].run_attempt++; }, /evidence changed/);
rejected((_a, _b, c) => { c.served.projectId = 'other'; }, /Current served deployment/);
rejected((_a, _b, c) => { c.project.provider = 'other-pages'; }, /Production project/);
rejected(a => { a.origin += '/'; }, /Incomplete release approval/);
rejected(a => { a.candidate = a.targetOldSha; }, /Incomplete release approval/);
rejected((a, b, c) => {
  a.served.sha = other; // coherent older provider rollback with newer Git ref
  for (const s of [b, c]) {
    s.served.sha = other;
    s.served.id = a.served.id;
    s.publicBuild.sha = other;
  }
}, /baseline and release ref diverged/);
rejected((a, b, c) => {
  a.targetOldSha = other; // coherent newer Git ref with former provider deployment still served
  for (const s of [b, c]) s.target.sha = other;
}, /baseline and release ref diverged/);

const tmp = mkdtempSync(join(tmpdir(), 'manga-provider-binder-'));
let fixtureGit;
try {
  const source = new URL('../../scripts/release-provider-receipt.mjs', import.meta.url);
  for (const path of ['git-isolation.mjs', 'prepare-release.mjs', 'release-preflight.mjs']) {
    copyFileSync(new URL(path, source), join(tmp, path));
  }
  const text = readFileSync(source, 'utf8');
  const mutants = [
    ['routing', "project.forkMainProductionBuildsDisabled === true", 'true',
      (_a, _b, c) => { delete c.project.forkMainProductionBuildsDisabled; }],
    ['rollback', 'approval.served.sha === approval.targetOldSha', 'true',
      (a, b, c) => { a.targetOldSha = other; b.target.sha = other; c.target.sha = other; }],
    ['public-sha', 'publicBuild.sha === served.sha', 'true',
      (_a, _b, c) => { c.publicBuild.sha = older.slice(0, 12); }],
    ['target-repository', 'target?.repositoryId === expectedRepo &&', 'true &&',
      (_a, _b, c) => { c.target.repositoryId++; }],
    ['main-repository', 'ci?.branch?.repositoryId === expectedRepo', 'true',
      (_a, _b, c) => { c.ci.branch.repositoryId++; }],
    ['approved-job', 'result.jobId === approval.ci.jobId', 'true',
      (_a, _b, c) => { c.ci.attemptJobs.jobs[0].id++; }],
    ['fresh-receipt', '[before, after]', '[before]',
      (_a, _b, c) => { c.served.id = 'replacement-same-sha'; }],
  ];
  for (const [name, line, replacement, mutate] of mutants) {
    const target = join(tmp, name + '.mjs');
    assert.equal(text.split(line).length, 2, `${name} mutation site`);
    writeFileSync(target, text.replace(line, replacement));
    const mutant = await import(pathToFileURL(target).href);
    const a = structuredClone(scope), b = fresh(), c = fresh();
    mutate(a, b, c);
    assert.throws(() => bindProviderObservations(a, b, c));
    assert.equal(mutant.bindProviderObservations(a, b, c).result, 'bound-read-only-snapshots');
  }

  const root = join(tmp, 'fixture');
  mkdirSync(join(root, 'src'), { recursive: true });
  fixtureGit = openGitIsolation();
  const git = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args], {
    cwd: root, env: fixtureGit.environment(), encoding: 'utf8', timeout: 5000,
  }).trim();
  git('init', '-q');
  git('config', 'user.name', 'Offline fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  const commit = title => { git('add', '.'); git('commit', '-qm', title); return git('rev-parse', 'HEAD'); };
  const setVersion = v => {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'synthetic', version: v }) + '\n');
    writeFileSync(join(root, 'package-lock.json'),
      JSON.stringify({ name: 'synthetic', version: v, packages: { '': { version: v } } }) + '\n');
    writeFileSync(join(root, 'src/version.js'), `export const APP_VERSION = "${v}";\n`);
  };
  setVersion('1.2.0');
  const D = commit('Served project baseline');
  writeFileSync(join(root, 'src/editor.js'), 'export const payload = 1;\n');
  const M = commit('Eligible code change');
  const inputs = C => [root, { ...scope, targetOldSha: D, served: { ...scope.served, sha: D }, candidate: C },
    fresh(D, C), fresh(D, C)];
  assert.throws(() => verifyProviderBoundRelease(...inputs(M)), /prepare-release\.mjs/);
  setVersion('1.2.1');
  const C = commit('chore(release): bump version to 1.2.1');
  assert.equal(verifyProviderBoundRelease(...inputs(C)).result, 'verified-provider-release-snapshot-only');
  const rejectedConfig = join(tmp, 'ambient malformed Git config');
  writeFileSync(rejectedConfig, 'intentionally invalid Git syntax\n');
  const overrides = { GIT_CONFIG_GLOBAL: rejectedConfig, GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.bare', GIT_CONFIG_VALUE_0: 'true' };
  const restore = Object.entries(overrides).map(([key]) => [key, process.env[key]]);
  try {
    Object.assign(process.env, overrides);
    assert.equal(verifyProviderBoundRelease(...inputs(C)).result, 'verified-provider-release-snapshot-only');
  } finally {
    for (const [key, value] of restore) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  const claimed = inputs(C);
  claimed[1].candidateVersion = '1.2.2';
  assert.throws(() => verifyProviderBoundRelease(...claimed), /Version-only candidate disagrees/);
  const incorrect = inputs(C);
  incorrect[1].served.version = incorrect[2].publicBuild.version = incorrect[3].publicBuild.version = '1.3.0';
  assert.throws(() => verifyProviderBoundRelease(...incorrect), /historical source/);
  const before = readFileSync(join(root, 'src/editor.js'));
  writeFileSync(join(root, 'dirty.txt'), 'sentinel\n');
  assert.throws(() => verifyProviderBoundRelease(...inputs(C)), /clean verification checkout/);
  assert.deepEqual(readFileSync(join(root, 'src/editor.js')), before);
  assert.equal(readFileSync(join(root, 'dirty.txt'), 'utf8'), 'sentinel\n');
  assert.equal(git('rev-parse', 'HEAD'), C);
} finally {
  try { fixtureGit?.close(); }
  finally { rmSync(tmp, { recursive: true, force: true }); }
}
console.log(`Provider binder: ${worlds} bounded states (${accepted} accepts), 14 targeted refusals, 7/7 mutants killed, 5 real Git witnesses and hostile Git environment control.`);
