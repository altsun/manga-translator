// Offline staged workflow policy, prepare/publish handoff and original-run
// observation controls. Synthetic API data only; no hosted execution, tag,
// release, credential, Cloudflare or production access.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateWorkflow } from './generate-workflow.mjs';
import {
  PAGES_ORIGIN,
  WORKFLOW_REF,
  prepareObservation,
  handoffOutputs,
  verifyHandoff,
  HANDOFF_ENV_KEYS,
} from './hosted-lib.mjs';
import { observeOriginalReleaseRun } from './source-run.mjs';
import { buildReleaseInput } from './publish-github-release.mjs';
import { validateReleaseInput } from './policy.mjs';

const CHECKOUT = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
const SETUP_NODE = 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38';
const DOWNLOAD_ARTIFACT = 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333';
const staged = readFileSync(new URL('./release-github-release.yml', import.meta.url), 'utf8')
  .replaceAll('\r\n', '\n');

function checkWorkflow(yaml) {
  assert.equal(yaml, generateWorkflow().replaceAll('\r\n', '\n'));
  assert.match(yaml, /^name: GitHub Release \(staged candidate\)$/mu);
  assert.match(yaml, /'on':\n  workflow_run:\n    workflows: \["Release artifact provenance \(automatic candidate\)"\]\n    types: \[completed\]\n    branches: \[fork-main\]\n/u);
  assert.ok(!/^  (?:push|pull_request|workflow_dispatch|schedule):/mu.test(yaml));
  assert.ok(!/workflow_dispatch:|pull_request:/u.test(yaml));
  assert.match(yaml, /^permissions:\n  contents: read\nconcurrency:\n  group: manga-github-release\n  cancel-in-progress: false\njobs:\n/mu);
  assert.equal((yaml.match(/vars\.MANGA_RELEASE_GITHUB_RELEASE_ENABLED == 'true'/gu) ?? []).length, 2);
  assert.equal((yaml.match(/vars\.MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED/gu) ?? []).length, 1);
  assert.equal((yaml.match(/environment: manga-release-github-releases/gu) ?? []).length, 1);
  assert.equal((yaml.match(/contents: write/gu) ?? []).length, 1);
  assert.ok(!/id-token:/u.test(yaml));
  assert.ok(!/secrets\./u.test(yaml));
  assert.ok(!/CLOUDFLARE/iu.test(yaml));
  assert.ok(!/GH_TOKEN/u.test(yaml));
  assert.ok(!/\b0\.14\.[0-9]+\b/u.test(yaml));
  assert.equal((yaml.match(/github\.token/gu) ?? []).length, 3);
  assert.ok(yaml.includes('          run-id: ${{ github.event.workflow_run.id }}\n' +
    '          github-token: ${{ github.token }}\n'));
  assert.equal((yaml.match(/skip-decompress: true/gu) ?? []).length, 1);
  assert.equal((yaml.match(/digest-mismatch: error/gu) ?? []).length, 1);
  assert.equal((yaml.match(/persist-credentials: false/gu) ?? []).length, 2);
  assert.equal((yaml.match(/fetch-depth: 0/gu) ?? []).length, 2);
  assert.equal((yaml.match(/github\.event\.workflow_run\.conclusion == 'success'/gu) ?? []).length, 2);
  assert.equal((yaml.match(/github\.event\.workflow_run\.run_attempt == 1/gu) ?? []).length, 2);
  assert.ok(yaml.includes("github.event.workflow_run.path == '.github/workflows/release-attestation.yml'"));
  assert.ok(yaml.includes('run: node verification/release-github-releases/prepare-github-release.mjs'));
  assert.ok(yaml.includes('run: node verification/release-github-releases/publish-github-release.mjs'));
  assert.ok(yaml.includes('python3 -B verification/release-auto-publisher/install-gh.py --target "$RUNNER_TEMP/manga-release-toolchain"'));
  assert.ok(yaml.includes('"$RUNNER_TEMP/manga-release-toolchain/gh_2.108.0_linux_amd64/bin/gh" --version'));
  const [header, jobs] = yaml.split('\njobs:\n');
  assert.ok(header && jobs);
  const [prepare, publish, ...extra] = jobs.split('\n  publish:\n');
  assert.equal(extra.length, 0);
  assert.ok(prepare && publish);
  assert.ok(prepare.includes('permissions:\n      contents: read\n      actions: read\n'));
  assert.ok(!prepare.includes('attestations:'));
  assert.ok(!prepare.includes('contents: write'));
  assert.ok(publish.includes('permissions:\n      contents: write\n      actions: read\n      attestations: read\n'));
  assert.ok(publish.indexOf('environment: manga-release-github-releases') <
    publish.indexOf('runs-on: ubuntu-24.04'));
  assert.ok(publish.indexOf('MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED:') >
    publish.indexOf('Download exact original artifact without extraction'));
  assert.ok(publish.indexOf('GITHUB_TOKEN:') >
    publish.indexOf('Download exact original artifact without extraction'));
  const beforeFinal = publish.slice(0, publish.indexOf('Verify exact source, CI, artifact and attestation'));
  assert.equal((beforeFinal.match(/github\.token/gu) ?? []).length, 1);
  assert.ok(beforeFinal.includes('          github-token: ${{ github.token }}\n'));
  const pins = [...yaml.matchAll(/^\s+(?:- )?uses: (.+)$/gmu)].map(match => match[1]);
  assert.deepEqual(pins, [CHECKOUT, SETUP_NODE, CHECKOUT, SETUP_NODE, DOWNLOAD_ARTIFACT]);
  for (const key of HANDOFF_ENV_KEYS) {
    const envKey = 'HANDOFF_' + key.toUpperCase().replaceAll('-', '_');
    assert.ok(yaml.includes('          ' + envKey + ': ${{ needs.prepare.outputs.' +
      key.replaceAll('-', '_') + ' }}'), 'missing handoff ' + envKey);
  }
}

