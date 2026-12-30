// Offline formal verification for GitHub Release admission, idempotency and
// single-publication transaction policy. Independent finite oracle, positive
// and negative controls, fault injection, concurrency, FP/FN counts and
// actual source mutation controls. No network, credentials or publication.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as policy from './policy.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const REPO = 1469579118;
const WORKFLOW = '.github/workflows/release-attestation.yml';
const SUBJECT = 'manga-static.tar';
const SOURCE_SHA = '1'.repeat(40);
const SOURCE_TREE = '2'.repeat(40);
const BASELINE_SHA = '3'.repeat(40);
const BASELINE_VERSION = '1.2.3';
const VERSION = '1.2.4';
const TAG = `v${VERSION}`;
const SUBJECT_BYTES = Buffer.from('synthetic attested manga-static.tar bytes for release policy');
const SUBJECT_SHA = sha(SUBJECT_BYTES);
const TRANSPORT_SHA = sha(Buffer.from('synthetic retained transport ZIP bytes'));
const ARTIFACT_ID = 601;
const RUN_ID = 301;
const ASSET_ID = 2001;
const RELEASE_ID = 1001;

function makeInput() {
  const ci = {
    ubuntu: { runId: 101, attempt: 1, jobId: 201 },
    windows: { runId: 102, attempt: 1, jobId: 202 },
  };
  return {
    repository: { id: REPO, fullName: 'altsun/manga-translator', private: false },
    source: {
      ref: 'refs/heads/fork-main', branch: 'fork-main', event: 'push',
      protected: true, attempt: 1, sha: SOURCE_SHA, tree: SOURCE_TREE,
      subject: `chore(release): bump version to ${VERSION}`, version: VERSION,
      workflowPath: WORKFLOW,
    },
    baseline: { sha: BASELINE_SHA, version: BASELINE_VERSION },
    qualification: {
      result: 'qualified-version-and-ci-observation-only',
      sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, version: VERSION,
      baselineSha: BASELINE_SHA, baselineVersion: BASELINE_VERSION,
      signingApproved: false, publicationApproved: false,
      ubuntu: { ...ci.ubuntu }, windows: { ...ci.windows },
    },
    ciRecheck: {
      result: 'signer-ci-observation-only',
      signingApproved: false, publicationApproved: false,
    },
    originalRun: {
      id: RUN_ID, attempt: 1, workflowId: 401, workflowPath: WORKFLOW,
      event: 'push', headBranch: 'fork-main', headSha: SOURCE_SHA,
      repositoryId: REPO, headRepositoryId: REPO,
      status: 'completed', conclusion: 'success',
      buildJobId: 501, signerJobId: 502, publishJobId: 503,
      artifactId: ARTIFACT_ID, artifactName: 'release-attestation-subject',
      transportSha: TRANSPORT_SHA, artifactSize: 120,
    },
    artifact: {
      sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, version: VERSION,
      runId: RUN_ID, attempt: 1, artifactId: ARTIFACT_ID,
      transportSha: TRANSPORT_SHA, subjectSha: SUBJECT_SHA,
      subjectSize: SUBJECT_BYTES.length, subjectBytes: Buffer.from(SUBJECT_BYTES),
      memberCount: 5, canonicalTarVerified: true, sourceInventoryVerified: true,
      observedSignerJobId: 502,
      attestation: {
        verified: true, verifier: 'gh-attestation-verify-v1',
        runId: RUN_ID, attempt: 1, repositoryId: REPO,
        sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, subjectSha: SUBJECT_SHA,
        signerWorkflow: WORKFLOW, signerDigest: SOURCE_SHA,
        sourceRef: 'refs/heads/fork-main', githubHosted: true,
        issuer: 'https://token.actions.githubusercontent.com',
        predicateType: 'https://slsa.dev/provenance/v1',
        subjectName: SUBJECT,
      },
    },
  };
}

