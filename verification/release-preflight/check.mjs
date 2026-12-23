import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { verifyCiReceipt } from '../../scripts/release-preflight.mjs';

const ref = 'a'.repeat(40);
const different = 'b'.repeat(40);
const source = new URL('../../scripts/release-preflight.mjs', import.meta.url);
const planner = new URL('../../scripts/prepare-release.mjs', import.meta.url);
const accepted = (candidate, receipt, verify = verifyCiReceipt) => {
  try { verify(candidate, receipt); return true; } catch { return false; }
};
const run = (head, overrides = {}) => ({
  id: 2031, run_number: 2, run_attempt: 1, head_sha: head, head_branch: 'fork-main',
  repository: { id: 1469579118 }, head_repository: { id: 1469579118 },
  workflow_id: 452272213, path: '.github/workflows/ci.yml', event: 'push',
  status: 'completed', conclusion: 'success', ...overrides,
});
const listing = (...rows) => ({ workflow_runs: rows, total_count: rows.length });
function fixture(head = ref) {
  const before = run(head);
  const older = run(head, { id: 2030, run_number: 1 });
  return {
    branch: { name: 'fork-main', commit: { sha: head } },
    runsBeforeJobs: listing(older, before), // order is deliberately not newest first
    runsAfterJobs: listing(run(head), older),
    attemptJobs: { total_count: 1, jobs: [{
      id: 2040, run_id: 2031, run_attempt: 1, head_sha: head,
      name: 'Unit, verification, and static build', status: 'completed', conclusion: 'success',
    }] },
  };
}
const primary = r => r.runsBeforeJobs.workflow_runs[1];

// Independent Boolean safety model: the set of admissible worlds is the
// intersection of all evidence domains, each a two-valued abstract variable.
// For the product encoding, the sole member is integer 2^n - 1, irrespective
// of implementation order, reasons, or output. Assert invalid-vs-valid on
// the real exported predicate, not on a second copy of predicate control flow.
const fault = [
  r => { r.branch.commit.sha = different; },
  r => { primary(r).repository.id = 1; },
  r => { primary(r).head_repository.id = 1; },
  r => { primary(r).workflow_id = 1; },
  r => { primary(r).path = '.github/workflows/other.yml'; },
  r => { primary(r).event = 'pull_request'; },
  r => { primary(r).head_branch = 'other'; },
  r => { primary(r).head_sha = different; },
  r => { primary(r).conclusion = 'failure'; },
  r => { r.runsBeforeJobs.total_count++; },
  r => { r.attemptJobs.jobs[0].run_attempt++; },
  r => { r.attemptJobs.jobs[0].conclusion = 'skipped'; },
  r => { r.runsAfterJobs.workflow_runs[0].run_attempt++; },
];
const states = 2 ** fault.length;
let passing = 0;
for (let world = 0; world < states; world++) {
  const r = fixture();
  fault.forEach((breakDomain, i) => { if (!(world & (2 ** i))) breakDomain(r); });
  const actual = accepted(ref, r);
  assert.equal(actual, world === states - 1, `unexpected product state ${world}`);
  passing += Number(actual);
}
assert.equal(passing, 1, 'valid conjunction must be reachable');

// Independent append-history specification: the terminal evidence state is
// the state of the final appended run, regardless of whether others passed.
const terminalStates = ['success', 'failure', 'running'];
let histories = 0;
for (const a of terminalStates) for (const b of terminalStates) for (const c of terminalStates) {
  const r = fixture();
  const rows = [a, b, c].map((state, i) => run(ref, {
    id: 2050 + i, run_number: 17 + i,
    status: state === 'running' ? 'in_progress' : 'completed',
    conclusion: state === 'running' ? null : state,
  }));
  r.runsBeforeJobs = listing(rows[1], rows[0], rows[2]);
  r.runsAfterJobs = listing(rows[2], rows[0], rows[1]);
  r.attemptJobs.jobs[0].run_id = 2052;
  assert.equal(accepted(ref, r), c === 'success', `unexpected history ${[a, b, c]}`);
  histories++;
}

const cases = [
  [r => { r.branch.name = 'release-pages'; }, /observed fork-main tip/],
  [r => { r.runsBeforeJobs.workflow_runs[0].id = 2031; }, /Duplicate CI run identity/],
  [r => { r.runsBeforeJobs.workflow_runs[0].run_number = 2; }, /Duplicate CI run identity/],
  [r => { r.runsAfterJobs.workflow_runs.push(run(ref, { id: 2032, run_number: 3 })); r.runsAfterJobs.total_count++; },
    /changed while observing/],
  [r => { r.attemptJobs.total_count++; }, /incomplete CI listing/],
  [r => { r.attemptJobs.jobs[0].run_id++; }, /mismatched build job/],
  [r => { r.attemptJobs.jobs[0].head_sha = different; }, /mismatched build job/],
  [r => { r.attemptJobs.jobs[0].name = 'Cloudflare Pages'; }, /mismatched build job/],
  [r => { primary(r).status = 'in_progress'; }, /Latest CI attempt/],
  [r => { r.runsBeforeJobs.workflow_runs = []; r.runsBeforeJobs.total_count = 0; }, /incomplete CI listing/],
  [r => { primary(r).run_attempt = '1'; }, /incomplete workflow run scope/],
  [r => { r.runsBeforeJobs = listing(...Array.from({ length: 101 },
    (_, i) => run(ref, { id: 3000 + i, run_number: 3000 + i }))); }, /incomplete CI listing/],
  [r => { r.attemptJobs.jobs.push({ ...r.attemptJobs.jobs[0], id: 2041 }); r.attemptJobs.total_count++; },
    /mismatched build job/],
];
for (const [mutate, reason] of cases) {
  const r = fixture();
  mutate(r);
  assert.throws(() => verifyCiReceipt(ref, r), reason);
}

