// Offline binder for independently collected, normalized reads. No provider client.
import { execFileSync } from 'node:child_process';
import { devNull } from 'node:os';
import { fileURLToPath } from 'node:url';
import { verifyCiReceipt } from './release-preflight.mjs';

const expectedRepo = 1469579118;
const productionBranch = 'release-pages';
const productionRef = `refs/heads/${productionBranch}`;
const oid = x => typeof x === 'string' && /^[a-f0-9]{40}$/u.test(x);
const version = x => typeof x === 'string' && /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u.test(x);
const identifier = x => typeof x === 'string' && /^[A-Za-z0-9-]{1,128}$/u.test(x);
const positiveId = x => Number.isSafeInteger(x) && x > 0;
const require = (condition, error) => { if (!condition) throw new Error(error); };

function httpsOrigin(origin) {
  if (typeof origin !== 'string' || origin.length > 255) return false;
  try {
    const url = new URL(origin);
    return url.protocol === 'https:' && url.origin === origin && !url.port;
  } catch { return false; }
}

export function bindProviderObservations(approval, before, after) {
  require(identifier(approval?.projectId) && httpsOrigin(approval.origin) &&
    oid(approval.candidate) && version(approval.candidateVersion) &&
    oid(approval.targetOldSha) && approval.targetOldSha !== approval.candidate &&
    identifier(approval.served?.id) && oid(approval.served.sha) && version(approval.served.version) &&
    (approval.cutover === undefined || oid(approval.cutover)) &&
    positiveId(approval.ci?.runId) && positiveId(approval.ci.attempt) && positiveId(approval.ci.jobId),
  'Incomplete release approval receipt');
  require(approval.served.sha === approval.targetOldSha,
    'Served baseline and release ref diverged; manual recovery required');

  for (const observation of [before, after]) {
    const { project, served, publicBuild, target, ci } = observation ?? {};
    require(project?.provider === 'cloudflare-pages' && project.id === approval.projectId &&
      project.origin === approval.origin &&
      project.repositoryId === expectedRepo && project.productionBranch === productionBranch &&
      project.productionBuildsEnabled === true && project.forkMainProductionBuildsDisabled === true,
    'Production project, origin or routing is unverified');
    require(served?.environment === 'production' && served.status === 'success' &&
      served.projectId === approval.projectId && served.id === approval.served.id &&
      served.sha === approval.served.sha, 'Current served deployment disagrees with approved baseline');
    require(publicBuild?.origin === approval.origin && publicBuild.sha === served.sha &&
      publicBuild.version === approval.served.version, 'Public full build SHA/version disagrees with baseline');
    require(target?.repositoryId === expectedRepo && target.ref === productionRef &&
      target.sha === approval.targetOldSha,
      'Release ref disagrees with approved old SHA');
    // Reader-normalized provenance, not a field required in raw GitHub branch REST JSON.
    require(ci?.branch?.repositoryId === expectedRepo, 'Fork-main observation has no matching repository provenance');
    const result = verifyCiReceipt(approval.candidate, ci);
    require(result.runId === approval.ci.runId && result.attempt === approval.ci.attempt &&
      result.jobId === approval.ci.jobId, 'CI identity changed at approval boundary');
  }
  return {
    result: 'bound-read-only-snapshots',
    projectId: approval.projectId, origin: approval.origin,
    baseline: { id: approval.served.id, sha: approval.served.sha, version: approval.served.version },
    target: { repositoryId: expectedRepo, ref: productionRef, expectedOldSha: approval.targetOldSha },
    candidate: { sha: approval.candidate, version: approval.candidateVersion },
    ci: { runId: approval.ci.runId, attempt: approval.ci.attempt, jobId: approval.ci.jobId },
  };
}

export function verifyProviderBoundRelease(root, approval, before, after) {
  const receipt = bindProviderObservations(approval, before, after);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^git_/iu.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull,
    GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
  const options = { cwd: root, env, encoding: 'utf8', timeout: 20_000,
    maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] };
  const git = (...args) => execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], options);
  require(!git('status', '--porcelain=v1', '--untracked-files=all'), 'Expected a clean verification checkout');
  // Match the historical source independently of the public/provider metadata.
  const oldVersion = /^export const APP_VERSION = "([^"]+)";\r?\n?$/u.exec(
    git('show', `${receipt.baseline.sha}:src/version.js`))?.[1];
  require(oldVersion === receipt.baseline.version, 'Served version disagrees with historical source');
  const planner = fileURLToPath(new URL('./prepare-release.mjs', import.meta.url));
  const plan = JSON.parse(execFileSync(process.execPath, [
    planner, receipt.baseline.sha, receipt.candidate.sha, '--verify',
    ...(approval.cutover === undefined ? [] : ['--cutover', approval.cutover]),
  ], options));
  require(plan.candidate === receipt.candidate.sha && plan.released === receipt.baseline.sha &&
    plan.next === receipt.candidate.version, 'Version-only candidate disagrees with approval');
  return { ...receipt, result: 'verified-provider-release-snapshot-only' };
}