checkWorkflow(staged);
const workflowMutations = [
  ["branches: [fork-main]", "branches: [main]"],
  ["types: [completed]", "types: [requested]"],
  ["permissions:\n  contents: read\nconcurrency:", "permissions:\n  contents: write\nconcurrency:"],
  ["cancel-in-progress: false", "cancel-in-progress: true"],
  ["environment: manga-release-github-releases", "environment: other"],
  ["contents: write", "contents: read"],
  ["skip-decompress: true", "skip-decompress: false"],
  ["          run-id: ${{ github.event.workflow_run.id }}\n          github-token: ${{ github.token }}\n",
    "          run-id: ${{ github.event.workflow_run.id }}\n          github-token: ''\n"],
  ["digest-mismatch: error", "digest-mismatch: warn"],
  ["fetch-depth: 0", "fetch-depth: 1"],
  ["persist-credentials: false", "persist-credentials: true"],
  ["github.event.action == 'completed'", "github.event.action == 'requested'"],
  ["github.event.workflow_run.run_attempt == 1", "github.event.workflow_run.run_attempt >= 1"],
  ["github.event.workflow_run.conclusion == 'success'", "true"],
  ["vars.MANGA_RELEASE_GITHUB_RELEASE_ENABLED == 'true'", "true"],
  ["actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333",
    "actions/download-artifact@main"],
  ["actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
    "actions/checkout@main"],
  ["actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38",
    "actions/setup-node@latest"],
  ["MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED: ${{ vars.MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED }}",
    "MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED: 'true'"],
  ["run: node verification/release-github-releases/publish-github-release.mjs",
    "run: node other.mjs"],
  ["install-gh.py --target", "other-installer.py --target"],
  ["environment: manga-release-github-releases", "environment: production"],
];
for (const [from, to] of workflowMutations) {
  const changed = staged.replace(from, to);
  assert.notEqual(changed, staged, 'workflow mutation did not change source: ' + from);
  assert.throws(() => checkWorkflow(changed), 'workflow mutation accepted: ' + from);
}

