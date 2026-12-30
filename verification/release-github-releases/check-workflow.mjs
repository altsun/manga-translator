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

// Separate read-only owner observer: actual entry and actual final release
// policy, with independently literal provider/bridge outputs only.
const {runOwnerObservation}=await import('./owner-observation.mjs');
const {writeFileSync,unlinkSync}=await import('node:fs');
const ownerYaml=readFileSync(new URL('./release-owner-observation.staged.yml',import.meta.url),'utf8').replaceAll('\r\n','\n');
const observerYamlHash='594b457e9c1e4007d555632597dc62171aff6eece08d2c711c0f697e036cd2f6';
function checkOwnerWorkflow(yaml){
  assert.equal(createHash('sha256').update(yaml).digest('hex'),observerYamlHash);
  assert.doesNotMatch(yaml,/contents: write|attestations: write|id-token:|secrets\.|CLOUDFLARE|publish-github-release\.mjs|workflow_dispatch:/u);
  assert.equal((yaml.match(/digest-mismatch: error/gu)||[]).length,2);
  assert.match(yaml,/vars\.MANGA_RELEASE_OWNER_OBSERVATION_ENABLED == 'true'/u);
  assert.match(yaml,/vars\.MANGA_RELEASE_GITHUB_RELEASE_ENABLED != 'true'/u);
}
checkOwnerWorkflow(ownerYaml);
// Installation is exact reviewed bytes, not a freshly edited active workflow.
// Checkout CRLF is the only normalization. The SHA of the staged file above
// is an independent frozen literal, not derived from active bytes.
const installedOwnerRaw=readFileSync(new URL('../../.github/workflows/release-owner-observation.yml',import.meta.url),'utf8');
function checkInstalledOwner(active,staged){
  assert.equal(typeof active,'string','installed observer missing');
  assert.equal(typeof staged,'string','reviewed observer missing');
  const normalized=active.replaceAll('\r\n','\n');
  const reviewed=staged.replaceAll('\r\n','\n');
  checkOwnerWorkflow(reviewed);
  assert.equal(normalized,reviewed,'installed observer differs from reviewed bytes');
  checkOwnerWorkflow(normalized);
}
checkInstalledOwner(installedOwnerRaw,ownerYaml);
const crlfOwner=ownerYaml.replaceAll('\n','\r\n');
checkInstalledOwner(crlfOwner,ownerYaml);
checkInstalledOwner(ownerYaml,crlfOwner);
checkInstalledOwner(crlfOwner,crlfOwner);
let installationNegatives=0;
for(const [active,staged] of [
  [null,ownerYaml],[ownerYaml,null],[ownerYaml.replace('contents: read','contents: write'),ownerYaml],
  [ownerYaml.replace("vars.MANGA_RELEASE_OWNER_OBSERVATION_ENABLED == 'true'","true"),ownerYaml],
  [ownerYaml.replace('digest-mismatch: error','digest-mismatch: warn'),ownerYaml],
  [ownerYaml+'\r',ownerYaml],
  [ownerYaml.replace('contents: read','contents: write'),ownerYaml.replace('contents: read','contents: write')],
  [ownerYaml,ownerYaml.replace("vars.MANGA_RELEASE_RECEIPT_ENABLED == 'true'","true")],
]){
  assert.throws(()=>checkInstalledOwner(active,staged));installationNegatives++;
}
// Exact extracted condition screen, with an independently enumerated expected
// admission oracle over the closed finite facts (no eval of workflow input).
const expectedFacts=[
  "github.run_attempt == 1",
  "github.event_name == 'workflow_run'",
  "github.event.action == 'completed'",
  "github.repository_id == '1469579118'",
  "github.event.repository.private == false",
  "github.event.workflow_run.event == 'push'",
  "github.event.workflow_run.head_branch == 'fork-main'",
  "github.event.workflow_run.head_repository.id == '1469579118'",
  "github.event.workflow_run.path == '.github/workflows/release-attestation.yml'",
  "github.event.workflow_run.run_attempt == 1",
  "github.event.workflow_run.conclusion == 'success'",
  "vars.MANGA_RELEASE_OWNER_OBSERVATION_ENABLED == 'true'",
  "vars.MANGA_RELEASE_RECEIPT_ENABLED == 'true'",
  "vars.MANGA_RELEASE_GITHUB_RELEASE_ENABLED != 'true'",
];
const actualCondition=/    if: >-\n([\s\S]*?)\n    runs-on:/u.exec(installedOwnerRaw.replaceAll('\r\n','\n'))?.[1];
assert.ok(actualCondition);
const actualFacts=actualCondition.split('&&').map(s=>s.trim());
assert.deepEqual(actualFacts,expectedFacts);
function evaluateFacts(facts,state){
  return facts.every(f=>state.get(f)===true);
}
let ownerWorlds=0,ownerAdmitted=0,ownerFp=0,ownerFn=0;
for(let bits=0;bits<2**expectedFacts.length;bits++){
  const state=new Map(expectedFacts.map((fact,i)=>[fact,Boolean(bits&(1<<i))]));
  const literalExpected=bits===16383; // all 14 independently enumerated exact facts
  const outcome=evaluateFacts(actualFacts,state);
  ownerWorlds++;ownerAdmitted+=Number(outcome);
  ownerFp+=Number(outcome&&!literalExpected);ownerFn+=Number(!outcome&&literalExpected);
}
assert.deepEqual([ownerWorlds,ownerAdmitted,ownerFp,ownerFn],[16384,1,0,0]);
let conditionOmissionWitnesses=0;
for(const fact of expectedFacts){
  const state=new Map(expectedFacts.map(f=>[f,f!==fact]));
  assert.equal(evaluateFacts(actualFacts,state),false);
  assert.equal(evaluateFacts(actualFacts.filter(f=>f!==fact),state),true);
  conditionOmissionWitnesses++;
}
// Absent flags are not true. Writer absent satisfies != true but cannot
// by itself authorize observation. Explicit truth only; no provider call.
let flagWorlds=0,flagAdmitted=0;
for(const observer of [undefined,'false','true'])for(const receipt of [undefined,'false','true'])for(const writer of [undefined,'false','true']){
  const state=new Map(expectedFacts.map(f=>[f,true]));
  state.set(expectedFacts[11],observer==='true');state.set(expectedFacts[12],receipt==='true');state.set(expectedFacts[13],writer!=='true');
  const expected=observer==='true'&&receipt==='true'&&(writer===undefined||writer==='false');
  const actual=evaluateFacts(actualFacts,state);
  assert.equal(actual,expected);flagWorlds++;flagAdmitted+=Number(actual);
}
assert.deepEqual([flagWorlds,flagAdmitted],[27,2]);
console.log(JSON.stringify({ownerInstalledParity:4,installationNegatives,ownerWorlds,ownerAdmitted,ownerFp,ownerFn,
 conditionOmissionWitnesses,flagWorlds,flagAdmitted,actualWorkflowExecution:'NOT RUN',providerCalls:0}));