function expectedBody() {
  return [
    `Manga Translator ${VERSION}`,
    '',
    `Version: ${VERSION}`,
    `Release commit SHA: ${SOURCE_SHA}`,
    `Source tree SHA: ${SOURCE_TREE}`,
    'Ubuntu CI: run 101, attempt 1, job 201',
    'Windows CI: run 102, attempt 1, job 202',
    `Release workflow run: ${RUN_ID}, attempt 1`,
    'Build job: 501',
    'Attest job: 502',
    `Attested artifact ID: ${ARTIFACT_ID}`,
    `Artifact transport SHA-256: ${TRANSPORT_SHA}`,
    `Attested subject SHA-256: ${SUBJECT_SHA}`,
    `Attested subject: ${SUBJECT} (${SUBJECT_BYTES.length} bytes)`,
    `Baseline commit SHA: ${BASELINE_SHA}`,
    `Baseline version: ${BASELINE_VERSION}`,
    '',
  ].join('\n');
}

function expectedMetadata() {
  return {
    tag: TAG, name: `Manga Translator ${VERSION}`, body: expectedBody(),
    assetName: SUBJECT, assetDigest: `sha256:${SUBJECT_SHA}`,
    sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, version: VERSION,
    subjectSha: SUBJECT_SHA, subjectSize: SUBJECT_BYTES.length,
    transportSha: TRANSPORT_SHA, artifactId: ARTIFACT_ID, runId: RUN_ID,
  };
}

function assetRecord({ bytesVerified = true, bytesSha256 = SUBJECT_SHA,
  bytesSize = SUBJECT_BYTES.length, digest = `sha256:${SUBJECT_SHA}`,
  size = SUBJECT_BYTES.length, name = SUBJECT, state = 'uploaded', id = ASSET_ID } = {}) {
  return {
    id, name, size, digest, state,
    bytesVerified, bytesSha256, bytesSize,
  };
}

function releaseRecord({ id = RELEASE_ID, draft = false, assets = [assetRecord()],
  body = expectedBody(), name = `Manga Translator ${VERSION}`, tagName = TAG,
  targetCommitish = SOURCE_SHA, prerelease = false } = {}) {
  return { id, tagName, targetCommitish, name, body, draft, prerelease, assets };
}

function existingState(overrides = {}) {
  return {
    complete: true,
    tag: {
      exists: true, ref: `refs/tags/${TAG}`, objectType: 'commit',
      objectSha: SOURCE_SHA,
    },
    release: releaseRecord(),
    matchingReleases: [{ id: RELEASE_ID, tagName: TAG, draft: false }],
    ...overrides,
  };
}

function absentState() {
  return { complete: true, tag: { exists: false }, release: null, matchingReleases: [] };
}

function syntheticAdapter({
  initial = 'absent', faults = {}, badUploadDigest = false,
  badDraftBody = false, badPublishDraft = false, badFinalBytes = false,
  changeBeforePreflight = false, concurrencyBarrier = false,
} = {}) {
  let state = initial === 'existing' ? existingState() : initial === 'absent' ? absentState() : structuredClone(initial);
  let draftRelease = initial === 'existing'
    ? structuredClone(state.release)
    : releaseRecord({ draft: true, assets: [] });
  let uploaded = null;
  const calls = { observe: 0, createDraft: 0, uploadAsset: 0, observeDraft: 0, publish: 0 };
  let barrierResolve;
  const barrier = new Promise(resolve => { barrierResolve = resolve; });
  let waiters = 0;
  const fault = async name => {
    if (faults[name] === 'before') throw new Error('canary-secret-provider-error');
  };
  const after = async name => {
    if (faults[name] === 'after') throw new Error('canary-secret-provider-error');
  };
  const adapter = {
    calls,
    async observe() {
      calls.observe++;
      await fault('observe');
      if (concurrencyBarrier && calls.observe <= 2) {
        waiters++;
        if (waiters === 2) barrierResolve();
        await barrier;
      }
      if (changeBeforePreflight && calls.observe === 2) state = existingState();
      const copy = structuredClone(state);
      if (badFinalBytes && calls.observe >= 3 && copy.release) {
        copy.release.assets[0].bytesSha256 = '9'.repeat(64);
      }
      await after('observe');
      return copy;
    },
    async createDraft(expected) {
      calls.createDraft++;
      await fault('createDraft');
      assert.equal(expected.tag, TAG);
      state = {
        complete: true, tag: { exists: false },
        release: releaseRecord({ draft: true, assets: [] }),
        matchingReleases: [{ id: RELEASE_ID, tagName: TAG, draft: true }],
      };
      draftRelease = structuredClone(state.release);
      await after('createDraft');
      return structuredClone(draftRelease);
    },
    async uploadAsset(releaseId, expected) {
      calls.uploadAsset++;
      await fault('uploadAsset');
      assert.equal(releaseId, RELEASE_ID);
      assert.equal(expected.subjectBytes.length, SUBJECT_BYTES.length);
      uploaded = assetRecord({
        digest: badUploadDigest ? `sha256:${'8'.repeat(64)}` : `sha256:${SUBJECT_SHA}`,
      });
      draftRelease = { ...draftRelease, assets: [uploaded] };
      state = {
        complete: true, tag: { exists: false }, release: structuredClone(draftRelease),
        matchingReleases: [{ id: RELEASE_ID, tagName: TAG, draft: true }],
      };
      await after('uploadAsset');
      return structuredClone(uploaded);
    },
    async observeDraft(releaseId, expected) {
      calls.observeDraft++;
      await fault('observeDraft');
      assert.equal(releaseId, RELEASE_ID);
      assert.equal(expected.tag, TAG);
      const release = structuredClone(draftRelease);
      if (badDraftBody) release.body = 'tampered draft body';
      await after('observeDraft');
      return {
        tagExists: release.id === RELEASE_ID ? false : true,
        release,
      };
    },
    async publish(releaseId) {
      calls.publish++;
      await fault('publish');
      assert.equal(releaseId, RELEASE_ID);
      const published = releaseRecord({
        assets: [uploaded],
        draft: badPublishDraft ? true : false,
      });
      draftRelease = published;
      state = existingState({
        release: published,
        matchingReleases: [{ id: RELEASE_ID, tagName: TAG, draft: badPublishDraft }],
      });
      await after('publish');
      return structuredClone(published);
    },
  };
  return adapter;
}