// Prepare observation composition with independently supplied synthetic
// qualification/CI/original-run observations.
const SOURCE_SHA = '1'.repeat(40);
const SOURCE_TREE = '2'.repeat(40);
const BASELINE_SHA = '3'.repeat(40);
const VERSION = '1.2.4';
const RUN_ID = 301;
const TRANSPORT_SHA = '4'.repeat(64);
const CI = {
  ubuntu: { runId: 101, attempt: 1, jobId: 201 },
  windows: { runId: 102, attempt: 1, jobId: 202 },
};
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
  SOURCE_SHA,
  ORIGINAL_RUN_ID: String(RUN_ID),
  GITHUB_TOKEN: 'synthetic-read-token-0123456789',
};
const source = {
  sha: SOURCE_SHA, tree: SOURCE_TREE,
  subject: `chore(release): bump version to ${VERSION}`,
  workflowPath: '.github/workflows/release-attestation.yml',
};
const baseline = { origin: PAGES_ORIGIN, sha: BASELINE_SHA, version: '1.2.3' };
const qualification = {
  result: 'qualified-version-and-ci-observation-only',
  sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, version: VERSION,
  baselineSha: BASELINE_SHA, baselineVersion: '1.2.3',
  signingApproved: false, publicationApproved: false,
  ...structuredClone(CI),
};
const observedRun = {
  result: 'original-release-run-observation-only',
  sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, runId: RUN_ID, attempt: 1,
  workflowId: 401, workflowPath: '.github/workflows/release-attestation.yml',
  buildJobId: 501, signerJobId: 502, publishJobId: 503,
  artifactId: 601, artifactName: 'release-attestation-subject',
  transportSha: TRANSPORT_SHA, artifactSize: 120,
  signingApproved: false, publicationApproved: false,
};
let baselineReads = 0, recheckCalls = 0, observeCalls = 0;
const observation = await prepareObservation({
  env: envBase, source, get: async () => ({}), root: '/synthetic-root',
  readBaseline: async request => {
    assert.equal(request.root, '/synthetic-root'); assert.equal(request.sourceSha, SOURCE_SHA); assert.equal(typeof request.get, 'function');
    baselineReads++;
    return baseline;
  },
  qualify: async (args, get) => {
    assert.deepEqual(args.publicBaseline, baseline);
    assert.equal(args.origin, PAGES_ORIGIN);
    assert.equal(args.root, '/synthetic-root');
    assert.equal(args.source.subject, source.subject);
    assert.equal(typeof get, 'function');
    return structuredClone(qualification);
  },
  recheck: async (ci, get) => {
    recheckCalls++;
    assert.equal(ci.sourceSha, SOURCE_SHA);
    assert.equal(ci.sourceTree, SOURCE_TREE);
    assert.equal(ci.subject, source.subject);
    assert.deepEqual(ci.ubuntu, CI.ubuntu);
    assert.deepEqual(ci.windows, CI.windows);
    assert.equal(typeof get, 'function');
    return { result: 'signer-ci-observation-only',
      signingApproved: false, publicationApproved: false };
  },
  observeRun: async (request, get) => {
    observeCalls++;
    assert.equal(request.sourceSha, SOURCE_SHA);
    assert.equal(request.sourceTree, SOURCE_TREE);
    assert.equal(request.runId, RUN_ID);
    assert.deepEqual(request.ubuntu, CI.ubuntu);
    assert.deepEqual(request.windows, CI.windows);
    assert.equal(typeof get, 'function');
    return structuredClone(observedRun);
  },
});
assert.equal(baselineReads, 1);
assert.equal(recheckCalls, 1);
assert.equal(observeCalls, 1);
assert.equal(observation.inputWithoutArtifact.source.version, VERSION);
assert.equal(observation.inputWithoutArtifact.originalRun.artifactId, 601);
assert.equal(observation.inputWithoutArtifact.originalRun.transportSha, TRANSPORT_SHA);
assert.deepEqual(observation.inputWithoutArtifact.qualification.ubuntu, CI.ubuntu);
const handoffText = handoffOutputs(observation);
const expectedKeys = handoffText.trim().split('\n').map(line => line.split('=')[0]);
assert.deepEqual(expectedKeys, HANDOFF_ENV_KEYS);
const handoffEnv = {
  ...envBase,
  ...Object.fromEntries(handoffText.trim().split('\n').map(line => {
    const [key, value] = line.split('=');
    return ['HANDOFF_' + key.toUpperCase().replaceAll('-', '_'), value];
  })),
};
assert.equal(verifyHandoff(handoffEnv, observation), true);
assert.throws(() => verifyHandoff({ ...handoffEnv, HANDOFF_ARTIFACT_ID: '999' }, observation));