for(const [from,to] of [
  ['contents: read','contents: write'],['attestations: read','attestations: write'],
  ["github.event.workflow_run.run_attempt == 1","github.event.workflow_run.run_attempt >= 1"],
  ["vars.MANGA_RELEASE_OWNER_OBSERVATION_ENABLED == 'true'","true"],
  ["vars.MANGA_RELEASE_GITHUB_RELEASE_ENABLED != 'true'","true"],
  ['digest-mismatch: error','digest-mismatch: warn'],['persist-credentials: false','persist-credentials: true'],
  ['head_repository.id','head_repository.name']
]){assert.notEqual(ownerYaml.replace(from,to),ownerYaml);assert.throws(()=>checkOwnerWorkflow(ownerYaml.replace(from,to)));}
const transport=Buffer.alloc(120,7);
const transportDigest=createHash('sha256').update(transport).digest('hex');
const ownerEnv={...envBase,GITHUB_JOB:'owner-observe',
 GITHUB_WORKFLOW_REF:'altsun/manga-translator/.github/workflows/release-owner-observation.yml@refs/heads/fork-main',
 MANGA_RELEASE_GITHUB_RELEASE_ENABLED:'false',MANGA_RELEASE_OWNER_OBSERVATION_ENABLED:'true',
 MANGA_RELEASE_RECEIPT_ENABLED:'true',RECEIPT_ARTIFACT_ID:'602',OWNER_ORIGINAL_ARTIFACT_ID:'601',
 OWNER_ORIGINAL_TRANSPORT_SHA:transportDigest,OWNER_RECEIPT_TRANSPORT_SHA:'6'.repeat(64),RUNNER_TEMP:'/fictional'};
