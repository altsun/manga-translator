import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { hook, pushArgs, pushEnvironment } from '../../scripts/release-rehearsal-app-write.mjs';
import { noChecks, target, verifyEffectiveRules, verifyExpectedDenial, verifyHistoricalPush, verifyNegativeFixture, verifyRules }
  from '../../scripts/release-ruleset-controller.mjs';

const repo = 'altsun/manga-translator';
const name = 'Unit, verification, and static build';
const A = 'a15c7b3c1b50c5e19a058772a2f3f0aa52d27d7d';
const N = '1eb3ea7bccfa0e1c787a35d05a72185af8046cfa';
const scope = () => ({ source: repo, source_type: 'Repository', target: 'branch',
  enforcement: 'active', conditions: { ref_name: { include: [target], exclude: [] } } });
const rules = () => [{
  ...scope(), id: 30298598, updated_at: '2026-12-23T07:06:30.152Z',
  bypass_actors: [{ actor_id: 6354500, actor_type: 'Integration', bypass_mode: 'always' }],
  rules: [{ type: 'creation' }, { type: 'update', parameters: { update_allows_fetch_and_merge: false } }],
}, {
  ...scope(), id: 30298496, updated_at: '2026-12-23T07:05:02.919Z', bypass_actors: [],
  rules: [{ type: 'deletion' }, { type: 'non_fast_forward' },
    { type: 'required_status_checks', parameters: {
      strict_required_status_checks_policy: false, do_not_enforce_on_create: false,
      required_status_checks: [{ context: name, integration_id: 15368 }],
    } }],
}];
const expected = { sha: A, run: 51267761530, attempt: 1, job: 158364928039 };
const receipt = () => {
  const run = { id: expected.run, run_number: 9, run_attempt: 1, repository: { id: 1469579118 },
    head_repository: { id: 1469579118 }, workflow_id: 452272213, path: '.github/workflows/ci.yml',
    event: 'push', head_branch: 'fork-main', head_sha: A, status: 'completed', conclusion: 'success' };
  const check = { id: 4000, app: { id: 15368 }, name, head_sha: A, status: 'completed', conclusion: 'success' };
  const job = { id: expected.job, run_id: expected.run, run_attempt: 1, name, head_sha: A,
    status: 'completed', conclusion: 'success', check_run_url: `https://api.github.com/repos/${repo}/check-runs/4000` };
  const list = () => ({ total_count: 1, workflow_runs: [structuredClone(run)] });
  return [expected, list(), { total_count: 1, jobs: [job] }, list(), check];
};
const faults = [
  ([w]) => { w.conditions.ref_name.include.push('refs/heads/fork-main'); },
  ([w]) => { w.updated_at = '2026-12-23T07:06:31.152Z'; },
  ([w]) => { w.rules[1].parameters.update_allows_fetch_and_merge = true; },
  ([w]) => { w.bypass_actors.push({ actor_type: 'OrganizationAdmin' }); },
  (([,i]) => { i.bypass_actors.push({ actor_type: 'Integration', actor_id: 6354500 }); }),
  (([,i]) => { i.rules[2].parameters.do_not_enforce_on_create = true; }),
  (([,i]) => { i.rules[2].parameters.required_status_checks[0].integration_id = 6354500; }),
  ((_r, [,b]) => { b.workflow_runs[0].event = 'pull_request'; }),
  ((_r, [,,j]) => { j.jobs[0].run_attempt++; }),
  ((_r, [,,,a]) => { a.workflow_runs[0].run_attempt++; }),
  ((_r, [,,,,c]) => { c.app.id = 6354500; }),
  ((_r, [,,,,c]) => { c.conclusion = 'neutral'; }),
];
let valid = 0;
for (let i = 0; i < 2 ** faults.length; i++) {
  const r = rules(), c = receipt();
  for (const [bit, alter] of faults.entries()) if (i & (1 << bit)) alter(r, c);
  const check = () => { verifyRules(...r); verifyHistoricalPush(...c); };
  if (i === 0) { check(); valid++; }
  else assert.throws(check);
}
const redacted = rules();
delete redacted[0].bypass_actors;
delete redacted[1].bypass_actors;
assert.equal(verifyRules(...redacted), 'owner-audited-bypass-visible-fields-rechecked');
assert.equal(verifyRules(...rules()), 'both-visible');
const effective = [[30298598, 'creation'], [30298598, 'update'], [30298496, 'deletion'],
  [30298496, 'non_fast_forward'], [30298496, 'required_status_checks']]
  .map(([ruleset_id, type]) => ({ ruleset_id, type }));