// Independent bridge receipt -> complete policy input composition.
const { createHash } = await import('node:crypto');
const subjectBytes = Buffer.from('synthetic verified inner subject');
const subjectSha = createHash('sha256').update(subjectBytes).digest('hex');
const bridgeReceipt = {
  result: 'verified-attested-subject-v2',
  sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, version: VERSION,
  runId: RUN_ID, attempt: 1, repositoryId: 1469579118,
  transportSha: TRANSPORT_SHA, subjectSha,
  subjectSize: subjectBytes.length, memberCount: 5,
  canonicalTarVerified: true, sourceInventoryVerified: true,
  publicationApproved: false,
  observedSignerJobId: 502,
  attestation: {
    verified: true, verifier: 'gh-attestation-verify-v1',
    runId: RUN_ID, attempt: 1, repositoryId: 1469579118,
    sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, subjectSha,
    signerWorkflow: '.github/workflows/release-attestation.yml',
    signerDigest: SOURCE_SHA, sourceRef: 'refs/heads/fork-main',
    githubHosted: true,
    issuer: 'https://token.actions.githubusercontent.com',
    predicateType: 'https://slsa.dev/provenance/v1',
    subjectName: 'manga-static.tar',
  },
};
const composed = buildReleaseInput(observation, bridgeReceipt, subjectBytes);
const composedMetadata = validateReleaseInput(composed);
assert.equal(composedMetadata.sourceSha, SOURCE_SHA);
assert.equal(composedMetadata.subjectSha, subjectSha);
assert.equal(composedMetadata.runId, RUN_ID);
let bridgeNegatives = 0;
for (const [name, mutate, code] of [
  ['wrong source sha', r => { r.sourceSha = '9'.repeat(40); }, 'BRIDGE_RECEIPT_IDENTITY'],
  ['wrong version', r => { r.version = '1.2.5'; }, 'BRIDGE_RECEIPT_IDENTITY'],
  ['wrong transport digest', r => { r.transportSha = '9'.repeat(64); }, 'BRIDGE_RECEIPT_IDENTITY'],
  ['wrong subject digest', r => { r.subjectSha = '9'.repeat(64); }, 'BRIDGE_SUBJECT_DIGEST'],
  ['attestation subject digest wrong', r => { r.attestation.subjectSha = '9'.repeat(64); }, 'BRIDGE_ATTESTATION_IDENTITY'],
  ['unverified canonical tar', r => { r.canonicalTarVerified = false; }, 'BRIDGE_RECEIPT_IDENTITY'],
  ['wrong observed signer job', r => { r.observedSignerJobId = 999; }, 'BRIDGE_OBSERVED_SIGNER_JOB_IDENTITY'],
  ['fabricated signed job', r => { r.attestation.signerJobId = 502; }, 'BRIDGE_ATTESTATION_IDENTITY'],
  ['wrong attestation source', r => { r.attestation.sourceTree = '9'.repeat(40); }, 'BRIDGE_ATTESTATION_IDENTITY'],
  ['wrong verifier', r => { r.attestation.verifier = 'other'; }, 'BRIDGE_ATTESTATION_IDENTITY'],
  ['publication approved claimed', r => { r.publicationApproved = true; }, 'BRIDGE_RECEIPT_IDENTITY'],
]) {
  const receipt = structuredClone(bridgeReceipt);
  mutate(receipt);
  assert.throws(() => buildReleaseInput(observation, receipt, subjectBytes),
    error => error?.code === code, name);
  bridgeNegatives++;
}
const alteredSubject = Buffer.from(subjectBytes);
alteredSubject[0] ^= 1;
assert.throws(() => buildReleaseInput(observation, bridgeReceipt, alteredSubject),
  error => error?.code === 'BRIDGE_SUBJECT_DIGEST');
