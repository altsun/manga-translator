import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync,
  symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { fingerprintStaticArtifact, verifyFixtureArtifactReceipt } from '../../scripts/release-artifact-receipt.mjs';

const repo = 1469579118;
const sourceSha = '1'.repeat(40), tree = '2'.repeat(40), baselineSha = '3'.repeat(40), baselineTree = '4'.repeat(40);
const environment = 'offline-artifact-fixture', intent = 'inspect-forward-release-artifact';
const now = 1_000_000;
const expectedPaths = ['index.html', '_headers', 'src/demo.js'];
const pathsAndText = [
  ['index.html', '<!doctype html><title>fixture</title>\n'],
  ['_headers', '/*\n  X-Content-Type-Options: nosniff\n'],
  ['src/demo.js', 'export const demo = 1;\n'],
];
const fixtureRoot = mkdtempSync(join(tmpdir(), 'manga-artifact-fixture-'));
const stage = join(fixtureRoot, 'next'), oldStage = join(fixtureRoot, 'rollback');
const syntheticOrigin = new URL('../../scripts/release-artifact-receipt.mjs', import.meta.url);
const ciKeys = () => ({ ubuntu: { runId: 9, attempt: 2, jobId: 12 }, windows: { runId: 19, attempt: 3, jobId: 22 } });
function ciSnapshot(isWindows = false) {
  const { runId, attempt, jobId } = ciKeys()[isWindows ? 'windows' : 'ubuntu'];
  const run = {
    id: runId, run_number: 7, run_attempt: attempt, repository: { id: repo }, head_repository: { id: repo },
    workflow_id: isWindows ? 465186990 : 452272213,
    path: isWindows ? '.github/workflows/windows-ci.yml' : '.github/workflows/ci.yml', event: 'push', head_branch: 'fork-main',
    head_sha: sourceSha, status: 'completed', conclusion: 'success',
  };
  const runs = () => ({ total_count: 1, workflow_runs: [structuredClone(run)] });
  return {
    branch: { repositoryId: repo, name: 'fork-main', commit: { sha: sourceSha }, treeSha: tree },
    runsBeforeJobs: runs(), runsAfterJobs: runs(),
    attemptJobs: { total_count: 1, jobs: [{
      id: jobId, run_id: runId, run_attempt: attempt, head_sha: sourceSha,
      name: isWindows ? 'Windows unit, verification, and static build' : 'Unit, verification, and static build', status: 'completed', conclusion: 'success',
    }] },
  };
}
// Oracle projects an authored text inventory in explicit path order, not
// fingerprintStaticArtifact output or the filesystem enumerator's order.
const independentDigests = (index, headers, script) => {
  const ordered = [headers, index, script];
  const h = x => createHash('sha256').update(x).digest('hex');
  const slot = ([path, str]) => [path, Buffer.byteLength(str, 'utf8'), h(str)];
  const framed = ordered.map(([path, text]) => `${path.length}:${path}:${Buffer.byteLength(text, 'utf8')}:${text}`).join('');
  return {
    digest: h('manga-static-artifact-payload-v1\n' + framed),
    manifestDigest: h('manga-static-artifact-manifest-v1\n' + JSON.stringify(ordered.map(slot)) + '\n'),
  };
};
const targetDigests = independentDigests(...pathsAndText);
const rollbackPathsAndText = [pathsAndText[0], pathsAndText[1], ['src/demo.js', 'export const demo = 0;\n']];
const rollbackDigests = independentDigests(...rollbackPathsAndText);

// Test-only adapter for our private, non-concurrently modified directory. It
// never follows the known symlink negative and is not a production archiver.
function collect(dir, prefix = '') {
  const entries = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name), rel = prefix + name, stat = lstatSync(p);
    if (stat.isDirectory()) entries.push(...collect(p, rel + '/'));
    else if (stat.isFile()) entries.push({ path: rel, kind: 'regular-file', bytes: readFileSync(p) });
    else entries.push({ path: rel, kind: stat.isSymbolicLink() ? 'symlink' : 'other' });
  }
  return entries;
}

