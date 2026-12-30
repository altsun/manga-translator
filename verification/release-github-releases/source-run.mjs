// Reuse the existing exact artifact binding against the completed original
// release workflow run. This module cannot rebuild, sign or publish anything.
import { observeBuildArtifact } from '../release-attestation-workflow/live-artifact-binding.mjs';
import {
  REPOSITORY_ID,
  RELEASE_WORKFLOW,
  SOURCE_ARTIFACT_NAME,
  MAX_ARTIFACT_BYTES,
  PolicyError,
} from './policy.mjs';

const REPO_PATH = '/repos/altsun/manga-translator';
const SHA1 = /^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u;
const SHA256 = /^[a-f0-9]{64}(?![\s\S])/u;
const POSITIVE_ID = x => Number.isSafeInteger(x) && x > 0;
const successor = row => row?.status === 'completed' && row.conclusion === 'success';
const need = (condition, code, message) => {
  if (!condition) throw new PolicyError(code, message);
};

function validateRun(run, expected) {
  need(run?.id === expected.runId && run.run_attempt === 1 &&
    POSITIVE_ID(run.workflow_id) && run.path === RELEASE_WORKFLOW &&
    run.repository?.id === REPOSITORY_ID &&
    run.head_repository?.id === REPOSITORY_ID &&
    run.head_branch === 'fork-main' && run.head_sha === expected.sourceSha &&
    run.event === 'push' && run.status === 'completed' && run.conclusion === 'success',
  'ORIGINAL_RUN_IDENTITY', 'Original protected release run is not exact and successful');
}

function validateJobsEnvelope(envelope, expected) {
  const rows = envelope?.jobs;
  need(Array.isArray(rows) && rows.length === 3 && envelope.total_count === 3,
    'ORIGINAL_RUN_JOBS', 'Expected exact three-job original release run');
  const ids = new Set();
  for (const row of rows) {
    need(POSITIVE_ID(row?.id) && row.run_id === expected.runId &&
      row.run_attempt === 1 && row.head_sha === expected.sourceSha &&
      !ids.has(row.id),
    'ORIGINAL_RUN_JOBS', 'Malformed or duplicate original release job identity');
    ids.add(row.id);
  }
  const build = rows.find(row => row.name === 'build');
  const attest = rows.find(row => row.name === 'attest');
  const publish = rows.find(row => row.name === 'publish');
  need(build && attest && publish &&
    new Set([build.id, attest.id, publish.id]).size === 3 &&
    successor(build) && successor(attest) && successor(publish),
  'ORIGINAL_RUN_JOBS', 'Missing successful producer or unexpected original job state');
  return { build, attest, publish };
}

function validateArtifactRecord(artifact, expected) {
  const digest = /^sha256:([a-f0-9]{64})$/u.exec(artifact?.digest ?? '');
  const run = artifact?.workflow_run;
  need(artifact?.id === expected.artifactId &&
    artifact.name === SOURCE_ARTIFACT_NAME && artifact.expired === false &&
    Number.isSafeInteger(artifact.size_in_bytes) &&
    artifact.size_in_bytes > 0 && artifact.size_in_bytes <= MAX_ARTIFACT_BYTES &&
    digest !== null && digest[1] === expected.transportSha &&
    run?.id === expected.runId &&
    run.repository_id === REPOSITORY_ID &&
    run.head_repository_id === REPOSITORY_ID &&
    run.head_branch === 'fork-main' && run.head_sha === expected.sourceSha,
  'ORIGINAL_RUN_ARTIFACT', 'Original attested artifact record is not exact');
  return artifact.size_in_bytes;
}