const faults = [
  ['repository id', i => { i.repository.id = 7; }, 'REPOSITORY_IDENTITY'],
  ['source attempt', i => { i.source.attempt = 2; }, 'SOURCE_EVENT'],
  ['source subject suffix', i => { i.source.subject += ' (#1)'; }, 'SOURCE_SUBJECT'],
  ['qualification baseline', i => { i.qualification.baselineSha = '9'.repeat(40); }, 'QUALIFICATION_IDENTITY'],
  ['CI identity collision', i => { i.qualification.windows.jobId = i.qualification.ubuntu.jobId; }, 'CI_IDENTITY'],
  ['CI recheck missing', i => { i.ciRecheck.signingApproved = true; }, 'CI_IDENTITY'],
  ['original run failure', i => { i.originalRun.conclusion = 'failure'; }, 'ORIGINAL_RUN_IDENTITY'],
  ['original jobs duplicate', i => { i.originalRun.signature = undefined; i.originalRun.publishJobId = i.originalRun.buildJobId; }, 'ORIGINAL_RUN_JOBS'],
  ['artifact transport mismatch', i => { i.artifact.transportSha = '9'.repeat(64); }, 'ARTIFACT_IDENTITY'],
  ['altered subject bytes', i => {
    const bytes = Buffer.from(i.artifact.subjectBytes);
    bytes[0] ^= 1;
    i.artifact.subjectBytes = bytes;
  }, 'ARTIFACT_DIGEST'],
  ['attestation signer digest', i => { i.artifact.attestation.signerDigest = '9'.repeat(40); }, 'ATTESTATION_IDENTITY'],
  ['baseline equals source', i => { i.baseline.sha = SOURCE_SHA; }, 'BASELINE_IDENTITY'],
];

const signerCorrelationFaults = [
  ['wrong observed REST signer job', i => { i.artifact.observedSignerJobId = 999; }, 'OBSERVED_SIGNER_JOB_IDENTITY'],
  ['fabricated cryptographic signer job', i => { i.artifact.attestation.signerJobId = 502; }, 'ATTESTATION_IDENTITY'],
];

function cloneInputWithFault(fault) {
  const input = makeInput();
  fault[1](input);
  return input;
}

function policyOutcome(module, input) {
  try {
    const result = module.validateReleaseInput(input);
    return 'accept:' + result.tag;
  } catch (error) {
    return 'reject:' + (error?.code ?? error?.name ?? 'UNKNOWN');
  }
}

// Positive control and independent literal release metadata oracle.
const metadata = policy.validateReleaseInput(makeInput());
const oracle = expectedMetadata();
for (const key of Object.keys(oracle)) assert.equal(metadata[key], oracle[key], key);