try {
  mkdirSync(join(stage, 'src'), { recursive: true });
  mkdirSync(join(oldStage, 'src'), { recursive: true });
  for (const [p, str] of pathsAndText) writeFileSync(join(stage, p), str, { flag: 'wx' });
  for (const [p, str] of rollbackPathsAndText) writeFileSync(join(oldStage, p), str, { flag: 'wx' });
  const observation = observedAt => ({
    repositoryId: repo, environment, intent, revision: 1, baselineSha, approvalId: 'fixture-approval',
    approvalState: 'unused', observedAt, ci: ciSnapshot(), windowsCi: ciSnapshot(true),
  });
  const valid = (entries = collect(stage), rollbackEntries = collect(oldStage)) => ({
    now, entries,
    source: { repositoryId: repo, sha: sourceSha, tree, baselineSha,
      relation: 'strict-descendant-fixture', expectedPaths: [...expectedPaths] },
    proof: { kind: 'synthetic-trusted-verifier-result-v1', verdict: 'verified-fixture',
      repositoryId: repo, sourceSha, sourceTree: tree, ...targetDigests, verifiedAt: now - 20,
      checkoutSha: sourceSha, checkoutTree: tree, ci: ciKeys() },
    approval: { id: 'fixture-approval', repositoryId: repo, environment, intent, sourceSha, sourceTree: tree,
      baselineSha, baselineTree, revision: 1, ...targetDigests, ci: ciKeys(),
      rollbackDigest: rollbackDigests.digest, rollbackManifestDigest: rollbackDigests.manifestDigest,
      approvedAt: now - 10, expiresAt: now + 1_000 },
    rollback: { kind: 'synthetic-rollback-file-receipt-v1', verdict: 'verified-fixture',
      sourceSha: baselineSha, sourceTree: baselineTree, availableUntil: now + 2_000,
      entries: rollbackEntries,
      expectedPaths: [...expectedPaths] },
    before: observation(now - 15),
    after: observation(now - 5),
  });
  const setWindowsId = (observation, identity, value) => {
    const windows = observation.windowsCi;
    const job = windows.attemptJobs.jobs[0];
    if (identity === 'jobId') {
      job.id = value;
      return;
    }
    const runKey = identity === 'runId' ? 'id' : 'run_attempt';
    const jobKey = identity === 'runId' ? 'run_id' : 'run_attempt';
    windows.runsBeforeJobs.workflow_runs[0][runKey] = value;
    windows.runsAfterJobs.workflow_runs[0][runKey] = value;
    job[jobKey] = value;
  };
  const bindSameLaneId = (fixture, identity) => {
    // Deliberately change every independently matched receipt so only the
    // cross-workflow identity condition can detect this corruption.
    const value = fixture.approval.ci.ubuntu[identity];
    fixture.approval.ci.windows[identity] = value;
    fixture.proof.ci.windows[identity] = value;
    for (const observation of [fixture.before, fixture.after]) setWindowsId(observation, identity, value);
  };
  const fixture = valid();
  const expectedSnapshot = {
    result: 'verified-fixture-snapshot-only', repositoryId: repo, environment, intent, sourceSha,
    sourceTree: tree, approvalId: 'fixture-approval', ...targetDigests, fileCount: 3,
    byteCount: pathsAndText.reduce((size, [, str]) => size + Buffer.byteLength(str, 'utf8'), 0),
  };
  assert.deepEqual(verifyFixtureArtifactReceipt(fixture), expectedSnapshot);
  const sharedAttemptNumber = valid();
  bindSameLaneId(sharedAttemptNumber, 'attempt');
  assert.deepEqual(verifyFixtureArtifactReceipt(sharedAttemptNumber), expectedSnapshot,
    'attempt numbers are local to distinct workflow runs, not globally unique');
  assert.deepEqual(verifyFixtureArtifactReceipt({ ...fixture, entries: [...fixture.entries].reverse() }), expectedSnapshot);
  assert.deepEqual(verifyFixtureArtifactReceipt(valid()), expectedSnapshot,
    'same supplied unused snapshot repeats inspection, not an atomic authorization');
  const realInputs = fixture.entries, oldInputs = fixture.rollback.entries;
  const mustReject = (entries, paths = expectedPaths) => assert.throws(() => fingerprintStaticArtifact(entries, paths));
  const regular = name => ({ path: name, kind: 'regular-file', bytes: Buffer.from('x') });
  for (const p of ['../index.html', '/index.html', 'src/../demo.js', 'src//demo.js', 'src/Demo.js',
    'src/demo.js/', 'src/demo.js.', 'src/demo.js\n', 'src/demo.js\0', 'src\\demo.js', 'src/%2edemo.js', 'src/aux.js', 'vendor/.env', 'src/é.js']) {
    mustReject([...realInputs.slice(0, 2), regular(p)]);
  }
  mustReject([...realInputs, regular('vendor/extra.js')]);
  mustReject(realInputs.slice(0, 2));
  mustReject([...realInputs.slice(0, 2), realInputs[0]]);
  mustReject(realInputs, ['index.html', '_headers', 'src/demo.js', 'src/Demo.js']);
  mustReject(realInputs, ['index.html', 'src/demo.js']);
  mustReject([{ ...realInputs[0], bytes: 'not bytes' }, ...realInputs.slice(1)]);
  mustReject([{ ...realInputs[0], bytes: Buffer.from(new SharedArrayBuffer(4)) }, ...realInputs.slice(1)]);
  mustReject([{ ...realInputs[0], bytes: Buffer.alloc(8 * 1024 * 1024 + 1) }, ...realInputs.slice(1)]);
  const big = Buffer.alloc(8 * 1024 * 1024);
  const oversized = ['index.html', '_headers', 'src/x.js', 'src/y.js', 'src/z.js'];
  mustReject(oversized.map(path => ({ path, kind: 'regular-file', bytes: big })), oversized);
  mustReject([{ ...realInputs[0], kind: 'symlink' }, ...realInputs.slice(1)]);
  let inventoryPasses = 0;
  for (let mask = 0; mask < 64; mask++) {
    const f = realInputs.map((entry, i) => {
      const choice = (mask >> (2 * i)) & 3;
      if (choice === 1) return { ...entry, path: realInputs[(i + 1) % realInputs.length].path };
      if (choice === 2) return { ...entry, path: 'src/unexpected.js' };
      if (choice === 3) return { ...entry, kind: 'symlink' };
      return entry;
    });
    if (mask === 0 || mask === 0b010101) {
      // Authored inventory oracle: leave all three labels in place or rotate
      // all three. Rotation preserves the set, but not the path-to-byte map.
      const measured = fingerprintStaticArtifact(f, expectedPaths);
      if (mask === 0) assert.deepEqual(measured, { ...targetDigests, fileCount: 3, byteCount: expectedSnapshot.byteCount });
      else assert.notEqual(measured.digest, targetDigests.digest);
      inventoryPasses++;
    } else mustReject(f);
  }
  assert.equal(inventoryPasses, 2);
  // Positive/negative checks using actual filesystem entries, not mocked bytes.
  writeFileSync(join(stage, 'src', 'extra.js'), 'extra');
  mustReject(collect(stage));
  rmSync(join(stage, 'src', 'extra.js'));
  rmSync(join(stage, 'src', 'demo.js'));
  mustReject(collect(stage));
  let nativeSymlink = 'not-run-platform-privilege';
  if (process.platform !== 'win32') {
    symlinkSync('../index.html', join(stage, 'src', 'demo.js'));
    mustReject(collect(stage));
    rmSync(join(stage, 'src', 'demo.js'));
    nativeSymlink = 'rejected';
  }
  writeFileSync(join(stage, 'src', 'demo.js'), pathsAndText[2][1], { flag: 'wx' });
  assert.deepEqual(verifyFixtureArtifactReceipt(valid()), expectedSnapshot);
  rmSync(join(oldStage, 'src', 'demo.js'));
  assert.throws(() => verifyFixtureArtifactReceipt(valid()), /Unexpected artifact file count/);
  writeFileSync(join(oldStage, 'src', 'demo.js'), rollbackPathsAndText[2][1], { flag: 'wx' });
  assert.deepEqual(verifyFixtureArtifactReceipt(valid()), expectedSnapshot);

  const faultModel = [
    x => { x.source.repositoryId++; },
    x => { x.source.tree = baselineSha; },
    x => { x.source.relation = 'unknown'; },
    x => { x.entries[0].bytes = Buffer.from('artifact changed'); },
    x => { x.proof.verdict = 'unknown'; },
    x => { x.approval.environment = 'production'; },
    x => { x.approval.intent = 'rollback'; },
    x => { x.after.approvalState = 'consumed'; },
    x => { x.after.revision++; },
    x => { x.before.observedAt = now - 120_001; },
    x => { x.after.ci.runsBeforeJobs.workflow_runs[0].workflow_id++; },
    x => { x.proof.ci.ubuntu.attempt--; },
    x => bindSameLaneId(x, 'runId'),
    x => bindSameLaneId(x, 'jobId'),
  ];
  // Exhaustive all-good intersection over independent adversarial factors.
  // Oracle is the authored single accepted bitmask, not the binder output.
  let passes = 0;
  for (let mask = 0; mask < 2 ** faultModel.length; mask++) {
    const f = valid(realInputs.map(entry => ({ ...entry })), oldInputs);
    for (const [bit, fail] of faultModel.entries()) if ((mask >> bit) & 1) fail(f);
    if (mask === 0) {
      assert.deepEqual(verifyFixtureArtifactReceipt(f), expectedSnapshot);
      passes++;
    } else {
      assert.throws(() => verifyFixtureArtifactReceipt(f), undefined, String(mask));
    }
  }
  assert.equal(passes, 1);
  const targeted = [
    [x => { delete x.before.approvalState; }, /replay or unknown/],
    [x => { x.after.approvalId = 'another-approval'; }, /authorization state changed/],
    [x => { x.approval.expiresAt = now; }, /Stale/],
    [x => { x.proof.verifiedAt = now; }, /Stale/],
    [x => { x.after.baselineSha = x.source.sha; }, /authorization state changed/],
    [x => { x.before.ci.branch.repositoryId++; }, /CI branch provenance/],
    [x => { x.before.ci.branch.treeSha = baselineSha; }, /CI branch provenance/],
    [x => { x.after.ci.attemptJobs.jobs[0].head_sha = baselineSha; }, /mismatched build job/],
    [x => { x.after.ci.attemptJobs.jobs[0].conclusion = 'failure'; }, /failed/],
    [x => { x.before.ci.runsAfterJobs.workflow_runs[0].run_attempt++; }, /evidence changed/],
    [x => { x.approval.ci.ubuntu.jobId++; }, /CI attempt does not match/],
    [x => { x.proof.sourceTree = baselineSha; }, /Fixture provenance/],
    [x => { x.approval.sourceSha = baselineSha; }, /Approval is not bound/],
    [x => { x.approval.manifestDigest = '0'.repeat(64); }, /manifest/],
    [x => { x.proof.checkoutSha = baselineSha; }, /checkout/],
    [x => { x.proof.checkoutTree = baselineTree; }, /checkout/],
    [x => { x.before.ci.runsBeforeJobs.workflow_runs[0].event = 'pull_request'; }, /workflow run scope/],
    [x => { x.after.windowsCi.runsAfterJobs.workflow_runs[0].event = 'workflow_dispatch'; }, /Windows CI run scope/],
    [x => { x.before.windowsCi.attemptJobs.jobs[0].conclusion = 'failure'; }, /Failed or mismatched Windows/],
    [x => { x.after.windowsCi.runsAfterJobs.workflow_runs[0].run_attempt++; }, /Windows CI changed/],
    [x => { x.proof.ci.windows.runId++; }, /CI attempt/],
    [x => { delete x.rollback.entries; }, /artifact file count/],
    [x => { x.rollback.availableUntil = now - 1; }, /expired.*rollback/],
    [x => { x.rollback.entries[2].bytes = Buffer.from('wrong prior bytes'); }, /Rollback fixture bytes/],
    [x => {
      x.rollback.entries = x.entries;
      x.approval.rollbackDigest = x.approval.digest;
      x.approval.rollbackManifestDigest = x.approval.manifestDigest;
    }, /Forward and rollback fixture bytes must be distinct/],
    [x => bindSameLaneId(x, 'runId'), /distinct run IDs/],
    [x => bindSameLaneId(x, 'jobId'), /distinct job IDs/],
    [x => setWindowsId(x.before, 'runId', x.approval.ci.ubuntu.runId), /distinct run IDs/],
    [x => setWindowsId(x.after, 'jobId', x.approval.ci.ubuntu.jobId), /distinct job IDs/],
  ];
  for (const [modify, error] of targeted) {
    const f = valid();
    modify(f);
    assert.throws(() => verifyFixtureArtifactReceipt(f), error);
  }
  const mutants = [
    ['measured.digest === approval.digest', 'true', x => { x.approval.digest = '0'.repeat(64); }, /approval digest/],
    ["observation.approvalState === 'unused'", 'true', faultModel[7], /replay/],
    ["approval.intent === intent", 'true', faultModel[6], /rollback/],
    ['proof.sourceTree === source.tree', 'true', targeted[11][0], /Fixture provenance/],
    ['sameCi(ci, proof.ci?.ubuntu)', 'true', faultModel[11], /CI attempt/],
    ['now < approval.expiresAt', 'true', targeted[2][0], /Stale/],
    ["entry.kind === 'regular-file'", 'true', x => { x.entries[0].kind = 'symlink'; }, /regular file snapshot/],
    ['proof.checkoutSha === source.sha', 'true', targeted[14][0], /checkout/],
    ['rollback.availableUntil >= approval.expiresAt', 'true', targeted[22][0], /expired.*rollback/],
    ['ci.runId !== windows.runId', 'true', x => bindSameLaneId(x, 'runId'), /distinct run IDs/],
    ['ci.jobId !== windows.jobId', 'true', x => bindSameLaneId(x, 'jobId'), /distinct job IDs/],
  ];
  const original = readFileSync(syntheticOrigin, 'utf8').replace("'./release-preflight.mjs'",
    JSON.stringify(new URL('../../scripts/release-preflight.mjs', import.meta.url).href));
  for (const [i, [rule, replacement, makeInvalid, error]] of mutants.entries()) {
    const f = valid();
    makeInvalid(f);
    assert.throws(() => verifyFixtureArtifactReceipt(f), error);
    assert.equal(original.split(rule).length, 2);
    const path = join(fixtureRoot, 'mutant-' + i + '.mjs');
    writeFileSync(path, original.replace(rule, replacement), { flag: 'wx' });
    try {
      const mutated = await import(pathToFileURL(path));
      assert.equal(mutated.verifyFixtureArtifactReceipt(f).result, expectedSnapshot.result);
    } finally {
      rmSync(path);
    }
  }
  console.log(JSON.stringify({ worlds: 2 ** faultModel.length, passes, targetedReceipts: targeted.length,
    mutantsRejected: mutants.length, inventoryWorlds: 64, inventoryPasses, ...targetDigests, nativeSymlink }));
} finally {
  rmSync(fixtureRoot, { recursive: true, force: true });
}
