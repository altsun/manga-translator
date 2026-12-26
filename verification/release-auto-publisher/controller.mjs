// Offline release orchestration contract. No provider client, credential,
// workflow activation, production mode or arbitrary endpoints are supported.
import { createHash } from 'node:crypto';
import { qualifyCandidate } from '../release-attestation-workflow/candidate-qualification.mjs';
import { recheckSignerCi } from '../release-attestation-workflow/signer-ci-binding.mjs';
import { observeBuildArtifact } from '../release-attestation-workflow/live-artifact-binding.mjs';
import { fingerprintStaticArtifact } from '../../scripts/release-artifact-receipt.mjs';

const repoId = 1469579118;
const repo = '/repos/altsun/manga-translator';
const ref = 'refs/heads/fork-main';
const workflow = '.github/workflows/release-attestation.yml';
const oid = x => typeof x === 'string' && /^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u.test(x);
const digest = x => typeof x === 'string' && /^[a-f0-9]{64}(?![\s\S])/u.test(x);
const id = x => Number.isSafeInteger(x) && x > 0;
const label = x => typeof x === 'string' && /^[A-Za-z0-9-]{1,128}(?![\s\S])/u.test(x);
const version = x => typeof x === 'string' && /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?![\s\S])/u.test(x);
const need = (condition, reason) => { if (!condition) throw Error(reason); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const sameCi = (a, b) => ['runId','attempt','jobId'].every(k => id(a?.[k]) && a[k] === b?.[k]);
const success = row => row?.status === 'completed' && row.conclusion === 'success';
const sameProject = (a, b) => ['accountId','projectId','projectName','origin','productionBranch']
  .every(k => a?.[k] === b?.[k]);
const exactSource = (a, b) => a?.sha === b?.sha && a?.tree === b?.tree && a?.version === b?.version;
const exactDeployment = (a, b) => label(a?.id) && a.id === b?.id && exactSource(a, b);
function canonicalOrigin(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && u.origin === value && !u.port; }
  catch { return false; }
}
function candidateVersion(subject) {
  const result = /^chore\(release\): bump version to ((?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))(?![\s\S])/u.exec(subject ?? '');
  need(result, 'Not an exact version-only release subject');
  return result[1];
}

// The build can propose the exact served stamp from a fixed public origin
// without a Pages token. It is NOT provider authority. The existing planner
// checks the version-only commit and complete bounded allocation history;
// publication later independently verifies the proposed baseline.
export async function qualifyAutomaticBuild({root, source, publicBaseline, origin}, get,
  qualify = qualifyCandidate) {
  const expectedVersion = candidateVersion(source?.subject);
  need(canonicalOrigin(origin) && publicBaseline?.origin === origin &&
    oid(publicBaseline.sha) && version(publicBaseline.version) && publicBaseline.sha !== source.sha,
  'Missing exact proposed served baseline');
  const result = await qualify({root, source, baseline:{sha:publicBaseline.sha,
    version:publicBaseline.version}, expectedVersion}, get);
  need(result?.result === 'qualified-version-and-ci-observation-only' &&
    result.sourceSha === source.sha && result.sourceTree === source.tree &&
    result.version === expectedVersion && result.baselineSha === publicBaseline.sha &&
    result.signingApproved === false && result.publicationApproved === false,
  'Unexpected existing qualification receipt');
  return {...result, baselineVersion:publicBaseline.version};
}