export async function observeOriginalReleaseRun({
  sourceSha, sourceTree, runId, ubuntu, windows,
  artifactId: expectedArtifactId, transportSha: expectedTransportSha,
} = {}, get) {
  need(typeof get === 'function' && SHA1.test(sourceSha) && SHA1.test(sourceTree) &&
    POSITIVE_ID(runId),
  'ORIGINAL_RUN_INPUT', 'Invalid original release run input');
  for (const receipt of [ubuntu, windows]) {
    need(receipt && POSITIVE_ID(receipt.runId) && receipt.attempt === 1 &&
      POSITIVE_ID(receipt.jobId) && receipt.runId !== runId,
    'ORIGINAL_RUN_INPUT', 'Invalid CI receipt for original run observation');
  }
  need(ubuntu.runId !== windows.runId && ubuntu.jobId !== windows.jobId,
    'ORIGINAL_RUN_INPUT', 'Colliding CI receipts');

  const runPath = `${REPO_PATH}/actions/runs/${runId}`;
  const jobsPath = `${runPath}/attempts/1/jobs?per_page=100`;
  const workflow = await get(`${REPO_PATH}/actions/workflows/release-attestation.yml`);
  need(POSITIVE_ID(workflow?.id) &&
    workflow.path === RELEASE_WORKFLOW && workflow.state === 'active',
  'ORIGINAL_RUN_WORKFLOW', 'Wrong reviewed release workflow');
  const initialRun = await get(runPath);
  validateRun(initialRun, { runId, sourceSha });
  need(initialRun.workflow_id === workflow.id,
    'ORIGINAL_RUN_WORKFLOW', 'Run belongs to another workflow');

  const listed = await get(`${runPath}/artifacts?per_page=100`);
  need(Array.isArray(listed?.artifacts) && listed.artifacts.length === 1 &&
    listed.total_count === 1,
  'ORIGINAL_RUN_ARTIFACT', 'Expected exactly one original retained artifact');
  const listedArtifact = listed.artifacts[0];
  const listedDigest = /^sha256:([a-f0-9]{64})$/u.exec(listedArtifact?.digest ?? '');
  need(listedDigest !== null, 'ORIGINAL_RUN_ARTIFACT', 'Missing exact artifact digest');
  const artifactId = expectedArtifactId ?? listedArtifact.id;
  const transportSha = expectedTransportSha ?? listedDigest[1];
  need(POSITIVE_ID(artifactId) && SHA256.test(transportSha) &&
    listedArtifact.id === artifactId && listedDigest[1] === transportSha,
  'ORIGINAL_RUN_ARTIFACT', 'Handoff artifact identity differs from original run');

  const expected = {
    sourceSha, sourceTree, runId, artifactId, transportSha,
  };
  validateArtifactRecord(listedArtifact, expected);
  const artifactSize = listedArtifact.size_in_bytes;

  let jobs;
  const projectedGet = async path => {
    const response = await get(path);
    if (path === jobsPath) {
      const validated = validateJobsEnvelope(response, expected);
      jobs = validated;
      return { total_count: 2, jobs: [validated.build, validated.attest] };
    }
    return response;
  };

  const observed = await observeBuildArtifact(expected, projectedGet);
  need(jobs && observed.buildJobId === jobs.build.id &&
    observed.signerJobId === jobs.attest.id &&
    observed.artifactId === artifactId && observed.transportSha === transportSha &&
    observed.sourceSha === sourceSha && observed.sourceTree === sourceTree &&
    observed.runId === runId && observed.attempt === 1 &&
    observed.signingApproved === false && observed.publicationApproved === false,
  'ORIGINAL_RUN_OBSERVATION', 'Existing artifact observation did not match exact run');
  validateArtifactRecord(await get(`${REPO_PATH}/actions/artifacts/${artifactId}`), expected);

  return Object.freeze({
    result: 'original-release-run-observation-only',
    sourceSha,
    sourceTree,
    runId,
    attempt: 1,
    workflowId: workflow.id,
    workflowPath: RELEASE_WORKFLOW,
    buildJobId: jobs.build.id,
    signerJobId: jobs.attest.id,
    publishJobId: jobs.publish.id,
    artifactId,
    artifactName: SOURCE_ARTIFACT_NAME,
    transportSha,
    artifactSize,
    signingApproved: false,
    publicationApproved: false,
  });
}
