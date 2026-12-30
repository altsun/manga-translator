// Shared hosted observation/verification boundary for the staged GitHub
// Releases publisher. Reuses the existing release planner qualification, dual
// exact push-CI reads, exact fixed GitHub read transport and original release
// artifact binding. No build or application execution occurs here.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, statSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { qualifyAutomaticBuild } from '../release-auto-publisher/controller.mjs';
import { recheckSignerCi } from '../release-attestation-workflow/signer-ci-binding.mjs';
import { qualificationChildEnvironment } from '../release-attestation-workflow/candidate-qualification.mjs';
import { readLastSuccessfulReleaseBaseline } from './baseline.mjs';
import {
  REPOSITORY_ID,
  REPOSITORY_FULL_NAME,
  BRANCH,
  BRANCH_REF,
  RELEASE_WORKFLOW,
  SOURCE_ARTIFACT_NAME,
  PolicyError,
} from './policy.mjs';
import { observeOriginalReleaseRun } from './source-run.mjs';

export const PAGES_ORIGIN = 'https://manga-translator-altsun.pages.dev';
export const WORKFLOW_REF =
  'altsun/manga-translator/.github/workflows/release-github-release.yml@refs/heads/fork-main';
export const OWNER_OBSERVER_REF =
  'altsun/manga-translator/.github/workflows/release-owner-observation.yml@refs/heads/fork-main';
const SHA1 = /^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u;
const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?![\s\S])/u;
const POSITIVE = /^[1-9][0-9]{0,15}$/u;
const need = (condition, code, message) => {
  if (!condition) throw new PolicyError(code, message);
};

function samePhysicalRoot(expected, observed) {
  const a = realpathSync.native(expected), b = realpathSync.native(observed);
  if (a === b) return statSync(a).isDirectory();
  if (process.platform !== 'win32') return false;
  const sa = statSync(a, { bigint: true }), sb = statSync(b, { bigint: true });
  return sa.isDirectory() && sb.isDirectory() && sa.dev !== 0n && sa.ino !== 0n &&
    sa.dev === sb.dev && sa.ino === sb.ino;
}