// Reuse the exact existing same-run artifact and dual push-CI read gates.
// The added consumer requires an independent complete three-job census with
// successful signer and an active publisher; only then project the already
// validated build+attest pair to the unchanged two-job verifier.
export async function observePublisherRun(expected, get) {
  const {source, qualification, runId, workflowId, publishJobId, artifactId, transportSha} = expected;
  need(id(runId) && id(workflowId) && id(publishJobId) && id(artifactId) && digest(transportSha),
    'Invalid automatic publisher identity');
  const envelopePath = repo + '/actions/runs?head_sha=' + source.sha + '&event=push&per_page=100';
  const jobsPath = repo + '/actions/runs/' + runId + '/attempts/1/jobs?per_page=100';
  async function uniqueRun() {
    const list = await get(envelopePath);
    need(Array.isArray(list?.workflow_runs) && list.total_count === list.workflow_runs.length &&
      list.total_count <= 100, 'Incomplete original run census');
    const rows = list.workflow_runs.filter(r => r.workflow_id === workflowId || r.path === workflow);
    need(rows.length === 1 && rows[0].id === runId && rows[0].workflow_id === workflowId &&
      rows[0].path === workflow && rows[0].run_attempt === 1 && rows[0].event === 'push' &&
      rows[0].head_sha === source.sha && rows[0].head_branch === 'fork-main' &&
      rows[0].repository?.id === repoId && rows[0].head_repository?.id === repoId &&
      rows[0].status === 'in_progress', 'Duplicate, stale or non-original release run');
  }
  const ci = {sourceSha:source.sha,sourceTree:source.tree,subject:source.subject,
    ubuntu:qualification.ubuntu,windows:qualification.windows};
  let publish;
  const projectedGet = async path => {
    const response = await get(path);
    if (path === repo + '/actions/workflows/release-attestation.yml')
      need(response?.id === workflowId, 'Unexpected reviewed workflow ID');
    if (path !== jobsPath) return response;
    const rows = response?.jobs;
    need(Array.isArray(rows) && rows.length === 3 && response.total_count === 3 &&
      new Set(rows.map(r => r.id)).size === 3 &&
      rows.every(r => id(r.id) && r.run_id === runId && r.run_attempt === 1 && r.head_sha === source.sha),
    'Wrong automatic release job census');
    const build = rows.find(r => r.name === 'build'), attest = rows.find(r => r.name === 'attest');
    publish = rows.find(r => r.name === 'publish');
    need(success(build) && success(attest) && publish?.id === publishJobId &&
      publish.status === 'in_progress' && publish.conclusion === null, 'Build/signer/publisher state mismatch');
    return {total_count:2,jobs:[build,attest]};
  };
  await uniqueRun();
  await recheckSignerCi(ci,get);
  const original = await observeBuildArtifact({sourceSha:source.sha,sourceTree:source.tree,
    runId,artifactId,transportSha},projectedGet);
  await recheckSignerCi(ci,get);
  await uniqueRun();
  return {...original, workflowId,publishJobId:publish.id, result:'publisher-observation-only'};
}