function ownerFixture(changes={}){
 const calls={source:0,reader:0,select:0,resolve:0,prepare:0,download:0,verify:0};
 const original={id:601,transportSha:transportDigest,size:120};
 const receipt={id:602,transportSha:'6'.repeat(64),size:170};
 const baselineReceipt={receiptId:602,receiptTransportSha:'6'.repeat(64),receiptSha:'7'.repeat(64),originalSubjectSha:subjectSha,
   baseline,observeRun:async()=>({...observedRun,transportSha:transportDigest})};
 const opts={
  source:()=>{calls.source++;return source;},
  reader:()=>{calls.reader++;return async()=>{throw Error('unexpected synthetic REST');};},
  select:async()=>{calls.select++;return {runId:301,buildJobId:501,publishJobId:calls.select===2?(changes.jobDrift??503):503,original:{...original,...(calls.select===2?changes.drift:changes.original)},receipt};},
  receiptVerifier:()=>()=>{throw Error('mock receipt verifier must not access provider');},
  resolve:async()=>{calls.resolve++;return {...baselineReceipt,...changes.served};},
  prepare:async arg=>{calls.prepare++;return prepareObservation({...arg,qualify:async()=>qualification,
    recheck:async()=>({result:'signer-ci-observation-only',signingApproved:false,publicationApproved:false})});},
  readTransport:()=>{calls.download++;return {bytes:changes.transport??transport,path:'/fictional/original.zip'};},
  verifySubject:()=>{calls.verify++;return {receipt:{...bridgeReceipt,transportSha:transportDigest,...changes.bridge},subjectBytes:changes.subjectBytes??subjectBytes};},
 };
 return {calls,opts};
}
const sel=ownerFixture();
assert.deepEqual(await runOwnerObservation(ownerEnv,'select',sel.opts),
 {result:'selected-original-artifacts-only',originalId:601,originalSha:transportDigest,originalSize:120,
 receiptId:602,receiptSha:'6'.repeat(64),receiptSize:170,publicationApproved:false});