export function sourceFromCheckout(env, { root = process.cwd(), gitBinary = 'git' } = {}) {
  need(typeof env?.SOURCE_SHA === 'string' && SHA1.test(env.SOURCE_SHA),
    'HOSTED_SOURCE_CONTEXT', 'Invalid hosted source SHA');
  const directory = mkdtempSync(join(tmpdir(), 'manga-github-release-git-'));
  const empty = join(directory, 'empty');
  writeFileSync(empty, '', { flag: 'wx' });
  const gitEnv = qualificationChildEnvironment(process.env, directory, empty);
  const run = (...args) => execFileSync(gitBinary, [
    '--no-replace-objects', '-c', 'core.fsmonitor=false', '-C', root, ...args,
  ], {
    env: gitEnv, encoding: 'utf8', timeout: 30000,
    maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  }).replace(/\r?\n$/u, '');
  try {
    const top = run('rev-parse', '--show-toplevel');
    need(samePhysicalRoot(root, top), 'HOSTED_SOURCE_CONTEXT', 'Not exact repository root');
    const sha = run('rev-parse', '--verify', 'HEAD^{commit}');
    const tree = run('rev-parse', 'HEAD^{tree}');
    const subject = run('show', '-s', '--format=%s', 'HEAD');
    need(sha === env.SOURCE_SHA && SHA1.test(tree) &&
      !run('status', '--porcelain=v1', '--untracked-files=all'),
    'HOSTED_SOURCE_CONTEXT', 'Checkout is not the clean exact release source');
    need(typeof subject === 'string' && !/[\r\n]/u.test(subject),
      'HOSTED_SOURCE_CONTEXT', 'Invalid exact release subject');
    return { sha, tree, subject, workflowPath: RELEASE_WORKFLOW };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function validateHostedContext(env, role) {
  need(role === 'prepare' || role === 'publish' || role === 'owner-observe', 'HOSTED_CONTEXT', 'Invalid hosted role');
  const ownerObserver = role === 'owner-observe';
  need(env?.GITHUB_REPOSITORY === REPOSITORY_FULL_NAME &&
    env.GITHUB_REPOSITORY_ID === String(REPOSITORY_ID) &&
    env.GITHUB_EVENT_NAME === 'workflow_run' &&
    env.GITHUB_REF === BRANCH_REF &&
    env.GITHUB_RUN_ATTEMPT === '1' &&
    env.RUNNER_ENVIRONMENT === 'github-hosted' &&
    env.GITHUB_WORKFLOW_REF === (ownerObserver ? OWNER_OBSERVER_REF : WORKFLOW_REF) &&
    env.GITHUB_JOB === role &&
    (ownerObserver ? env.MANGA_RELEASE_OWNER_OBSERVATION_ENABLED === 'true' &&
      env.MANGA_RELEASE_RECEIPT_ENABLED === 'true' &&
      env.MANGA_RELEASE_GITHUB_RELEASE_ENABLED !== 'true' :
      env.MANGA_RELEASE_GITHUB_RELEASE_ENABLED === 'true') &&
    typeof env.SOURCE_SHA === 'string' && SHA1.test(env.SOURCE_SHA) &&
    typeof env.ORIGINAL_RUN_ID === 'string' && POSITIVE.test(env.ORIGINAL_RUN_ID) &&
    Number.isSafeInteger(Number(env.ORIGINAL_RUN_ID)),
  'HOSTED_CONTEXT', 'Wrong hosted GitHub Release workflow context');
  need(typeof env.GITHUB_TOKEN === 'string' && env.GITHUB_TOKEN.length >= 16 &&
    env.GITHUB_TOKEN.length <= 4096 &&
    !/[\s\x00-\x1f\x7f]/u.test(env.GITHUB_TOKEN),
  'HOSTED_CONTEXT', 'Missing approved GitHub credential');
  if (role === 'publish') {
    need(env.MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED === 'true',
      'HOSTED_CONTEXT', 'GitHub Release production environment flag is not enabled');
  }
}

function exactVersionSubject(subject) {
  const match = /^chore\(release\): bump version to ((?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))$/u
    .exec(subject ?? '');
  need(match !== null, 'SOURCE_SUBJECT', 'Source is not an exact version-only release commit');
  return match[1];
}

export async function prepareObservation({
  env,
  source,
  get,
  role = 'prepare',
  root = process.cwd(),
  publicBaseline,
  readBaseline = defaultReadBaseline,
  qualify = qualifyAutomaticBuild,
  recheck = recheckSignerCi,
  observeRun = observeOriginalReleaseRun,
  expectedArtifactId,
  expectedTransportSha,
} = {}) {
  validateHostedContext(env, role);
  need(source?.sha === env.SOURCE_SHA && typeof source.tree === 'string' &&
    SHA1.test(source.tree) && source.workflowPath === RELEASE_WORKFLOW,
  'SOURCE_IDENTITY', 'Checkout source does not match hosted workflow handoff');
  const version = exactVersionSubject(source.subject);
  const runId = Number(env.ORIGINAL_RUN_ID);
  let baseline = publicBaseline;
  if (baseline === undefined || baseline === null) {
    try {
      baseline = await readBaseline({ root, sourceSha: source.sha, get });
    } catch (error) {
      if (error instanceof PolicyError && error.code === 'SERVED_BASELINE_UNVERIFIED') throw error;
      throw new PolicyError('BASELINE_IDENTITY',
        'Unable to derive exact previous release baseline');
    }
  }
  need(baseline?.origin === PAGES_ORIGIN && typeof baseline.sha === 'string' &&
    SHA1.test(baseline.sha) && baseline.sha !== source.sha &&
    typeof baseline.version === 'string' && SEMVER.test(baseline.version) &&
    baseline.version !== version,
  'BASELINE_IDENTITY', 'Invalid proposed served baseline observation');
  const qualified = await qualify({
    root, source, publicBaseline: baseline, origin: baseline.origin,
  }, get);
  need(qualified?.result === 'qualified-version-and-ci-observation-only' &&
    qualified.sourceSha === source.sha && qualified.sourceTree === source.tree &&
    qualified.version === version && qualified.baselineSha === baseline.sha &&
    qualified.baselineVersion === baseline.version &&
    qualified.signingApproved === false && qualified.publicationApproved === false,
  'QUALIFICATION_IDENTITY', 'Existing version ledger qualification did not match');
  const rechecked = await recheck({
    sourceSha: source.sha,
    sourceTree: source.tree,
    subject: source.subject,
    ubuntu: qualified.ubuntu,
    windows: qualified.windows,
  }, get);
  need(rechecked?.result === 'signer-ci-observation-only' &&
    rechecked.signingApproved === false && rechecked.publicationApproved === false,
  'CI_IDENTITY', 'Independent exact CI recheck did not succeed');
  const observed = await observeRun({
    sourceSha: source.sha,
    sourceTree: source.tree,
    runId,
    ubuntu: qualified.ubuntu,
    windows: qualified.windows,
    ...(expectedArtifactId === undefined ? {} : { artifactId: expectedArtifactId }),
    ...(expectedTransportSha === undefined ? {} : { transportSha: expectedTransportSha }),
  }, get);
  need(observed?.result === 'original-release-run-observation-only' &&
    observed.sourceSha === source.sha && observed.sourceTree === source.tree &&
    observed.runId === runId && observed.attempt === 1 &&
    observed.workflowPath === RELEASE_WORKFLOW &&
    observed.artifactName === SOURCE_ARTIFACT_NAME &&
    observed.signingApproved === false && observed.publicationApproved === false,
  'ORIGINAL_RUN_OBSERVATION', 'Original release run observation did not match');

  const inputWithoutArtifact = {
    repository: {
      id: REPOSITORY_ID,
      fullName: REPOSITORY_FULL_NAME,
      private: false,
    },
    source: {
      ref: BRANCH_REF,
      branch: BRANCH,
      event: 'push',
      protected: true,
      attempt: 1,
      sha: source.sha,
      tree: source.tree,
      subject: source.subject,
      version,
      workflowPath: RELEASE_WORKFLOW,
    },
    baseline: { sha: baseline.sha, version: baseline.version },
    qualification: {
      result: qualified.result,
      sourceSha: qualified.sourceSha,
      sourceTree: qualified.sourceTree,
      version: qualified.version,
      baselineSha: qualified.baselineSha,
      baselineVersion: qualified.baselineVersion,
      signingApproved: false,
      publicationApproved: false,
      ubuntu: { ...qualified.ubuntu },
      windows: { ...qualified.windows },
    },
    ciRecheck: {
      result: rechecked.result,
      signingApproved: false,
      publicationApproved: false,
    },
    originalRun: {
      id: observed.runId,
      attempt: 1,
      workflowId: observed.workflowId,
      workflowPath: RELEASE_WORKFLOW,
      event: 'push',
      headBranch: BRANCH,
      headSha: observed.sourceSha,
      repositoryId: REPOSITORY_ID,
      headRepositoryId: REPOSITORY_ID,
      status: 'completed',
      conclusion: 'success',
      buildJobId: observed.buildJobId,
      signerJobId: observed.signerJobId,
      publishJobId: observed.publishJobId,
      artifactId: observed.artifactId,
      artifactName: observed.artifactName,
      transportSha: observed.transportSha,
      artifactSize: observed.artifactSize,
    },
  };
  return { version, baseline, source, observed, inputWithoutArtifact };
}

export function handoffOutputs(observation) {
  const { observed, version, baseline, source } = observation;
  const ci = observation.inputWithoutArtifact.qualification;
  return [
    ['source-sha', source.sha],
    ['source-tree', source.tree],
    ['version', version],
    ['baseline-sha', baseline.sha],
    ['baseline-version', baseline.version],
    ['release-run-id', String(observed.runId)],
    ['release-attempt', '1'],
    ['artifact-id', String(observed.artifactId)],
    ['transport-sha', observed.transportSha],
    ['build-job-id', String(observed.buildJobId)],
    ['signer-job-id', String(observed.signerJobId)],
    ['publish-job-id', String(observed.publishJobId)],
    ['ubuntu-run', String(ci.ubuntu.runId)],
    ['ubuntu-attempt', String(ci.ubuntu.attempt)],
    ['ubuntu-job', String(ci.ubuntu.jobId)],
    ['windows-run', String(ci.windows.runId)],
    ['windows-attempt', String(ci.windows.attempt)],
    ['windows-job', String(ci.windows.jobId)],
  ].map(([key, value]) => `${key}=${value}\n`).join('');
}

export const HANDOFF_ENV_KEYS = Object.freeze([
  'source-sha', 'source-tree', 'version', 'baseline-sha', 'baseline-version',
  'release-run-id', 'release-attempt', 'artifact-id', 'transport-sha',
  'build-job-id', 'signer-job-id', 'publish-job-id',
  'ubuntu-run', 'ubuntu-attempt', 'ubuntu-job',
  'windows-run', 'windows-attempt', 'windows-job',
]);

export function verifyHandoff(env, observation) {
  const expected = Object.fromEntries(handoffOutputs(observation).trim().split('\n')
    .map(line => line.split('=')));
  for (const key of HANDOFF_ENV_KEYS) {
    const envKey = 'HANDOFF_' + key.toUpperCase().replaceAll('-', '_');
    need(env?.[envKey] === expected[key], 'HANDOFF_IDENTITY',
      'Prepare/publish handoff differs from independent observation');
  }
  return true;
}

export function allowedBridgeEnvironment(env, home) {
  const keep = ['GITHUB_REPOSITORY', 'GITHUB_REPOSITORY_ID', 'RUNNER_ENVIRONMENT',
    'GITHUB_RUN_ATTEMPT', 'MANGA_RELEASE_GITHUB_RELEASE_ENABLED', 'GITHUB_WORKSPACE',
    'RUNNER_TEMP', 'SOURCE_SHA', 'ORIGINAL_RUN_ID'];
  const child = { PATH: '/usr/bin:/bin', HOME: home, LC_ALL: 'C',
    PYTHONDONTWRITEBYTECODE: '1', GH_TOKEN: env.GITHUB_TOKEN,
    GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' };
  if (env.GITHUB_JOB === 'owner-observe') {
    validateHostedContext(env, 'owner-observe');
    keep.push('GITHUB_EVENT_NAME', 'GITHUB_REF', 'GITHUB_WORKFLOW_REF', 'GITHUB_JOB',
      'MANGA_RELEASE_OWNER_OBSERVATION_ENABLED', 'MANGA_RELEASE_RECEIPT_ENABLED');
  }
  for (const key of keep) if (env[key] !== undefined) child[key] = env[key];
  return child;
}

async function defaultReadBaseline({ root, sourceSha, get }) {
  // The historical success observer establishes what ran successfully, not
  // which deployment was actually served before the current publication.
  // The original job output is not a durable downstream receipt today.
  const previous = await readLastSuccessfulReleaseBaseline({ root, sourceSha }, get);
  need(previous.servedBaselineVerified === true, 'SERVED_BASELINE_UNVERIFIED',
    'Historical success cannot establish the original served baseline');
  // No production reader/receipt adapter is installed. Keep this gate closed
  // rather than project a history-derived SHA into served authority.
  throw new PolicyError('SERVED_BASELINE_UNVERIFIED', 'No durable original served baseline receipt');
}