const fresh = () => fixture();
const mutants = [
  ['skip-repository', 'row.repository?.id === repositoryId && ', '', fault[1]],
  ['skip-head-repository', 'row.head_repository?.id === repositoryId &&', 'true &&', fault[2]],
  ['skip-workflow-path', 'row.path === workflowPath &&', 'true &&', fault[4]],
  ['prefer-oldest-run', 'row.run_number > result.run_number', 'row.run_number < result.run_number',
    r => { primary(r).conclusion = 'failure'; r.attemptJobs.jobs[0].run_id = 2030; }],
  ['skip-attempt-binding', 'job.run_attempt === run.run_attempt &&', 'true &&', fault[10]],
  ['skip-job-success', 'job.name === jobName && good(job)', 'job.name === jobName', fault[11]],
  ['reuse-superseded-receipt', 'after.run_attempt === run.run_attempt', 'true', fault[12]],
];

const temp = mkdtempSync(join(tmpdir(), 'release-preflight-proof-'));
try {
  copyFileSync(planner, join(temp, 'prepare-release.mjs'));
  const text = readFileSync(source, 'utf8');
  for (const [name, before, after, corrupt] of mutants) {
    assert.equal(text.split(before).length, 2, `${name}: exact mutation site required`);
    const file = join(temp, `${name}.mjs`);
    writeFileSync(file, text.replace(before, after));
    const { verifyCiReceipt: mutant } = await import(pathToFileURL(file).href);
    const invalid = fresh();
    corrupt(invalid);
    assert.equal(accepted(ref, invalid), false, `${name}: original admitted counterexample`);
    assert.equal(accepted(ref, invalid, mutant), true, `${name}: mutant survived`);
  }

  // Real Git and subprocess, with synthetic receipts for the real fixture SHA.
  const repo = join(temp, 'repo');
  mkdirSync(join(repo, 'src'), { recursive: true });
  copyFileSync(source, join(temp, 'release-preflight.mjs'));
  const globalConfig = join(temp, 'empty-git-config');
  writeFileSync(globalConfig, '');
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: globalConfig };
  const cmd = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', env }).trim();
  cmd('init', '-q');
  cmd('config', 'user.name', 'Offline verification');
  cmd('config', 'user.email', 'verification@example.invalid');
  const version = v => {
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ name: 'synthetic', version: v }) + '\n');
    writeFileSync(join(repo, 'package-lock.json'), JSON.stringify({
      name: 'synthetic', version: v, packages: { '': { name: 'synthetic', version: v } },
    }) + '\n');
    writeFileSync(join(repo, 'src/version.js'), `export const APP_VERSION = "${v}";\n`);
  };
  const commit = m => { cmd('add', '.'); cmd('commit', '-qm', m); return cmd('rev-parse', 'HEAD'); };
  version('1.0.0');
  const served = commit('Synthetic served baseline');
  writeFileSync(join(repo, 'src/code.js'), 'export const value = 1;\n');
  const codeOnly = commit('Add synthetic release change');
  const path = join(temp, 'receipt.json');
  const call = (candidate, receipt, baseline = served) => {
    writeFileSync(path, JSON.stringify(receipt));
    return spawnSync(process.execPath, [join(temp, 'release-preflight.mjs'), baseline, candidate, path],
      { cwd: repo, encoding: 'utf8', timeout: 20_000, env });
  };
  const notRelease = call(codeOnly, fixture(codeOnly));
  assert.equal(notRelease.status, 1);
  assert.match(notRelease.stderr, /No releasable changes|Unexpected release commit subject/);
  version('1.0.1');
  const candidate = commit('chore(release): bump version to 1.0.1');
  const valid = call(candidate, fixture(candidate));
  assert.equal(valid.status, 0, valid.stderr);
  assert.deepEqual(JSON.parse(valid.stdout), { candidate, released: served, version: '1.0.1',
    result: 'verified-snapshot-only', ci: { runId: 2031, attempt: 1, jobId: 2040 } });
  assert.equal(cmd('rev-parse', 'HEAD'), candidate);
  assert.equal(cmd('status', '--porcelain'), '');
  const stale = call(candidate, fixture(codeOnly));
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /observed fork-main tip/);
  writeFileSync(join(repo, 'extra.txt'), 'unexpected checkout change\n');
  const dirty = call(candidate, fixture(candidate));
  assert.equal(dirty.status, 1);
  assert.match(dirty.stderr, /clean checkout/);
  assert.equal(readFileSync(join(repo, 'extra.txt'), 'utf8'), 'unexpected checkout change\n');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
console.log(`Release preflight: ${states} abstract states (${passing} accepting), ${histories} append histories, ${cases.length} targeted controls, ${mutants.length}/${mutants.length} counterexamples detected, 4 real Git/CLI witnesses.`);