let negativeControls = 0;
for (const [name, mutate, code] of [...faults,...signerCorrelationFaults]) {
  const input = makeInput();
  mutate(input);
  assert.throws(() => policy.validateReleaseInput(input), error =>
    error instanceof policy.PolicyError && error.code === code, name);
  negativeControls++;
}

// Exhaustive finite admission model over 12 independent invalid-input faults:
// independent oracle accepts only the all-valid world (no corruption subset).
let acceptedWorlds = 0, refusedWorlds = 0, falsePositives = 0, falseNegatives = 0;
for (let mask = 0; mask < (1 << faults.length); mask++) {
  const input = makeInput();
  for (let bit = 0; bit < faults.length; bit++) {
    if (mask & (1 << bit)) faults[bit][1](input);
  }
  const expectedValid = mask === 0;
  let valid = true;
  try { policy.validateReleaseInput(input); } catch (error) {
    assert.ok(error instanceof policy.PolicyError, 'non-policy failure in admission model');
    valid = false;
  }
  if (valid) acceptedWorlds++; else refusedWorlds++;
  if (valid && !expectedValid) falsePositives++;
  if (!valid && expectedValid) falseNegatives++;
}
assert.deepEqual([acceptedWorlds, refusedWorlds, falsePositives, falseNegatives], [1, 4095, 0, 0]);

// Release-state classification positive and negative controls.
assert.deepEqual(policy.classifyReleaseState(absentState(), metadata), { kind: 'absent' });
assert.deepEqual(policy.classifyReleaseState(existingState(), metadata),
  { kind: 'already-published', releaseId: RELEASE_ID });
const stateNegatives = [
  ['incomplete census', s => { s.complete = false; }, 'RELEASE_CENSUS_INCOMPLETE'],
  ['duplicate census', s => { s.matchingReleases.push({ id: 7, tagName: TAG, draft: false }); }, 'RELEASE_CENSUS_IDENTITY'],
  ['tag wrong commit', s => { s.tag.objectSha = '9'.repeat(40); }, 'RELEASE_TAG_IDENTITY'],
  ['release wrong body', s => { s.release.body = 'wrong'; }, 'RELEASE_RECORD_IDENTITY'],
  ['release draft', s => { s.release.draft = true; }, 'RELEASE_RECORD_IDENTITY'],
  ['release assets zero', s => { s.release.assets = []; }, 'RELEASE_RECORD_IDENTITY'],
  ['release assets two', s => { s.release.assets.push(assetRecord({ id: 9 })); }, 'RELEASE_RECORD_IDENTITY'],
  ['asset digest wrong', s => { s.release.assets[0].digest = 'sha256:' + '9'.repeat(64); }, 'RELEASE_ASSET_IDENTITY'],
  ['asset name wrong', s => { s.release.assets[0].name = 'wrong.tar'; }, 'RELEASE_ASSET_IDENTITY'],
  ['asset size wrong', s => { s.release.assets[0].size += 1; }, 'RELEASE_ASSET_IDENTITY'],
  ['asset bytes unverified', s => { s.release.assets[0].bytesVerified = false; }, 'RELEASE_ASSET_BYTES'],
  ['asset bytes digest wrong', s => { s.release.assets[0].bytesSha256 = '9'.repeat(64); }, 'RELEASE_ASSET_BYTES'],
  ['asset bytes size wrong', s => { s.release.assets[0].bytesSize += 1; }, 'RELEASE_ASSET_BYTES'],
  ['tag exists release absent', s => { s.release = null; s.matchingReleases = []; }, 'RELEASE_STATE_AMBIGUOUS'],
  ['release exists tag absent', s => { s.tag = { exists: false }; }, 'RELEASE_STATE_AMBIGUOUS'],
  ['draft release only', s => { s.tag = { exists: false }; s.release = releaseRecord({ draft: true }); s.matchingReleases = [{ id: RELEASE_ID, tagName: TAG, draft: true }]; }, 'RELEASE_RECORD_IDENTITY'],
  ['census misses release', s => { s.matchingReleases = []; }, 'RELEASE_STATE_AMBIGUOUS'],
];
for (const [name, mutate, code] of stateNegatives) {
  const state = existingState();
  mutate(state);
  assert.throws(() => policy.classifyReleaseState(state, metadata), error =>
    error instanceof policy.PolicyError && error.code === code, name);
  negativeControls++;
}