bridgeNegatives++;
const publishEnv = {
  ...envBase, GITHUB_JOB: 'publish',
  MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED: 'true',
};
let publishBaselineReads = 0;
await prepareObservation({
  env: publishEnv, source, get: async () => ({}), role: 'publish',
  root: '/synthetic-root-publish',
  readBaseline: async request => {
    assert.equal(request.root, '/synthetic-root-publish'); assert.equal(request.sourceSha, SOURCE_SHA); assert.equal(typeof request.get, 'function');
    publishBaselineReads++;
    return baseline;
  },
  qualify: async () => structuredClone(qualification),
  recheck: async () => ({ result: 'signer-ci-observation-only',
    signingApproved: false, publicationApproved: false }),
  observeRun: async () => structuredClone(observedRun),
  expectedArtifactId: 601, expectedTransportSha: TRANSPORT_SHA,
});
assert.equal(publishBaselineReads, 1);
let prepareNegatives = 1; // handoff mutation above
for (const [change, code] of [
  [{ GITHUB_REPOSITORY: 'other/repo' }, 'HOSTED_CONTEXT'],
  [{ GITHUB_EVENT_NAME: 'push' }, 'HOSTED_CONTEXT'],
  [{ GITHUB_RUN_ATTEMPT: '2' }, 'HOSTED_CONTEXT'],
  [{ GITHUB_WORKFLOW_REF: WORKFLOW_REF.replace('release-github-release.yml', 'other.yml') }, 'HOSTED_CONTEXT'],
  [{ GITHUB_JOB: 'publish' }, 'HOSTED_CONTEXT'],
  [{ MANGA_RELEASE_GITHUB_RELEASE_ENABLED: 'false' }, 'HOSTED_CONTEXT'],
  [{ GITHUB_TOKEN: 'short' }, 'HOSTED_CONTEXT'],
  [{ ORIGINAL_RUN_ID: '0' }, 'HOSTED_CONTEXT'],
]) {
  await assert.rejects(prepareObservation({
    env: { ...envBase, ...change }, source, get: async () => ({}),
    readBaseline: async () => baseline,
    qualify: async () => structuredClone(qualification),
    recheck: async () => ({ result: 'signer-ci-observation-only',
      signingApproved: false, publicationApproved: false }),
    observeRun: async () => structuredClone(observedRun),
  }), error => error?.code === code);
  prepareNegatives++;
}
await assert.rejects(prepareObservation({
  env: { ...publishEnv, MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED: 'false' },
  source, get: async () => ({}), role: 'publish',
  readBaseline: async () => baseline,
  qualify: async () => structuredClone(qualification),
  recheck: async () => ({ result: 'signer-ci-observation-only',
    signingApproved: false, publicationApproved: false }),
  observeRun: async () => structuredClone(observedRun),
}), error => error?.code === 'HOSTED_CONTEXT');
prepareNegatives++;
await assert.rejects(prepareObservation({
  env: envBase, source, get: async () => ({}),
  readBaseline: async () => ({ ...baseline, sha: SOURCE_SHA }),
  qualify: async () => structuredClone(qualification),
  recheck: async () => ({ result: 'signer-ci-observation-only',
    signingApproved: false, publicationApproved: false }),
  observeRun: async () => structuredClone(observedRun),
}), error => error?.code === 'BASELINE_IDENTITY');
prepareNegatives++;

