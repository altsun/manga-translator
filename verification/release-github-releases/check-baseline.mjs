// Offline real-Git controls for the previous-release baseline derivation.
// Synthetic disposable history only; no network, public origin, credential or
// real release mutation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  closeSync, mkdtempSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readPreviousReleaseBaseline, readLastSuccessfulReleaseBaseline } from './baseline.mjs';
import { PAGES_ORIGIN, WORKFLOW_REF, prepareObservation } from './hosted-lib.mjs';

const root = mkdtempSync(join(tmpdir(), 'manga-github-release-baseline-check-'));
const config = join(root, 'empty-git-config');
writeFileSync(config, '');
const baseEnv = Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !/^GIT_/iu.test(key)));
Object.assign(baseEnv, {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: config,
  GIT_AUTHOR_NAME: 'Offline fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Offline fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z',
});

const nextPatch = version => {
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u.exec(version);
  assert.ok(match, 'fixture version');
  return `${match[1]}.${match[2]}.${BigInt(match[3]) + 1n}`;
};

function writeVersionFiles(repo, version, { inconsistent = false } = {}) {
  writeFileSync(join(repo, 'package.json'),
    JSON.stringify({ name: 'synthetic', version }, null, 2) + '\n');
  writeFileSync(join(repo, 'package-lock.json'),
    JSON.stringify({
      name: 'synthetic',
      version,
      packages: { '': { name: 'synthetic', version: inconsistent ? '0.0.0' : version } },
    }, null, 2) + '\n');
  writeFileSync(join(repo, 'src/version.js'), `export const APP_VERSION = "${version}";\n`);
}

let command = 0;
function runGit(repo, env, args) {
  const output = join(root, `git-output-${command++}`);
  const fd = openSync(output, 'w');
  let result;
  try {
    result = spawnSync('git', args, {
      cwd: repo, env, windowsHide: true,
      stdio: ['ignore', fd, 'ignore'],
    });
  } finally {
    closeSync(fd);
  }
  assert.equal(result.error, undefined, 'git spawn failed');
  assert.equal(result.status, 0, 'git command failed: ' + args.join(' '));
  return readFileSync(output, 'utf8');
}