// Positive transaction, exact idempotency and fault-injection sequence oracle.
const ORDER = ['createDraft', 'uploadAsset', 'publish'];
function expectedWriteSequence(faultMethod) {
  if (faultMethod === 'observe') return [];
  if (faultMethod === 'observeDraft') return ORDER.slice(0, ORDER.indexOf('publish'));
  const index = ORDER.indexOf(faultMethod);
  return index < 0 ? [...ORDER] : ORDER.slice(0, index + 1);
}
const absentSuccess = syntheticAdapter();
const published = await policy.executeGithubRelease(makeInput(), absentSuccess);
assert.equal(published.result, 'published-verified');
assert.deepEqual(published.writeSequence, ORDER);
assert.equal(published.releaseId, RELEASE_ID);
assert.equal(absentSuccess.calls.createDraft, 1);
assert.equal(absentSuccess.calls.uploadAsset, 1);
assert.equal(absentSuccess.calls.publish, 1);

const idempotentAdapter = syntheticAdapter({ initial: 'existing' });
const idempotent = await policy.executeGithubRelease(makeInput(), idempotentAdapter);
assert.equal(idempotent.result, 'already-published-verified');
assert.equal(idempotent.writes, 0);
assert.equal(idempotentAdapter.calls.createDraft + idempotentAdapter.calls.uploadAsset +
  idempotentAdapter.calls.publish, 0);
const repeat = await policy.executeGithubRelease(makeInput(), idempotentAdapter);
assert.equal(repeat.result, 'already-published-verified');
assert.equal(repeat.writes, 0);

let transactionCases = 0;
for (const [method, when] of [
  ['observe', 'before'], ['createDraft', 'before'], ['createDraft', 'after'],
  ['uploadAsset', 'before'], ['uploadAsset', 'after'],
  ['observeDraft', 'before'], ['publish', 'before'], ['publish', 'after'],
  ['observe', 'after'],
]) {
  const adapter = syntheticAdapter({ faults: { [method]: when } });
  const result = await policy.executeGithubRelease(makeInput(), adapter);
  assert.equal(result.result, 'hold', `${method}/${when}`);
  const expected = method === 'observe' ? [] : expectedWriteSequence(method);
  assert.deepEqual(result.writeSequence, expected, `${method}/${when}`);
  assert.equal(result.writes, expected.length, `${method}/${when}`);
  const createExpected = expected.includes('createDraft') ? 1 : 0;
  const uploadExpected = expected.includes('uploadAsset') ? 1 : 0;
  const publishExpected = expected.includes('publish') ? 1 : 0;
  assert.equal(adapter.calls.createDraft, createExpected, `${method}/${when} create count`);
  assert.equal(adapter.calls.uploadAsset, uploadExpected, `${method}/${when} upload count`);
  assert.equal(adapter.calls.publish, publishExpected, `${method}/${when} publish count`);
  assert.ok(!JSON.stringify(result).includes('canary-secret-provider-error'),
    'raw provider error leaked');
  transactionCases++;
}

// Invalid provider response controls stop before the next write.
for (const [name, options, expectedWrite, expectedPhase] of [
  ['uploaded digest wrong', { badUploadDigest: true }, ['createDraft', 'uploadAsset'], 'UPLOAD_ASSET'],
  ['draft body changed', { badDraftBody: true }, ['createDraft', 'uploadAsset'], 'OBSERVE_DRAFT'],
  ['publish response still draft', { badPublishDraft: true }, ORDER, 'VERIFY_PUBLISH'],
  ['final asset bytes wrong', { badFinalBytes: true }, ORDER, 'VERIFY_PUBLISHED'],
]) {
  const adapter = syntheticAdapter(options);
  const result = await policy.executeGithubRelease(makeInput(), adapter);
  assert.equal(result.result, 'hold', name);
  assert.equal(result.phase, expectedPhase, name);
  assert.deepEqual(result.writeSequence, expectedWrite, name);
  negativeControls++;
  transactionCases++;
}

// Preflight state change control.
const changed = syntheticAdapter({ changeBeforePreflight: true });
const changedResult = await policy.executeGithubRelease(makeInput(), changed);
assert.equal(changedResult.result, 'hold');
assert.equal(changedResult.phase, 'PREFLIGHT');
assert.deepEqual(changedResult.writeSequence, []);
negativeControls++;