verifyEffectiveRules([...effective].reverse());
assert.throws(() => verifyEffectiveRules(effective.slice(1)), /incomplete active rules/);
assert.throws(() => verifyEffectiveRules([...effective, { ruleset_id: 99, type: 'required_signatures' }]), /incomplete active rules/);
redacted[1].updated_at = '2026-12-23T07:05:03.919Z';
assert.throws(() => verifyRules(...redacted), /Integrity rule changed/);
for (const stamp of ['2026-12-23T07:06:30.152001Z', '2026-12-23T07:06:30.1520Z',
  '2026-12-23T07:06:30.15Z', '2026-12-23T07:06:30.151Z', '2026-12-23T07:06:30Z']) {
  const q = rules(); q[0].updated_at = stamp;
  assert.throws(() => verifyRules(...q), /Writer rule changed/);
}
const offset = rules();
offset[0].updated_at = '2026-12-23T14:06:30.152+07:00';
assert.equal(verifyRules(...offset), 'both-visible');
noChecks({ total_count: 0, check_runs: [] }, { total_count: 0, statuses: [] });
assert.throws(() => noChecks({ total_count: 1, check_runs: [] }, { total_count: 0, statuses: [] }));
assert.throws(() => noChecks({ total_count: 0, check_runs: [] }, { total_count: 0 }));

const fixturePath = 'verification/sandbox-ruleset-rehearsal/untested-control.txt';
const zeroOid = '0'.repeat(40);
const liveOid = 'c'.repeat(40);
const addition = `:000000 100644 ${zeroOid} ${liveOid} A\0${fixturePath}\0`;
verifyNegativeFixture(addition);
const invalidFixtures = [
  addition.replace(fixturePath, 'docs/untested-control.md'),
  addition.replace(fixturePath, '.github/workflows/untested-control.yml'),
  addition.replace('100644', '100755'),
  addition.replace('100644', '120000'),
  addition.replace('100644', '160000'),
  addition.replace(' A\0', ' M\0'),
  addition.replace(liveOid, zeroOid),
  addition + addition,
  addition.slice(0, -1),
];
for (const diff of invalidFixtures) {
  assert.throws(() => verifyNegativeFixture(diff),
    { message: 'Pinned negative fixture must be exactly one added non-executable regular file at its approved path' });
}

const denial = { status: 1, signal: null,
  stderr: `remote: error: GH013: Repository rule violations found for ${target}.\nremote: - Required status check "${name}" is expected.\nerror: failed to push some refs to 'https://github.com/altsun/manga-translator.git'\n`,
  stdout: `!\t${N}:${target}\t[remote rejected] (push declined due to repository rule violations)\n` };