assert.deepEqual(Object.values(sel.calls),[1,1,1,0,0,0,0]);
const pos=ownerFixture(),owner=await runOwnerObservation(ownerEnv,'verify',pos.opts);
assert.equal(owner.result,'verified-original-for-owner-observation-only');
assert.equal(owner.repositoryId,1469579118);assert.equal(owner.sourceSha,SOURCE_SHA);assert.equal(owner.sourceTree,SOURCE_TREE);
assert.equal(owner.version,'1.2.4');assert.equal(owner.tag,'v1.2.4');assert.equal(owner.runId,301);
assert.equal(owner.originalAttempt,1);assert.equal(owner.originalWorkflowId,401);
assert.equal(owner.buildJobId,501);assert.equal(owner.signerJobId,502);assert.equal(owner.publishJobId,503);
assert.deepEqual(owner.ubuntu,CI.ubuntu);assert.deepEqual(owner.windows,CI.windows);
assert.equal(owner.receiptArtifactId,602);assert.equal(owner.receiptSha,'7'.repeat(64));
assert.equal(owner.subjectSha,subjectSha);assert.equal(owner.transportSha,transportDigest);
assert.equal(owner.publicationApproved,false);assert.equal(owner.signingApproved,false);assert.equal(owner.hardExclusive,false);
assert.equal(Object.hasOwn(owner,'subjectBytes'),false);
const {ownerObservationSha,...ownerRecord}=owner;
assert.equal(ownerObservationSha,createHash('sha256').update(JSON.stringify(ownerRecord)+'\n').digest('hex'));
assert.doesNotMatch(JSON.stringify(owner),/synthetic-read-token|fictional\/original\.zip/);
assert.deepEqual(Object.values(pos.calls),[1,1,2,1,1,1,1]);
let contextNeg=0,ownerNeg=0;
for(const [field,value] of [
 ['GITHUB_REPOSITORY','other/repo'],['GITHUB_REPOSITORY_ID','0'],['GITHUB_JOB','publish'],['GITHUB_EVENT_NAME','push'],
 ['GITHUB_REF','refs/heads/main'],['GITHUB_RUN_ATTEMPT','2'],['RUNNER_ENVIRONMENT','self-hosted'],
 ['GITHUB_WORKFLOW_REF',WORKFLOW_REF],['MANGA_RELEASE_OWNER_OBSERVATION_ENABLED','false'],
 ['MANGA_RELEASE_RECEIPT_ENABLED','false'],['MANGA_RELEASE_GITHUB_RELEASE_ENABLED','true'],['ORIGINAL_RUN_ID','0'],
 ['SOURCE_SHA','wrong'],['GITHUB_TOKEN','short']
]){
 const f=ownerFixture();await assert.rejects(runOwnerObservation({...ownerEnv,[field]:value},'verify',f.opts),e=>e?.code==='HOSTED_CONTEXT');
 assert.deepEqual(Object.values(f.calls),[0,0,0,0,0,0,0]);contextNeg++;
}
for(const [envChange,fixtureChange] of [
 [{RECEIPT_ARTIFACT_ID:'603'},{}],[{OWNER_ORIGINAL_ARTIFACT_ID:'602'},{}],
 [{OWNER_ORIGINAL_TRANSPORT_SHA:'9'.repeat(64)},{}],[{OWNER_RECEIPT_TRANSPORT_SHA:'9'.repeat(64)},{}],
 [{},{original:{id:602}}],[{},{served:{receiptTransportSha:'9'.repeat(64)}}],
 [{},{served:{originalSubjectSha:'9'.repeat(64)}}],[{},{transport:Buffer.alloc(120,8)}],
 [{},{transport:Buffer.alloc(119,7)}],[{},{bridge:{sourceSha:'9'.repeat(40)}}],
 [{},{subjectBytes:Buffer.from('altered')}],[{},{drift:{id:603}}],[{},{jobDrift:504}]
]){
 const f=ownerFixture(fixtureChange);await assert.rejects(runOwnerObservation({...ownerEnv,...envChange},'verify',f.opts));ownerNeg++;
}
const obsText=readFileSync(new URL('./owner-observation.mjs',import.meta.url),'utf8');
let ownerMutants=0;
for(const [anchor,replace,envChange,fixtureChange] of [
 ["validateHostedContext(env,'owner-observe');","", {GITHUB_REPOSITORY:'other/repo'},{}],
 ['need(receipt.subjectSha===served.originalSubjectSha);','',{}, {served:{originalSubjectSha:'9'.repeat(64)}}],
 ['need(same(initialMeta,await deps.select(env,source,get)));','',{}, {drift:{id:603}}],
 ['sha(downloaded.bytes)===initial.originalSha','true',{}, {transport:Buffer.alloc(120,8)}]
]){
 assert.equal(obsText.split(anchor).length,2);
 const file=new URL('./.owner-observe-mutant-'+ownerMutants+'.mjs',import.meta.url);
 writeFileSync(file,obsText.replace(anchor,replace),{flag:'wx'});
 try{
  const mod=await import(file.href),f=ownerFixture(fixtureChange);
  if(envChange.GITHUB_REPOSITORY){
   await assert.rejects(mod.runOwnerObservation({...ownerEnv,...envChange},'verify',f.opts));
   assert.ok(f.calls.source>0&&f.calls.select>0);
  }else assert.equal((await mod.runOwnerObservation(ownerEnv,'verify',f.opts)).publicationApproved,false);
  ownerMutants++;
 }finally{unlinkSync(file);}
}
console.log(JSON.stringify({ownerSelectPositive:1,ownerVerifyPositive:1,ownerContextNegatives:contextNeg,
 ownerArtifactNegatives:ownerNeg,ownerWorkflowMutations:8,ownerSourceMutants:ownerMutants,realProviderCalls:0,publicationApproved:false}));