// _headers contributes to the attested full payload, but Pages treats it as
// configuration. Observe its semantics separately rather than pretending its
// raw bytes are a public HTTP asset.
export function servedDigest(entries) {
  const h = createHash('sha256').update('manga-public-served-v1\n');
  for (const entry of entries.filter(e => e.path !== '_headers').toSorted((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    h.update(`${entry.path.length}:${entry.path}:${entry.bytes.length}:`, 'ascii').update(entry.bytes);
  return h.digest('hex');
}

function verifiedBaseline(observation, config, baseline) {
  return sameProject(observation?.project,config.project) && observation.project.gitAutoDeployOff === true &&
    exactDeployment(observation.canonical, baseline) && observation.canonical.status === 'success' &&
    observation.canonical.environment === 'production' &&
    observation.public?.origin === config.project.origin && exactSource(observation.public,baseline) &&
    observation.public.servedDigest === baseline.servedDigest && observation.public.headersVerified === true;
}
function availableRollback(observation, baseline) {
  return exactDeployment(observation?.rollback,baseline) && observation.rollback.status === 'success' &&
    observation.rollback.environment === 'production' &&
    observation.rollback.servedDigest === baseline.servedDigest && observation.rollback.headersVerified === true &&
    observation.rollback.immutableBytesVerified === true;
}

function checkConfig(config) {
  // Explicitly fixture-only. One-time authority is a distinct prerequisite;
  // a release commit is routine intent, not a way to create credentials.
  need(config?.mode === 'offline-automatic-release-fixture' && config.enabled === true &&
    config.credentialAvailable === true && config.exclusiveWriter === true &&
    config.environmentRef === ref && config.automaticRoutineReleases === true,
  'Automatic publication authority is absent');
  need(/^[a-f0-9]{32}(?![\s\S])/u.test(config.project?.accountId) && label(config.project?.projectId) &&
    label(config.project?.projectName) && canonicalOrigin(config.project?.origin) &&
    config.project.productionBranch === 'fork-main', 'Wrong configured Pages target');
}
function fresh(state,now) {
  return id(state?.observedAt) && id(now) && state.observedAt <= now && now-state.observedAt <= 120000;
}
function admit(input, before, after, now) {
  const {config,source,qualification,artifact,baseline,attestation,observation} = input;
  need(fresh(before,now) && fresh(after,now) && before.observedAt <= after.observedAt, 'Stale or reordered provider observations');
  need(source?.repositoryId === repoId && source.ref === ref && source.event === 'push' &&
    source.protected === true && source.attempt === 1 && oid(source.sha) && oid(source.tree) &&
    source.workflow === workflow && source.workflowSha === source.sha &&
    source.version === candidateVersion(source.subject), 'Wrong exact release source');
  need(qualification?.result === 'qualified-version-and-ci-observation-only' &&
    qualification.signingApproved === false && qualification.publicationApproved === false &&
    qualification.sourceSha === source.sha && qualification.sourceTree === source.tree &&
    qualification.version === source.version && qualification.baselineSha === baseline?.sha &&
    qualification.baselineVersion === baseline.version && oid(baseline.sha) && oid(baseline.tree) &&
    baseline.sha !== source.sha && version(baseline.version) && label(baseline.id) &&
    digest(baseline.servedDigest) && baseline.knownVerified === true &&
    baseline.baselineEvidence === 'offline-known-good-deployment-fixture',
  'Version ledger and verified served baseline disagree');
  need(sameCi(qualification.ubuntu,source.ci?.ubuntu) && sameCi(qualification.windows,source.ci?.windows) &&
    qualification.ubuntu.runId !== qualification.windows.runId && qualification.ubuntu.jobId !== qualification.windows.jobId,
  'Dual exact main CI identity mismatch');
  need(observation?.result === 'publisher-observation-only' && observation.publicationApproved === false &&
    observation.sourceSha === source.sha && observation.sourceTree === source.tree &&
    observation.runId === source.runId && observation.attempt === 1 &&
    observation.workflowId === source.workflowId && observation.publishJobId === source.publishJobId &&
    observation.artifactId === artifact?.id && observation.transportSha === artifact.transportSha &&
    id(source.runId) && id(source.workflowId) && id(artifact.id) &&
    [observation.buildJobId,observation.signerJobId,observation.publishJobId].every(id) &&
    new Set([observation.buildJobId,observation.signerJobId,observation.publishJobId]).size === 3,
  'Wrong same-run artifact observation');
  need(digest(artifact.transportSha) && artifact.transportSha === artifact.measuredTransportSha &&
    Buffer.isBuffer(artifact.subjectBytes) && !(artifact.subjectBytes.buffer instanceof SharedArrayBuffer) && artifact.subjectBytes.length > 0 &&
    artifact.subjectBytes.length <= 34 * 1024 * 1024 && digest(artifact.subjectSha) &&
    sha(artifact.subjectBytes) === artifact.subjectSha,'Transport or attested subject digest mismatch');
  fingerprintStaticArtifact(artifact.entries, artifact.expectedPaths);
  const entries = artifact.entries.map(e => ({path:e.path,kind:e.kind,bytes:Buffer.from(e.bytes)}));
  const measured = fingerprintStaticArtifact(entries, artifact.expectedPaths);
  need(artifact.inspection?.kind === 'offline-reviewed-archive-inspection-fixture' &&
    artifact.inspection.sourceSha === source.sha && artifact.inspection.sourceTree === source.tree &&
    artifact.inspection.subjectSha === artifact.subjectSha && artifact.inspection.transportSha === artifact.transportSha &&
    artifact.inspection.digest === measured.digest && artifact.inspection.manifestDigest === measured.manifestDigest,
  'Reviewed archive inspection or exact payload identity mismatch');
  need(attestation?.kind === 'offline-cryptographic-verifier-fixture' && attestation.verified === true &&
    attestation.repositoryId === repoId && attestation.sourceRef === ref &&
    attestation.sourceSha === source.sha && attestation.signerWorkflow === workflow &&
    attestation.signerDigest === source.sha && attestation.subjectSha === artifact.subjectSha &&
    attestation.runId === source.runId && attestation.attempt === 1 &&
    attestation.signerJobId === observation.signerJobId && attestation.githubHosted === true &&
    attestation.issuer === "https://token.actions.githubusercontent.com" &&
    attestation.predicateType === "https://slsa.dev/provenance/v1",
  'Exact attestation identity mismatch');
  for (const state of [before,after]) {
    need(state?.release?.sourceSha === source.sha && state.release.sourceTree === source.tree &&
      state.release.uniqueOriginalRun === true && state.release.attempt === 1 &&
      state.release.runId === source.runId && state.release.uncertainPredecessor === false &&
      state.release.priorCandidateDeployment === false &&
      sameCi(state.release.ubuntu,qualification.ubuntu) &&
      sameCi(state.release.windows,qualification.windows),
    'Stale, duplicate or unreconciled release state');
    need(verifiedBaseline(state,config,baseline) && availableRollback(state,baseline),
      'Changed or unverified canonical/rollback baseline');
  }
  return {payload:measured,served:servedDigest(entries),entries};
}

const attemptedAdapters = new WeakSet();

// Single automatic release attempt in a synthetic adapter. No manual retry,
// unknown-outcome rollback or generic production API exists here. A future
// reviewed adapter must establish the normalized evidence independently.
export async function runFixtureRelease(input, adapter) {
  need(adapter?.kind === 'offline-synthetic-release-adapter', 'No live publication adapter');
  checkConfig(input.config);
  need(!attemptedAdapters.has(adapter), 'Release attempt already consumed');
  const before = structuredClone(await adapter.observe('before')), after = structuredClone(await adapter.observe('after'));
  const measured = admit(input,before,after,adapter.now());
  const {config,source,artifact,baseline} = input;
  const target = {project:config.project, source, subjectSha:artifact.subjectSha,
    digest:measured.payload.digest, manifestDigest:measured.payload.manifestDigest, servedDigest:measured.served};
  need(!attemptedAdapters.has(adapter), 'Release attempt already consumed');
  attemptedAdapters.add(adapter);
  let upload;
  try { upload = await adapter.upload(target,measured.entries); }
  catch { return {result:'upload-unconfirmed-hold',attempts:1,rollbackAttempts:0}; }
  if (upload?.outcome !== 'confirmed' || !label(upload.deploymentId) ||
      upload.deploymentId === baseline.id || !sameProject(upload.project,config.project) ||
      !exactSource(upload,source))
    return {result:'upload-unconfirmed-hold',attempts:1,rollbackAttempts:0};
  const candidate = {...source,id:upload.deploymentId};
  let post;
  try { post = await adapter.observe('post-upload'); }
  catch { return {result:'postdeploy-identity-unknown-hold',attempts:1,rollbackAttempts:0}; }
  const currentCandidate = state => fresh(state,adapter.now()) && sameProject(state?.project,config.project) &&
    state.project.gitAutoDeployOff === true && exactDeployment(state.canonical,candidate) &&
    state.canonical.environment === 'production' && state.canonical.status === 'success';
  const publicCandidate = state => state.public?.origin === config.project.origin && exactSource(state.public,source) &&
    state.public.servedDigest === measured.served && state.public.headersVerified === true &&
    state.public.immutableDeploymentBytesVerified === true;
  if (currentCandidate(post) && publicCandidate(post))
    return {result:'published-verified-fixture',attempts:1,rollbackAttempts:0,deploymentId:candidate.id};
  const knownMismatch = state => state.public?.outcome === 'observed-mismatch' &&
    state.public.origin === config.project.origin && oid(state.public.sha) && oid(state.public.tree) &&
    version(state.public.version) && digest(state.public.servedDigest) &&
    typeof state.public.headersVerified === 'boolean' && typeof state.public.immutableDeploymentBytesVerified === 'boolean';
  if (!currentCandidate(post) || !knownMismatch(post))
    return {result:'postdeploy-identity-unknown-hold',attempts:1,rollbackAttempts:0};
  // A confirmed content mismatch may roll back only while the exact new
  // deployment is still current and the previous verified ID/bytes remain.
  let preRollback;
  try { preRollback = await adapter.observe('before-rollback'); }
  catch { return {result:'rollback-identity-unknown-hold',attempts:1,rollbackAttempts:0}; }
  if (!currentCandidate(preRollback) || !availableRollback(preRollback,baseline))
    return {result:'rollback-identity-unknown-hold',attempts:1,rollbackAttempts:0};
  let rolled;
  try { rolled = await adapter.rollback({project:config.project,currentId:candidate.id,baselineId:baseline.id}); }
  catch { return {result:'rollback-unconfirmed-hold',attempts:1,rollbackAttempts:1}; }
  if (rolled?.outcome !== 'confirmed' || rolled.deploymentId !== baseline.id ||
      !sameProject(rolled.project,config.project))
    return {result:'rollback-unconfirmed-hold',attempts:1,rollbackAttempts:1};
  let restored;
  try { restored = await adapter.observe('after-rollback'); }
  catch { return {result:'rollback-unconfirmed-hold',attempts:1,rollbackAttempts:1}; }
  return {result:fresh(restored,adapter.now()) && verifiedBaseline(restored,config,baseline) ? 'rollback-verified-fixture' : 'rollback-unconfirmed-hold',
    attempts:1,rollbackAttempts:1};
}