verifyExpectedDenial(denial, A);
verifyExpectedDenial({ ...denial, stderr: denial.stderr.replace(`${target}.\n`, `${target} \t\n`) }, A);
for (const [changes, sha] of [
  [{ status: 0 }, A], [{ signal: 'SIGTERM' }, A], [{ stderr: 'Permission denied' }, A],
  [{ stderr: denial.stderr.replace(name, 'some other check') }, A],
  [{ stderr: denial.stderr + 'remote: - Cannot update this protected ref.\n' }, A],
  [{ stderr: denial.stderr.replace(target, 'refs/heads/fork-main') }, A],
  [{ stderr: denial.stderr.replace(target, `${target}-longer`) }, A],
  [{ stderr: denial.stderr + `remote: error: GH013: Repository rule violations found for ${target}.\n` }, A],
  [{ stderr: denial.stderr + 'remote: error: unrelated remote failure\n' }, A],
  [{ stdout: denial.stdout.replace(N, A) }, A],
  [{ stdout: denial.stdout.replace(N, '') }, A],
  [{ stdout: denial.stdout + denial.stdout }, A],
  [{ stdout: denial.stdout + `*\t${A}:refs/heads/other\t[new branch]\n` }, A],
  [{ stdout: denial.stdout.replace(target, 'refs/heads/fork-main') }, A],
  [{ stdout: denial.stdout.replace('remote rejected', 'rejected') }, A], [{}, 'd'.repeat(40)],
]) assert.throws(() => verifyExpectedDenial({ ...denial, ...changes }, sha));

const tmp = mkdtempSync(join(tmpdir(), 'ruleset-controller-git-'));
try {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^git_/iu.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull });
  const local = join(tmp, 'local'), remote = join(tmp, 'remote'), hooks = join(tmp, 'hooks');
  mkdirSync(local); mkdirSync(hooks);
  const command = (cwd, args, override = env) => spawnSync('git', args,
    { cwd, env: override, encoding: 'utf8', timeout: 5000 });
  const ok = (cwd, args) => {
    const p = command(cwd, args);
    assert.equal(p.status, 0, p.stderr);
    return p.stdout.trim();
  };
  ok(local, ['init', '-q', '--template=']);
  ok(local, ['config', 'user.name', 'Offline']);
  ok(local, ['config', 'user.email', 'fixture@example.invalid']);
  ok(tmp, ['init', '--bare', '-q', remote]);
  ok(local, ['commit', '-qm', 'seed', '--allow-empty']);
  const old = ok(local, ['rev-parse', 'HEAD']);
  ok(local, ['commit', '-qm', 'advance', '--allow-empty']);
  const next = ok(local, ['rev-parse', 'HEAD']);
  writeFileSync(join(hooks, 'pre-push'), hook, { mode: 0o700 });
  const launch = (oldOid, newOid) => command(local, pushArgs(hooks, remote, newOid, target),
    pushEnvironment(env, { url: remote, oldOid, newOid, ref: target }));
  assert.equal(launch('0'.repeat(40), old).status, 0);
  assert.equal(ok(remote, ['rev-parse', target]), old);
  assert.notEqual(launch('0'.repeat(40), next).status, 0);
  assert.equal(ok(remote, ['rev-parse', target]), old);
  assert.equal(launch(old, next).status, 0);
  assert.equal(ok(remote, ['rev-parse', target]), next);
  mkdirSync(join(local, 'verification', 'sandbox-ruleset-rehearsal'), { recursive: true });
  writeFileSync(join(local, fixturePath), 'Synthetic untested control.\n');
  ok(local, ['add', '--', fixturePath]);
  ok(local, ['commit', '-qm', 'normal negative fixture']);
  const after = ok(local, ['rev-parse', 'HEAD']);
  verifyNegativeFixture(ok(local, ['diff', '--raw', '-z', '--abbrev=40', '--no-ext-diff',
    '--no-renames', next, after, '--']));
  mkdirSync(join(remote, 'hooks'), { recursive: true });
  writeFileSync(join(remote, 'hooks', 'pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  const rejected = launch(next, after);
  assert.equal(rejected.status, 1, rejected.stderr);
  const records = rejected.stdout.split(/\r?\n/u).filter(line => line.includes('\t'));
  assert.equal(records.length, 1);
  assert.equal(records[0].split('\t')[1], `${after}:${target}`);
  assert.match(records[0], /\[remote rejected\]/u);
  assert.equal(ok(remote, ['rev-parse', target]), next);
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(`Ruleset controller: 4096 modeled snapshots (${valid} accepts), exact-time redaction controls, 16 denial negatives, 9 fixture refusals, 4 native Git checks. No provider evaluation.`);