// Original run observation composes the unchanged exact artifact binding.
const repoPath = '/repos/altsun/manga-translator';
const runPath = `${repoPath}/actions/runs/${RUN_ID}`;
function runFixture(overrides = () => {}) {
  const workflow = { id: 401, path: '.github/workflows/release-attestation.yml', state: 'active' };
  const branch = { name: 'fork-main', protected: true,
    commit: { sha: SOURCE_SHA, commit: { tree: { sha: SOURCE_TREE } } } };
  const run = {
    id: RUN_ID, run_attempt: 1, workflow_id: 401,
    path: '.github/workflows/release-attestation.yml',
    repository: { id: 1469579118 }, head_repository: { id: 1469579118 },
    head_branch: 'fork-main', head_sha: SOURCE_SHA, event: 'push',
    status: 'completed', conclusion: 'success',
  };
  const jobs = [
    { id: 501, name: 'build', run_id: RUN_ID, run_attempt: 1, head_sha: SOURCE_SHA,
      status: 'completed', conclusion: 'success' },
    { id: 502, name: 'attest', run_id: RUN_ID, run_attempt: 1, head_sha: SOURCE_SHA,
      status: 'completed', conclusion: 'success' },
    { id: 503, name: 'publish', run_id: RUN_ID, run_attempt: 1, head_sha: SOURCE_SHA,
      status: 'completed', conclusion: 'success' },
  ];
  const artifact = {
    id: 601, name: 'release-attestation-subject', expired: false,
    size_in_bytes: 120, digest: `sha256:${TRANSPORT_SHA}`,
    workflow_run: {
      id: RUN_ID, repository_id: 1469579118,
      head_repository_id: 1469579118, head_branch: 'fork-main', head_sha: SOURCE_SHA,
    },
  };
  const values = {
    workflow, branch, run, jobs: { total_count: jobs.length, jobs },
    artifacts: { total_count: 1, artifacts: [structuredClone(artifact)] },
    artifact,
  };
  overrides(values);
  const routes = [];
  const get = async path => {
    routes.push(path);
    if (path === `${repoPath}/actions/workflows/release-attestation.yml`) return structuredClone(values.workflow);
    if (path === `${repoPath}/branches/fork-main`) return structuredClone(values.branch);
    if (path === runPath) return structuredClone(values.run);
    if (path === `${runPath}/attempts/1/jobs?per_page=100`) return structuredClone(values.jobs);
    if (path === `${runPath}/artifacts?per_page=100`) return structuredClone(values.artifacts);
    if (path === `${repoPath}/actions/artifacts/601`) return structuredClone(values.artifact);
    throw new Error('unexpected synthetic route ' + path);
  };
  return { get, routes, values };
}
let originalRunControls = 1;
const positiveRun = await observeOriginalReleaseRun({
  sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, runId: RUN_ID,
  ubuntu: CI.ubuntu, windows: CI.windows,
}, runFixture().get);
assert.equal(positiveRun.result, 'original-release-run-observation-only');
assert.equal(positiveRun.buildJobId, 501);
assert.equal(positiveRun.signerJobId, 502);
assert.equal(positiveRun.publishJobId, 503);
assert.equal(positiveRun.artifactId, 601);
assert.equal(positiveRun.transportSha, TRANSPORT_SHA);
assert.equal(positiveRun.signingApproved, false);
assert.equal(positiveRun.publicationApproved, false);
for (const [name, mutate, expected] of [
  ['failed original run', v => { v.run.conclusion = 'failure'; }, 'ORIGINAL_RUN_IDENTITY'],
  ['run attempt changed', v => { v.run.run_attempt = 2; }, 'ORIGINAL_RUN_IDENTITY'],
  ['missing publish job', v => { v.jobs = { total_count: 2, jobs: v.jobs.jobs.slice(0, 2) }; }, 'ORIGINAL_RUN_JOBS'],
  ['failed publish job', v => { v.jobs.jobs[2].conclusion = 'failure'; }, 'ORIGINAL_RUN_JOBS'],
  ['skipped publish job', v => { v.jobs.jobs[2].conclusion = 'skipped'; }, 'ORIGINAL_RUN_JOBS'],
  ['duplicate job id', v => { v.jobs.jobs[2].id = 501; }, 'ORIGINAL_RUN_JOBS'],
  ['two retained artifacts', v => { v.artifacts.total_count = 2; }, 'ORIGINAL_RUN_ARTIFACT'],
  ['wrong artifact digest', v => { v.artifacts.artifacts[0].digest = 'sha256:' + '9'.repeat(64); }, null],
  ['branch moved', v => { v.branch.commit.sha = '9'.repeat(40); }, null],
]) {
  const fixture = runFixture(mutate);
  await assert.rejects(observeOriginalReleaseRun({
    sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, runId: RUN_ID,
    ubuntu: CI.ubuntu, windows: CI.windows,
  }, fixture.get), error => expected === null || error?.code === expected, name);
  originalRunControls++;
}
await assert.rejects(observeOriginalReleaseRun({
  sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, runId: RUN_ID,
  ubuntu: CI.ubuntu, windows: { ...CI.windows, jobId: CI.ubuntu.jobId },
}, runFixture().get), error => error?.code === 'ORIGINAL_RUN_INPUT');
originalRunControls++;

console.log(JSON.stringify({
  scope: 'synthetic staged workflow policy, prepare handoff and original-run observation; no hosted execution',
  workflowPositive: 1,
  workflowMutations: workflowMutations.length,
  preparePositive: 2,
  prepareNegatives,
  bridgeNegatives,
  originalRunControls,
  workflowPins: 5,
}, null, 2));