function makeRepo(mode) {
  const repo = mkdtempSync(join(root, `repo-${mode}-`));
  mkdirSync(join(repo, 'src'));
  const git = (...args) => runGit(repo, baseEnv, args).trim();
  const commit = message => {
    git('add', '.');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  const app = value => writeFileSync(join(repo, 'src/app.js'), `export const app = ${value};\n`);
  git('init', '-q', '--template=');
  git('config', 'user.name', 'Offline fixture');
  git('config', 'user.email', 'fixture@example.invalid');

  if (mode === 'no-previous-release') {
    writeVersionFiles(repo, '1.2.1');
    app(1);
    commit('synthetic base without release allocation');
    app(2);
    commit('synthetic batch before first release commit');
    writeVersionFiles(repo, '1.2.2');
    const head = commit('chore(release): bump version to 1.2.2');
    return { repo, head };
  }

  writeVersionFiles(repo, '1.2.1');
  app(1);
  commit('synthetic base 1.2.1');
  app(2);
  commit('synthetic batch before 1.2.2');
  writeVersionFiles(repo, '1.2.2');
  const q = commit('chore(release): bump version to 1.2.2');
  app(3);
  commit('synthetic batch before 1.2.3');

  let pVersion = '1.2.3';
  let pSubject = 'chore(release): bump version to 1.2.3';
  if (mode === 'wrong-subject') pSubject = 'chore(release): bump version 1.2.3';
  if (mode === 'version-jump') {
    pVersion = '1.2.4';
    pSubject = 'chore(release): bump version to 1.2.4';
  }
  writeVersionFiles(repo, pVersion, { inconsistent: mode === 'inconsistent-fields' });
  if (mode === 'bundled-change') app(4);
  const p = commit(pSubject);
  app(5);
  commit('synthetic batch before 1.2.4');
  const sVersion = mode === 'version-jump' ? '1.2.5' : '1.2.4';
  writeVersionFiles(repo, sVersion);
  const head = commit(`chore(release): bump version to ${sVersion}`);
  return { repo, head, p, q };
}

let negativeControls = 0;
const valid = makeRepo('valid');
assert.deepEqual(readPreviousReleaseBaseline({ root: valid.repo, sourceSha: valid.head }),
  { sha: valid.p, version: '1.2.3' });

const fixtures = { valid };
for (const [mode, pattern] of [
  ['wrong-subject', /unexpected subject/u],
  ['bundled-change', /exactly the three version files/u],
  ['version-jump', /more than the expected version fields/u],
  ['inconsistent-fields', /Inconsistent release version metadata/u],
  ['no-previous-release', /bounded window/u],
]) {
  const fixture = makeRepo(mode);
  fixtures[mode] = fixture;
  assert.throws(() => readPreviousReleaseBaseline({
    root: fixture.repo, sourceSha: fixture.head,
  }), pattern, mode);
  negativeControls++;
}
assert.throws(() => readPreviousReleaseBaseline({
  root: valid.repo, sourceSha: valid.p,
}), /does not match expected baseline source/u);
negativeControls++;
assert.throws(() => readPreviousReleaseBaseline({
  root: valid.repo, sourceSha: '0'.repeat(40),
}), /Invalid exact baseline source input/u);
negativeControls++;

// Integration: the production prepareObservation default derives the baseline
// from the exact checkout without reading the post-publish public origin.
const tree = runGit(valid.repo, baseEnv, ['rev-parse', `${valid.head}^{tree}`]).trim();
const envBase = {
  GITHUB_REPOSITORY: 'altsun/manga-translator',
  GITHUB_REPOSITORY_ID: '1469579118',
  GITHUB_EVENT_NAME: 'workflow_run',
  GITHUB_REF: 'refs/heads/fork-main',
  GITHUB_RUN_ATTEMPT: '1',
  RUNNER_ENVIRONMENT: 'github-hosted',
  GITHUB_WORKFLOW_REF: WORKFLOW_REF,
  GITHUB_JOB: 'prepare',
  MANGA_RELEASE_GITHUB_RELEASE_ENABLED: 'true',
  SOURCE_SHA: valid.head,
  ORIGINAL_RUN_ID: '301',
  GITHUB_TOKEN: 'synthetic-read-token-0123456789',
};
const source = {
  sha: valid.head,
  tree,
  subject: 'chore(release): bump version to 1.2.4',
  workflowPath: '.github/workflows/release-attestation.yml',
};
const ci = {
  ubuntu: { runId: 101, attempt: 1, jobId: 201 },
  windows: { runId: 102, attempt: 1, jobId: 202 },
};
const qualification = {
  result: 'qualified-version-and-ci-observation-only',
  sourceSha: source.sha,
  sourceTree: source.tree,
  version: '1.2.4',
  baselineSha: valid.p,
  baselineVersion: '1.2.3',
  signingApproved: false,
  publicationApproved: false,
  ...structuredClone(ci),
};
const observedRun = {
  result: 'original-release-run-observation-only',
  sourceSha: source.sha,
  sourceTree: source.tree,
  runId: 301,
  attempt: 1,
  workflowId: 401,
  workflowPath: '.github/workflows/release-attestation.yml',
  buildJobId: 501,
  signerJobId: 502,
  publishJobId: 503,
  artifactId: 601,
  artifactName: 'release-attestation-subject',
  transportSha: '4'.repeat(64),
  artifactSize: 120,
  signingApproved: false,
  publicationApproved: false,
};
const stubs = {
  qualify: async () => structuredClone(qualification),
  recheck: async () => ({
    result: 'signer-ci-observation-only', signingApproved: false, publicationApproved: false,
  }),
  observeRun: async () => structuredClone(observedRun),
};
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { throw Error('network is forbidden in baseline controls'); };
try {
  let qualifiedBaseline;
  const observation = await prepareObservation({
    env: envBase,
    source,
    get: async () => ({}),
    root: valid.repo,
    readBaseline: async () => ({origin:PAGES_ORIGIN,sha:valid.p,version:'1.2.3'}),
    ...stubs,
    qualify: async (args) => {
      qualifiedBaseline = args.publicBaseline;
      return structuredClone(qualification);
    },
  });
  assert.equal(qualifiedBaseline.origin, PAGES_ORIGIN);
  assert.equal(qualifiedBaseline.sha, valid.p);
  assert.equal(qualifiedBaseline.version, '1.2.3');
  assert.equal(observation.baseline.sha, valid.p);
  assert.equal(observation.baseline.version, '1.2.3');

  const bad = fixtures['wrong-subject'];
  let called = 0;
  await assert.rejects(prepareObservation({
    env: { ...envBase, SOURCE_SHA: bad.head },
    source: { ...source, sha: bad.head },
    get: async () => ({}),
    root: bad.repo,
    ...stubs,
    qualify: async () => { called++; return structuredClone(qualification); },
  }), error => error?.code === 'BASELINE_IDENTITY');
  assert.equal(called, 0);
  negativeControls++;
} finally {
  globalThis.fetch = originalFetch;
}


// Independent literal historical fixture: latest allocation p failed or
// succeeded; older allocation q is a distinct successful original workflow.
// A completed failed workflow is not evidence of a served rollback.
const workflowPath='.github/workflows/release-attestation.yml';
const repoPath='/repos/altsun/manga-translator';
const req= {root:valid.repo,sourceSha:valid.head};
function history(mode='success') {
  let reads=0;
  return async path => {
    reads++;
    if(path===repoPath+'/actions/workflows/release-attestation.yml')return {id:901,path:workflowPath,state:'active'};
    const candidate=path.includes('head_sha='+valid.p) ? valid.p : path.includes('head_sha='+valid.q) ? valid.q : null;
    if(candidate){
      const newer=candidate===valid.p;
      const run={id:newer?701:702,workflow_id:901,path:workflowPath,run_attempt:1,repository:{id:1469579118},head_repository:{id:1469579118},head_sha:candidate,head_branch:'fork-main',event:'push',status:'completed',conclusion:newer&&mode==='failed'?'failure':'success'};
      if(newer&&mode==='unknown'){run.status='in_progress';run.conclusion=null}
      if(newer&&mode==='attempt')run.run_attempt=2;
      if(newer&&mode==='wrong-sha')run.head_sha=valid.q;
      if(newer&&mode==='missing')return {total_count:0,workflow_runs:[]};
      if(newer&&mode==='incomplete')return {total_count:2,workflow_runs:[run]};
      if(newer&&mode==='duplicate')return {total_count:2,workflow_runs:[run,{...run,id:703}]};
      if(newer&&mode==='changed'&&reads>3)run.id=704;
      return {total_count:1,workflow_runs:[run]};
    }
    const runId=path.includes('/701/')?701:path.includes('/702/')?702:0;
    assert.ok(runId,'unexpected fixed historical path');
    const candidateSha=runId===701?valid.p:valid.q;
    const jobs=['build','attest','publish'].map((name,index)=>({id:810+index,run_id:runId,run_attempt:1,head_sha:candidateSha,name,status:'completed',conclusion:runId===701&&mode==='failed'&&name==='publish'?'failure':'success'}));
    if(runId===701&&mode==='jobs-incomplete')jobs.pop();
    if(runId===701&&mode==='disagreement')jobs[2].conclusion='failure';
    return {total_count:3,jobs};
  };
}
const want=(sha,version,runId)=>({sha,version,runId,publishJobId:812,evidence:'last-successful-original-workflow',servedBaselineVerified:false});
assert.deepEqual(await readLastSuccessfulReleaseBaseline(req,history()),want(valid.p,'1.2.3',701));
assert.deepEqual(await readLastSuccessfulReleaseBaseline(req,history('failed')),want(valid.q,'1.2.2',702));
let historyNegatives=0;
for(const mode of ['unknown','attempt','wrong-sha','missing','incomplete','duplicate','changed','jobs-incomplete','disagreement']){
  await assert.rejects(readLastSuccessfulReleaseBaseline(req,history(mode)),mode);historyNegatives++;
}
let qualifiedAfterHistory=0;
await assert.rejects(prepareObservation({env:envBase,source,get:history(),root:valid.repo,...stubs,
  qualify:async()=>{qualifiedAfterHistory++;return qualification}}),error=>error?.code==='SERVED_BASELINE_UNVERIFIED');
assert.equal(qualifiedAfterHistory,0,'historical success cannot authorize served baseline');
await assert.rejects(prepareObservation({env:envBase,source,get:history('failed'),root:valid.repo,...stubs,
  qualify:async()=>{qualifiedAfterHistory++;return qualification}}),error=>error?.code==='SERVED_BASELINE_UNVERIFIED');
assert.equal(qualifiedAfterHistory,0,'rollback/failed publish cannot authorize served baseline');
// Actual source mutations of the baseline derivation module.
const baselineSource = readFileSync(new URL('./baseline.mjs', import.meta.url), 'utf8');
const mutationDirectory = mkdtempSync(join(root, 'mutants-'));
const mutants = [
  ['previous release subject binding omitted',
    'subject === `chore(release): bump version to ${version}`',
    'true',
    () => fixtures['wrong-subject']],
  ['exact three-file change binding omitted',
    'JSON.stringify(changed) === JSON.stringify(paths)',
    'true',
    () => fixtures['bundled-change']],
  ['version replacement binding omitted',
    'expected.every((value, index) => currentVersions[index] === value)',
    'true',
    () => fixtures['version-jump']],
  ['HEAD source binding omitted',
    "strip(git('rev-parse', '--verify', 'HEAD^{commit}')) === sourceSha",
    'true',
    () => valid],
];
let mutantsKilled = 0;
const survivors = [];
async function outcome(module, repo, sourceSha) {
  try {
    const result = module.readPreviousReleaseBaseline({ root: repo, sourceSha });
    return 'accept:' + result.sha;
  } catch {
    return 'reject';
  }
}
for (let index = 0; index < mutants.length; index++) {
  const [name, from, to, repoFactory] = mutants[index];
  assert.equal(baselineSource.split(from).length, 2, 'mutation anchor count: ' + name);
  const file = join(mutationDirectory, `baseline-mutant-${index}.mjs`);
  writeFileSync(file, baselineSource.replace(from, () => to));
  const mutant = await import(pathToFileURL(file).href);
  const fixture = repoFactory();
  const sourceSha = name === 'HEAD source binding omitted' ? fixture.p : fixture.head;
  const originalOutcome = await outcome(
    await import('./baseline.mjs'), fixture.repo, sourceSha);
  const mutantOutcome = await outcome(mutant, fixture.repo, sourceSha);
  assert.equal(originalOutcome, 'reject', 'mutation original witness accepted: ' + name);
  if (originalOutcome !== mutantOutcome) mutantsKilled++;
  else survivors.push(name);
}
let historicalMutants=0;
for(const [from,to,mode,expectedSha] of [
  ["if (allSuccess) return Object.freeze", "if (true) return Object.freeze", 'failed',valid.p],
  ["before.length === 1 && before[0].attempt === 1","before.length === 1",'attempt',valid.p],
  ["stable(await census()) === stable(before)","true",'changed',valid.p]
]){
  assert.equal(baselineSource.split(from).length,2);
  const file=join(mutationDirectory,'history-'+historicalMutants+'.mjs');
  writeFileSync(file,baselineSource.replace(from,to));
  const mutant=await import(pathToFileURL(file).href);
  const dubious=await mutant.readLastSuccessfulReleaseBaseline(req,history(mode));
  assert.equal(dubious.sha,expectedSha);historicalMutants++;
}
rmSync(root, { recursive: true, force: true });
assert.deepEqual(survivors, [], 'surviving baseline mutants: ' + survivors.join('; '));

console.log(JSON.stringify({
  scope: 'synthetic disposable Git previous-release baseline; no network or public origin',
  positive: 1,
  prepareIntegrationPositive: 1,
  negativeControls,
  historicalSuccessPositive:2,historyNegatives,defaultServedHold:2,historicalMutants,
  mutantsTotal: mutants.length,
  mutantsKilled,
  survivingMutants: survivors.length,
}, null, 2));
