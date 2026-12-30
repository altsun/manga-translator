// Pure GitHub Release admission, idempotency and single-publication policy.
// This module performs no network, filesystem, Git or provider operation.
// Every public entry point fails closed with a fixed code. Callers must supply
// independently observed, already-normalized evidence.
import { createHash } from 'node:crypto';

export const REPOSITORY_ID = 1469579118;
export const REPOSITORY_FULL_NAME = 'altsun/manga-translator';
export const BRANCH = 'fork-main';
export const BRANCH_REF = 'refs/heads/fork-main';
export const RELEASE_WORKFLOW = '.github/workflows/release-attestation.yml';
export const RELEASE_WORKFLOW_NAME = 'Release artifact provenance (automatic candidate)';
export const SOURCE_ARTIFACT_NAME = 'release-attestation-subject';
export const SUBJECT_NAME = 'manga-static.tar';
export const MAX_ARTIFACT_BYTES = 34 * 1024 * 1024;
export const OIDC_ISSUER = 'https://token.actions.githubusercontent.com';
export const PREDICATE_TYPE = 'https://slsa.dev/provenance/v1';

export class PolicyError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PolicyError';
    this.code = code;
  }
}

const SHA1 = /^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u;
const SHA256 = /^[a-f0-9]{64}(?![\s\S])/u;
const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?![\s\S])/u;
const POSITIVE_ID = x => Number.isSafeInteger(x) && x > 0;
const plain = x => !!x && typeof x === 'object' && !Array.isArray(x) &&
  (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = (code, message) => { throw new PolicyError(code, message); };
const need = (condition, code, message) => { if (!condition) fail(code, message); };
const validCi = receipt => plain(receipt) && POSITIVE_ID(receipt.runId) &&
  receipt.attempt === 1 && POSITIVE_ID(receipt.jobId);

function validateRepository(input) {
  const repo = input?.repository;
  need(plain(repo) && repo.id === REPOSITORY_ID &&
    repo.fullName === REPOSITORY_FULL_NAME && repo.private === false,
  'REPOSITORY_IDENTITY', 'Wrong repository identity');
}

function validateSource(input) {
  const source = input?.source;
  need(plain(source) && typeof source.sha === 'string' && SHA1.test(source.sha) &&
    typeof source.tree === 'string' && SHA1.test(source.tree) && source.sha !== source.tree,
  'SOURCE_IDENTITY', 'Invalid source commit or tree');
  need(source.ref === BRANCH_REF && source.branch === BRANCH && source.event === 'push' &&
    source.protected === true && source.attempt === 1,
  'SOURCE_EVENT', 'Wrong protected push source event');
  need(typeof source.version === 'string' && SEMVER.test(source.version),
    'SOURCE_VERSION', 'Invalid release version');
  need(source.subject === `chore(release): bump version to ${source.version}`,
    'SOURCE_SUBJECT', 'Release commit is not exact version-only intent');
  need(source.workflowPath === RELEASE_WORKFLOW,
    'SOURCE_WORKFLOW', 'Wrong reviewed release workflow');
}

function validateBaseline(input) {
  const baseline = input?.baseline;
  const source = input?.source;
  need(plain(baseline) && typeof baseline.sha === 'string' && SHA1.test(baseline.sha) &&
    typeof baseline.version === 'string' && SEMVER.test(baseline.version),
  'BASELINE_IDENTITY', 'Invalid baseline identity');
  need(baseline.sha !== source.sha && baseline.version !== source.version,
    'BASELINE_IDENTITY', 'Baseline must precede the release allocation');
}

function validateQualification(input) {
  const q = input?.qualification;
  const { source, baseline } = input;
  need(plain(q) && q.result === 'qualified-version-and-ci-observation-only' &&
    q.sourceSha === source.sha && q.sourceTree === source.tree &&
    q.version === source.version && q.baselineSha === baseline.sha &&
    q.baselineVersion === baseline.version &&
    q.signingApproved === false && q.publicationApproved === false,
  'QUALIFICATION_IDENTITY', 'Version ledger qualification does not match source');
  need(validCi(q.ubuntu) && validCi(q.windows) &&
    q.ubuntu.runId !== q.windows.runId && q.ubuntu.jobId !== q.windows.jobId,
  'CI_IDENTITY', 'Missing or colliding exact dual CI evidence');
  const recheck = input.ciRecheck;
  need(plain(recheck) && recheck.result === 'signer-ci-observation-only' &&
    recheck.signingApproved === false && recheck.publicationApproved === false,
  'CI_IDENTITY', 'Independent CI recheck evidence is absent');
}

function validateOriginalRun(input) {
  const run = input?.originalRun;
  const { source } = input;
  need(plain(run) && POSITIVE_ID(run.id) && run.attempt === 1 &&
    POSITIVE_ID(run.workflowId) && run.workflowPath === RELEASE_WORKFLOW &&
    run.event === 'push' && run.headBranch === BRANCH && run.headSha === source.sha &&
    run.repositoryId === REPOSITORY_ID && run.headRepositoryId === REPOSITORY_ID &&
    run.status === 'completed' && run.conclusion === 'success',
  'ORIGINAL_RUN_IDENTITY', 'Original protected release run is not exact and successful');
  need(POSITIVE_ID(run.buildJobId) && POSITIVE_ID(run.signerJobId) &&
    POSITIVE_ID(run.publishJobId) &&
    new Set([run.buildJobId, run.signerJobId, run.publishJobId]).size === 3,
  'ORIGINAL_RUN_JOBS', 'Missing or duplicate original release jobs');
  need(POSITIVE_ID(run.artifactId) && run.artifactName === SOURCE_ARTIFACT_NAME &&
    typeof run.transportSha === 'string' && SHA256.test(run.transportSha) &&
    POSITIVE_ID(run.artifactSize) && run.artifactSize <= MAX_ARTIFACT_BYTES,
  'ORIGINAL_RUN_ARTIFACT', 'Original attested artifact metadata is invalid');
}

function validateArtifact(input) {
  const artifact = input?.artifact;
  const { source, originalRun } = input;
  need(plain(artifact) && artifact.sourceSha === source.sha &&
    artifact.sourceTree === source.tree && artifact.version === source.version &&
    artifact.runId === originalRun.id && artifact.attempt === 1 &&
    artifact.artifactId === originalRun.artifactId &&
    artifact.transportSha === originalRun.transportSha &&
    typeof artifact.subjectSha === 'string' && SHA256.test(artifact.subjectSha) &&
    POSITIVE_ID(artifact.subjectSize) && artifact.subjectSize <= MAX_ARTIFACT_BYTES &&
    Number.isInteger(artifact.memberCount) && artifact.memberCount >= 4 &&
    artifact.memberCount <= 128 &&
    artifact.canonicalTarVerified === true && artifact.sourceInventoryVerified === true &&
    Buffer.isBuffer(artifact.subjectBytes) &&
    !(artifact.subjectBytes.buffer instanceof SharedArrayBuffer),
  'ARTIFACT_IDENTITY', 'Attested artifact identity does not match exact source/run');
  need(artifact.subjectBytes.length === artifact.subjectSize &&
    sha256(artifact.subjectBytes) === artifact.subjectSha,
  'ARTIFACT_DIGEST', 'Exact subject bytes do not match the attested digest');
  need(artifact.observedSignerJobId === originalRun.signerJobId,
    'OBSERVED_SIGNER_JOB_IDENTITY', 'REST signer job correlation differs from independent observation');
  const a = artifact.attestation;
  need(plain(a) && a.verified === true && a.verifier === 'gh-attestation-verify-v1' &&
    a.runId === originalRun.id && a.attempt === 1 &&
    a.repositoryId === REPOSITORY_ID && a.sourceSha === source.sha &&
    a.sourceTree === source.tree && a.subjectSha === artifact.subjectSha &&
    a.signerWorkflow === RELEASE_WORKFLOW && a.signerDigest === source.sha &&
    a.sourceRef === BRANCH_REF && a.githubHosted === true &&
    a.issuer === OIDC_ISSUER && a.predicateType === PREDICATE_TYPE &&
    a.subjectName === SUBJECT_NAME && !Object.hasOwn(a, 'signerJobId') &&
    !Object.hasOwn(a, 'observedSignerJobId'),
  'ATTESTATION_IDENTITY', 'Attestation does not bind exact source, run and subject');
}

export function expectedReleaseMetadata(input) {
  validateRepository(input);
  validateSource(input);
  validateBaseline(input);
  validateQualification(input);
  validateOriginalRun(input);
  validateArtifact(input);
  const { source, baseline, qualification, originalRun, artifact } = input;
  const version = source.version;
  const tag = `v${version}`;
  const name = `Manga Translator ${version}`;
  const body = [
    `Manga Translator ${version}`,
    '',
    `Version: ${version}`,
    `Release commit SHA: ${source.sha}`,
    `Source tree SHA: ${source.tree}`,
    `Ubuntu CI: run ${qualification.ubuntu.runId}, attempt ${qualification.ubuntu.attempt}, job ${qualification.ubuntu.jobId}`,
    `Windows CI: run ${qualification.windows.runId}, attempt ${qualification.windows.attempt}, job ${qualification.windows.jobId}`,
    `Release workflow run: ${originalRun.id}, attempt 1`,
    `Build job: ${originalRun.buildJobId}`,
    `Attest job: ${originalRun.signerJobId}`,
    `Attested artifact ID: ${artifact.artifactId}`,
    `Artifact transport SHA-256: ${artifact.transportSha}`,
    `Attested subject SHA-256: ${artifact.subjectSha}`,
    `Attested subject: ${SUBJECT_NAME} (${artifact.subjectSize} bytes)`,
    `Baseline commit SHA: ${baseline.sha}`,
    `Baseline version: ${baseline.version}`,
    '',
  ].join('\n');
  return Object.freeze({
    repositoryId: REPOSITORY_ID,
    repositoryFullName: REPOSITORY_FULL_NAME,
    sourceSha: source.sha,
    sourceTree: source.tree,
    version,
    tag,
    name,
    body,
    assetName: SUBJECT_NAME,
    assetDigest: `sha256:${artifact.subjectSha}`,
    subjectSha: artifact.subjectSha,
    subjectSize: artifact.subjectSize,
    transportSha: artifact.transportSha,
    artifactId: artifact.artifactId,
    runId: originalRun.id,
    ubuntu: { ...qualification.ubuntu },
    windows: { ...qualification.windows },
    baselineSha: baseline.sha,
    baselineVersion: baseline.version,
    subjectBytes: artifact.subjectBytes,
  });
}

export const validateReleaseInput = expectedReleaseMetadata;

function validateTag(tagRecord, expected) {
  need(plain(tagRecord) && typeof tagRecord.exists === 'boolean',
    'RELEASE_TAG_IDENTITY', 'Malformed tag observation');
  if (!tagRecord.exists) return false;
  need(tagRecord.ref === `refs/tags/${expected.tag}` &&
    tagRecord.objectType === 'commit' && tagRecord.objectSha === expected.sourceSha,
  'RELEASE_TAG_IDENTITY', 'Existing tag does not point to exact release commit');
  return true;
}

function validateNormalizedAsset(asset, expected, { requireBytes }) {
  need(plain(asset) && POSITIVE_ID(asset.id) && asset.name === expected.assetName &&
    asset.size === expected.subjectSize && asset.digest === expected.assetDigest &&
    asset.state === 'uploaded',
  'RELEASE_ASSET_IDENTITY', 'Release asset metadata does not match exact subject');
  if (requireBytes) {
    need(asset.bytesVerified === true && asset.bytesSha256 === expected.subjectSha &&
      asset.bytesSize === expected.subjectSize,
    'RELEASE_ASSET_BYTES', 'Release asset bytes were not verified as the exact subject');
  }
  return asset;
}

function validateFullRelease(record, expected, { draft, requireBytes, id }) {
  need(plain(record) && POSITIVE_ID(record.id) &&
    (id === undefined || record.id === id) &&
    record.tagName === expected.tag && record.targetCommitish === expected.sourceSha &&
    record.name === expected.name && record.body === expected.body &&
    record.draft === draft && record.prerelease === false &&
    Array.isArray(record.assets) && record.assets.length === 1,
  'RELEASE_RECORD_IDENTITY', 'Release metadata does not match exact deterministic release');
  return validateNormalizedAsset(record.assets[0], expected, { requireBytes });
}

export function validateCreatedDraft(record, expected) {
  need(plain(record) && POSITIVE_ID(record.id) &&
    record.tagName === expected.tag && record.targetCommitish === expected.sourceSha &&
    record.name === expected.name && record.body === expected.body &&
    record.draft === true && record.prerelease === false &&
    Array.isArray(record.assets) && record.assets.length === 0,
  'RELEASE_RECORD_IDENTITY', 'Draft release metadata does not match exact deterministic release');
  return record.id;
}

export function validateUploadedAsset(asset, expected, expectedAssetId) {
  const valid = validateNormalizedAsset(asset, expected, { requireBytes: false });
  need(expectedAssetId === undefined || valid.id === expectedAssetId,
    'RELEASE_ASSET_IDENTITY', 'Uploaded asset identity changed');
  return valid;
}

export function validateDraftSnapshot(snapshot, expected, draftId, uploadedAsset) {
  need(plain(snapshot) && snapshot.tagExists === false &&
    plain(snapshot.release) && snapshot.release.id === draftId &&
    snapshot.release.tagName === expected.tag &&
    snapshot.release.targetCommitish === expected.sourceSha &&
    snapshot.release.name === expected.name && snapshot.release.body === expected.body &&
    snapshot.release.draft === true && snapshot.release.prerelease === false &&
    Array.isArray(snapshot.release.assets) && snapshot.release.assets.length === 1,
  'RELEASE_DRAFT_IDENTITY', 'Draft release metadata changed before publication');
  const asset = validateNormalizedAsset(snapshot.release.assets[0], expected, { requireBytes: false });
  need(asset.id === uploadedAsset.id, 'RELEASE_DRAFT_IDENTITY', 'Draft asset identity changed');
  return true;
}

export function validatePublishedResponse(record, expected, releaseId, uploadedAsset) {
  const asset = validateFullRelease(record, expected, {
    draft: false, requireBytes: false, id: releaseId,
  });
  need(asset.id === uploadedAsset.id, 'RELEASE_PUBLISHED_IDENTITY', 'Published asset identity changed');
  return true;
}

export function classifyReleaseState(state, expected) {
  need(plain(state) && state.complete === true &&
    Array.isArray(state.matchingReleases),
  'RELEASE_CENSUS_INCOMPLETE', 'Complete bounded release census is required');
  const ids = new Set();
  for (const row of state.matchingReleases) {
    need(plain(row) && POSITIVE_ID(row.id) && row.tagName === expected.tag &&
      typeof row.draft === 'boolean',
    'RELEASE_CENSUS_IDENTITY', 'Malformed release census row');
    need(!ids.has(row.id), 'RELEASE_CENSUS_IDENTITY', 'Duplicate release id in census');
    ids.add(row.id);
  }
  need(ids.size <= 1, 'RELEASE_CENSUS_IDENTITY', 'Multiple releases claim the exact tag');
  const tagExists = validateTag(state.tag, expected);
  const hasRelease = state.release !== null && state.release !== undefined;
  if (hasRelease) {
    validateFullRelease(state.release, expected, { draft: false, requireBytes: true });
  }
  if (!tagExists && !hasRelease && ids.size === 0) {
    return Object.freeze({ kind: 'absent' });
  }
  if (!tagExists || !hasRelease || state.release.draft !== false || ids.size !== 1 ||
      !ids.has(state.release.id)) {
    fail('RELEASE_STATE_AMBIGUOUS', 'Tag, release and complete census are not reconciled');
  }
  return Object.freeze({ kind: 'already-published', releaseId: state.release.id });
}

export function validatePublishedFinalState(state, expected, releaseId) {
  const classified = classifyReleaseState(state, expected);
  need(classified.kind === 'already-published' && classified.releaseId === releaseId,
    'RELEASE_FINAL_STATE', 'Final observed release does not match published identity');
  return classified;
}

const consumedAdapters = new WeakSet();
const requiredMethods = ['observe', 'createDraft', 'uploadAsset', 'observeDraft', 'publish'];

function validateAdapter(io) {
  need(plain(io) && requiredMethods.every(name => typeof io[name] === 'function'),
    'ADAPTER_IDENTITY', 'Release adapter boundary is incomplete');
}

export function safeReason(error) {
  return error instanceof PolicyError && /^[A-Z][A-Z0-9_]{2,63}$/u.test(error.code)
    ? error.code : 'INTERNAL';
}

function hold(phase, error, writes) {
  return Object.freeze({
    result: 'hold',
    phase,
    reason: safeReason(error),
    attempts: writes.length > 0 ? 1 : 0,
    writes: writes.length,
    writeSequence: Object.freeze([...writes]),
  });
}

// One-shot transaction boundary. Existing exact releases are verified and
// returned without any write. Additional publication, retry, delete or
// rollback are intentionally absent.
export async function executeGithubRelease(input, io) {
  const expected = validateReleaseInput(input);
  validateAdapter(io);
  let initial;
  try {
    initial = await io.observe(expected);
  } catch (error) {
    return hold('OBSERVE_INITIAL', error, []);
  }
  let classified;
  try {
    classified = classifyReleaseState(initial, expected);
  } catch (error) {
    return hold('CLASSIFY_INITIAL', error, []);
  }
  if (classified.kind === 'already-published') {
    let rechecked;
    try {
      rechecked = classifyReleaseState(await io.observe(expected), expected);
    } catch (error) {
      return hold('VERIFY_EXISTING', error, []);
    }
    if (rechecked.kind !== 'already-published' || rechecked.releaseId !== classified.releaseId) {
      return hold('VERIFY_EXISTING', new PolicyError('RELEASE_STATE_CHANGED',
        'Existing release changed while verifying idempotency'), []);
    }
    return Object.freeze({
      result: 'already-published-verified',
      attempts: 0,
      writes: 0,
      writeSequence: Object.freeze([]),
      releaseId: classified.releaseId,
      tag: expected.tag,
      sourceSha: expected.sourceSha,
      version: expected.version,
      subjectSha: expected.subjectSha,
    });
  }
  if (consumedAdapters.has(io)) {
    return hold('TRANSACTION_CLAIM', new PolicyError('TRANSACTION_CONSUMED',
      'Release adapter attempt already consumed'), []);
  }
  consumedAdapters.add(io);
  const writes = [];
  let preflight;
  try {
    preflight = classifyReleaseState(await io.observe(expected), expected);
  } catch (error) {
    return hold('PREFLIGHT', error, writes);
  }
  if (preflight.kind !== 'absent') {
    return hold('PREFLIGHT', new PolicyError('RELEASE_STATE_CHANGED',
      'Release state changed before first write'), writes);
  }
  let draftRecord;
  try {
    writes.push('createDraft');
    draftRecord = await io.createDraft(expected);
  } catch (error) {
    return hold('CREATE_DRAFT', error, writes);
  }
  let draftId;
  try {
    draftId = validateCreatedDraft(draftRecord, expected);
  } catch (error) {
    return hold('VERIFY_DRAFT', error, writes);
  }
  let uploadedAsset;
  try {
    writes.push('uploadAsset');
    uploadedAsset = validateUploadedAsset(await io.uploadAsset(draftId, expected),
      expected);
  } catch (error) {
    return hold('UPLOAD_ASSET', error, writes);
  }
  let draftSnapshot;
  try {
    draftSnapshot = await io.observeDraft(draftId, expected);
    validateDraftSnapshot(draftSnapshot, expected, draftId, uploadedAsset);
  } catch (error) {
    return hold('OBSERVE_DRAFT', error, writes);
  }
  let publishedRecord;
  try {
    writes.push('publish');
    publishedRecord = await io.publish(draftId);
  } catch (error) {
    return hold('PUBLISH', error, writes);
  }
  try {
    validatePublishedResponse(publishedRecord, expected, draftId, uploadedAsset);
  } catch (error) {
    return hold('VERIFY_PUBLISH', error, writes);
  }
  try {
    validatePublishedFinalState(await io.observe(expected), expected, draftId);
  } catch (error) {
    return hold('VERIFY_PUBLISHED', error, writes);
  }
  return Object.freeze({
    result: 'published-verified',
    attempts: 1,
    writes: writes.length,
    writeSequence: Object.freeze([...writes]),
    releaseId: draftId,
    tag: expected.tag,
    sourceSha: expected.sourceSha,
    version: expected.version,
    subjectSha: expected.subjectSha,
  });
}

export function validateUploadInput(releaseId, expected, bytes) {
  need(POSITIVE_ID(releaseId) && plain(expected) &&
    typeof expected.assetName === 'string' && typeof expected.assetDigest === 'string' &&
    POSITIVE_ID(expected.subjectSize) && Buffer.isBuffer(bytes) &&
    bytes.length === expected.subjectSize && bytes.length <= MAX_ARTIFACT_BYTES,
  'UPLOAD_INPUT_IDENTITY', 'Exact upload input is invalid');
  return true;
}