// Synchronized competing invocation on one adapter: only one claim, one write
// sequence, one publication; the other refuses before any mutation.
const competing = syntheticAdapter({ concurrencyBarrier: true });
const [first, second] = await Promise.all([
  policy.executeGithubRelease(makeInput(), competing),
  policy.executeGithubRelease(makeInput(), competing),
]);
const results = [first, second];
assert.equal(results.filter(r => r.result === 'published-verified').length, 1);
assert.equal(results.filter(r => r.result === 'hold').length, 1);
assert.equal(results.find(r => r.result === 'hold').reason, 'TRANSACTION_CONSUMED');
assert.equal(competing.calls.createDraft, 1);
assert.equal(competing.calls.uploadAsset, 1);
assert.equal(competing.calls.publish, 1);
transactionCases++;

// Actual source mutation controls against the real policy module.
// Checkout-format tolerance only for source-text mutation anchors. Never
// normalize actual artifact bytes or digests.
const checkoutText = text => text.replaceAll('\r\n','\n');
assert.equal(checkoutText('a\r\nb\n'), 'a\nb\n');
assert.equal(checkoutText('a\rb'), 'a\rb');
const policySource = checkoutText(readFileSync(new URL('./policy.mjs', import.meta.url), 'utf8'));
const mutationDirectory = mkdtempSync(join(tmpdir(), 'manga-github-release-mutants-'));
const mutants = [
  ['repository identity omitted',
    'repo.id === REPOSITORY_ID &&', 'true &&',
    async m => policyOutcome(m, cloneInputWithFault(faults[0]))],
  ['exact version subject omitted',
    'source.subject === `chore(release): bump version to ${source.version}`',
    'true',
    async m => policyOutcome(m, cloneInputWithFault(faults[2]))],
  ['baseline distinctness omitted',
    'baseline.sha !== source.sha && baseline.version !== source.version',
    'true',
    async m => policyOutcome(m, cloneInputWithFault(faults[11]))],
  ['qualification version omitted',
    'q.version === source.version && q.baselineSha === baseline.sha &&',
    'q.baselineSha === baseline.sha &&',
    async m => {
      const i = makeInput(); i.qualification.version = '9.9.9';
      return policyOutcome(m, i);
    }],
  ['CI collision omitted',
    'q.ubuntu.runId !== q.windows.runId && q.ubuntu.jobId !== q.windows.jobId',
    'true',
    async m => policyOutcome(m, cloneInputWithFault(faults[4]))],
  ['original success required omitted',
    "run.status === 'completed' && run.conclusion === 'success'",
    "run.status === 'completed'",
    async m => policyOutcome(m, cloneInputWithFault(faults[6]))],
  ['artifact transport binding omitted',
    'artifact.transportSha === originalRun.transportSha &&',
    'true &&',
    async m => policyOutcome(m, cloneInputWithFault(faults[8]))],
  ['subject digest omitted',
    'sha256(artifact.subjectBytes) === artifact.subjectSha',
    'true',
    async m => policyOutcome(m, cloneInputWithFault(faults[9]))],
  ['REST signer correlation omitted',
    'artifact.observedSignerJobId === originalRun.signerJobId',
    'true',
    async m => policyOutcome(m, cloneInputWithFault(signerCorrelationFaults[0]))],
  ['fabricated cryptographic job exclusion omitted',
    "!Object.hasOwn(a, 'signerJobId')",
    'true',
    async m => policyOutcome(m, cloneInputWithFault(signerCorrelationFaults[1]))],
  ['attestation signer digest omitted',
    'a.signerDigest === source.sha &&',
    'true &&',
    async m => policyOutcome(m, cloneInputWithFault(faults[10]))],
  ['tag commit binding omitted',
    'tagRecord.objectType === \'commit\' && tagRecord.objectSha === expected.sourceSha',
    'tagRecord.objectType === \'commit\'',
    async m => {
      const state = existingState();
      state.tag.objectSha = '9'.repeat(40);
      try { return 'ok:' + m.classifyReleaseState(state, m.validateReleaseInput(makeInput())).kind; }
      catch (e) { return 'reject:' + e.code; }
    }],
  ['asset digest binding omitted',
    'asset.size === expected.subjectSize && asset.digest === expected.assetDigest &&',
    'asset.size === expected.subjectSize &&',
    async m => {
      const state = existingState();
      state.release.assets[0].digest = 'sha256:' + '9'.repeat(64);
      try { return 'ok:' + m.classifyReleaseState(state, m.validateReleaseInput(makeInput())).kind; }
      catch (e) { return 'reject:' + e.code; }
    }],
  ['asset downloaded bytes binding omitted',
    'asset.bytesVerified === true && asset.bytesSha256 === expected.subjectSha &&\n      asset.bytesSize === expected.subjectSize',
    'true',
    async m => {
      const state = existingState();
      state.release.assets[0].bytesVerified = false;
      try { return 'ok:' + m.classifyReleaseState(state, m.validateReleaseInput(makeInput())).kind; }
      catch (e) { return 'reject:' + e.code; }
    }],
  ['absent classification forced for existing release',
    'if (!tagExists && !hasRelease && ids.size === 0) {',
    'if (true) {',
    async m => {
      try { return 'ok:' + m.classifyReleaseState(existingState(), m.validateReleaseInput(makeInput())).kind; }
      catch (e) { return 'reject:' + e.code; }
    }],
  ['idempotent existing path omitted',
    "if (classified.kind === 'already-published') {",
    'if (false) {',
    async m => {
      const r = await m.executeGithubRelease(makeInput(), syntheticAdapter({ initial: 'existing' }));
      return r.result + ':' + r.writes;
    }],
  ['preflight absent guard omitted',
    "if (preflight.kind !== 'absent') {",
    'if (false) {',
    async m => {
      const r = await m.executeGithubRelease(makeInput(),
        syntheticAdapter({ changeBeforePreflight: true }));
      return r.result + ':' + r.phase + ':' + r.writes;
    }],
  ['draft snapshot validation omitted',
    'validateDraftSnapshot(draftSnapshot, expected, draftId, uploadedAsset);',
    ';',
    async m => {
      const r = await m.executeGithubRelease(makeInput(),
        syntheticAdapter({ badDraftBody: true }));
      return r.result + ':' + r.phase + ':' + r.writes;
    }],
  ['single-attempt claim guard omitted',
    'if (consumedAdapters.has(io)) {',
    'if (false) {',
    async m => {
      const adapter = syntheticAdapter({ concurrencyBarrier: true });
      const [a, b] = await Promise.all([
        m.executeGithubRelease(makeInput(), adapter),
        m.executeGithubRelease(makeInput(), adapter),
      ]);
      return [a.result, b.result].sort().join('|') + ':' + adapter.calls.createDraft;
    }],
];
let mutantsKilled = 0;
const survivors = [];
for (let index = 0; index < mutants.length; index++) {
  const [name, from, to, probe] = mutants[index];
  assert.equal(policySource.split(from).length, 2, 'mutation anchor count: ' + name);
  assert.equal(checkoutText(policySource.replaceAll('\n','\r\n')).split(from).length,2,'CRLF mutation anchor count: '+name);
  const mutated = policySource.replace(from, () => to);
  const file = join(mutationDirectory, `policy-mutant-${index}.mjs`);
  writeFileSync(file, mutated);
  const module = await import(pathToFileURL(file).href);
  const originalOutcome = await probe(policy);
  const mutatedOutcome = await probe(module);
  if (originalOutcome !== mutatedOutcome) {
    mutantsKilled++;
  } else {
    survivors.push(`${name} (same outcome ${originalOutcome})`);
  }
}
rmSync(mutationDirectory, { recursive: true, force: true });
assert.deepEqual(survivors, [], 'surviving mutants: ' + survivors.join('; '));

console.log(JSON.stringify({
  scope: 'synthetic GitHub Release admission/idempotency/transaction policy; no network or live release',
  admissionWorlds: 1 << faults.length,
  acceptedWorlds,
  refusedWorlds,
  falsePositives,
  falseNegatives,
  positiveControls: 3,
  negativeControls,
  transactionCases,
  mutantsTotal: mutants.length,
  mutantsKilled,
  survivingMutants: survivors.length,
  metadataOracle: exactMetadataMatches(metadata, oracle),
}, null, 2));

function exactMetadataMatches(actual, expected) {
  return Object.keys(expected).every(key => actual[key] === expected[key]);
}
