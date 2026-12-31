// Final hosted publisher. It never builds, rebuilds, signs again, tags manually,
// deletes, updates an existing release or retries an uncertain write. It
// independently re-verifies the exact source, version ledger, dual push CI,
// original run/artifact metadata and official attestation before a one-shot
// idempotent GitHub Releases transaction.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fixedGithubRead } from '../release-attestation-workflow/live-ci-read.mjs';
import {
  REPOSITORY_ID,
  RELEASE_WORKFLOW,
  SUBJECT_NAME,
  MAX_ARTIFACT_BYTES,
  OIDC_ISSUER,
  PREDICATE_TYPE,
  PolicyError,
  safeReason,
  validateReleaseInput,
  executeGithubRelease,
} from './policy.mjs';
import {
  sourceFromCheckout,
  validateHostedContext,
  prepareObservation,
  verifyHandoff,
  allowedBridgeEnvironment,
} from './hosted-lib.mjs';
import { resolveReceipt, localReceiptVerifier } from './receipt-adapter.mjs';
import { createGithubReleaseAdapter } from './github-release-adapter.mjs';

export const PINNED_GH_BINARY_SHA =
  '2b97bfda7384af0f6015b4dbe90e5179e85d875e0f074d83b29a38c62ac11bba';
const SHA256 = /^[a-f0-9]{64}(?![\s\S])/u;
const POSITIVE = /^[1-9][0-9]{0,15}$/u;
const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?![\s\S])/u;
const need = (condition, code, message) => {
  if (!condition) throw new PolicyError(code, message);
};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const plain = x => !!x && typeof x === 'object' && !Array.isArray(x);

export function exactDownloadFile(directory) {
  let info;
  try { info = lstatSync(directory); } catch {
    throw new PolicyError('DOWNLOAD_DIRECTORY', 'Missing exact artifact download directory');
  }
  need(info.isDirectory() && realpathSync(directory) === directory,
    'DOWNLOAD_DIRECTORY', 'Invalid artifact download directory');
  const names = readdirSync(directory);
  need(names.length === 1, 'DOWNLOAD_DIRECTORY', 'Expected exactly one retained transport ZIP');
  const path = join(directory, names[0]);
  const fileInfo = lstatSync(path);
  need(realpathSync(path) === path && fileInfo.isFile() &&
    fileInfo.size > 0 && fileInfo.size <= MAX_ARTIFACT_BYTES,
  'DOWNLOAD_TRANSPORT', 'Invalid retained transport file');
  const bytes = readFileSync(path);
  need(bytes.length === fileInfo.size, 'DOWNLOAD_TRANSPORT', 'Transport changed while read');
  return bytes;
}

export function buildReleaseInput(observation, receipt, subjectBytes) {
  need(plain(observation) && plain(observation.inputWithoutArtifact) &&
    plain(observation.observed) && plain(observation.source),
  'BRIDGE_RECEIPT_IDENTITY', 'Missing exact prepared observation');
  need(plain(receipt) && receipt.result === 'verified-attested-subject-v2' &&
    receipt.sourceSha === observation.source.sha &&
    receipt.sourceTree === observation.source.tree &&
    receipt.version === observation.version &&
    receipt.runId === observation.observed.runId && receipt.attempt === 1 &&
    receipt.repositoryId === REPOSITORY_ID &&
    receipt.transportSha === observation.observed.transportSha &&
    typeof receipt.subjectSha === 'string' && SHA256.test(receipt.subjectSha) &&
    Number.isSafeInteger(receipt.subjectSize) && receipt.subjectSize > 0 &&
    receipt.subjectSize <= MAX_ARTIFACT_BYTES &&
    Number.isInteger(receipt.memberCount) && receipt.memberCount >= 4 &&
    receipt.memberCount <= 128 &&
    receipt.canonicalTarVerified === true &&
    receipt.sourceInventoryVerified === true &&
    receipt.publicationApproved === false,
  'BRIDGE_RECEIPT_IDENTITY', 'Attested subject bridge receipt does not match exact source');
  need(Buffer.isBuffer(subjectBytes) &&
    !(subjectBytes.buffer instanceof SharedArrayBuffer) &&
    subjectBytes.length === receipt.subjectSize &&
    sha256(subjectBytes) === receipt.subjectSha,
  'BRIDGE_SUBJECT_DIGEST', 'Verified subject bytes do not match bridge digest');
  need(receipt.observedSignerJobId === observation.observed.signerJobId,
    'BRIDGE_OBSERVED_SIGNER_JOB_IDENTITY', 'REST signer job correlation differs from independent observation');
  const a = receipt.attestation;
  need(plain(a) && a.verified === true && a.verifier === 'gh-attestation-verify-v1' &&
    a.runId === observation.observed.runId && a.attempt === 1 &&
    a.repositoryId === REPOSITORY_ID && a.sourceSha === observation.source.sha &&
    a.sourceTree === observation.source.tree && a.subjectSha === receipt.subjectSha &&
    a.signerWorkflow === RELEASE_WORKFLOW &&
    a.signerDigest === observation.source.sha &&
    a.sourceRef === 'refs/heads/fork-main' && a.githubHosted === true &&
    a.issuer === OIDC_ISSUER && a.predicateType === PREDICATE_TYPE &&
    a.subjectName === SUBJECT_NAME && !Object.hasOwn(a, 'signerJobId') &&
    !Object.hasOwn(a, 'observedSignerJobId'),
  'BRIDGE_ATTESTATION_IDENTITY', 'Bridge attestation identity does not match original run');
  const artifact = {
    sourceSha: receipt.sourceSha,
    sourceTree: receipt.sourceTree,
    version: receipt.version,
    runId: receipt.runId,
    attempt: receipt.attempt,
    artifactId: observation.observed.artifactId,
    transportSha: receipt.transportSha,
    subjectSha: receipt.subjectSha,
    subjectSize: receipt.subjectSize,
    subjectBytes,
    memberCount: receipt.memberCount,
    canonicalTarVerified: true,
    sourceInventoryVerified: true,
    observedSignerJobId: receipt.observedSignerJobId,
    attestation: {
      verified: true,
      verifier: 'gh-attestation-verify-v1',
      runId: a.runId,
      attempt: a.attempt,
      repositoryId: a.repositoryId,
      sourceSha: a.sourceSha,
      sourceTree: a.sourceTree,
      subjectSha: a.subjectSha,
      signerWorkflow: a.signerWorkflow,
      signerDigest: a.signerDigest,
      sourceRef: a.sourceRef,
      githubHosted: a.githubHosted,
      issuer: a.issuer,
      predicateType: a.predicateType,
      subjectName: a.subjectName,
    },
  };
  return { ...observation.inputWithoutArtifact, artifact };
}

export function runSubjectBridge(env, root, observation, transportPath) {
  need(typeof env.RUNNER_TEMP === 'string' && env.RUNNER_TEMP &&
    typeof env.GITHUB_WORKSPACE === 'string' &&
    realpathSync(env.GITHUB_WORKSPACE) === realpathSync(root),
  'HOSTED_CONTEXT', 'Wrong hosted scratch or workspace');
  const scratch = mkdtempSync(join(env.RUNNER_TEMP, 'manga-github-release-verify-'));
  const home = mkdtempSync(join(tmpdir(), 'manga-github-release-bridge-'));
  try {
    const subjectPath = join(scratch, SUBJECT_NAME);
    const requestPath = join(scratch, 'verify-request.json');
    const request = {
      sourceSha: observation.source.sha,
      sourceTree: observation.source.tree,
      version: observation.version,
      runId: observation.observed.runId,
      observedSignerJobId: observation.observed.signerJobId,
      transportPath,
      transportSha: observation.observed.transportSha,
      subjectPath,
    };
    writeFileSync(requestPath, JSON.stringify(request), { flag: 'wx', mode: 0o600 });
    const script = join(root, 'verification/release-github-releases/verify-attested-subject.py');
    let stdout;
    try {
      stdout = execFileSync('python3', [
        '-B', script, '--request', requestPath, '--binary-sha', PINNED_GH_BINARY_SHA,
      ], {
        cwd: root,
        env: allowedBridgeEnvironment(env, home),
        encoding: 'utf8',
        timeout: 300000,
        maxBuffer: 2 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      throw new PolicyError('ATTESTED_SUBJECT_REFUSED',
        'Exact pinned attestation verification did not succeed');
    }
    let receipt;
    try { receipt = JSON.parse(stdout); } catch {
      throw new PolicyError('ATTESTED_SUBJECT_REFUSED', 'Malformed verified subject receipt');
    }
    const info = lstatSync(subjectPath);
    need(realpathSync(subjectPath) === subjectPath && info.isFile() &&
      info.size === receipt.subjectSize && info.size > 0 &&
      info.size <= MAX_ARTIFACT_BYTES,
    'BRIDGE_SUBJECT_DIGEST', 'Invalid verified subject file');
    const subjectBytes = readFileSync(subjectPath);
    return { receipt, subjectBytes };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
}

export async function prepareVerifiedReleaseInput(env = process.env, { root = process.cwd() } = {}) {
  validateHostedContext(env, 'publish');
  const source = sourceFromCheckout(env, { root });
  need(typeof env.HANDOFF_ARTIFACT_ID === 'string' &&
    POSITIVE.test(env.HANDOFF_ARTIFACT_ID) &&
    Number.isSafeInteger(Number(env.HANDOFF_ARTIFACT_ID)) &&
    typeof env.HANDOFF_TRANSPORT_SHA === 'string' &&
    SHA256.test(env.HANDOFF_TRANSPORT_SHA),
  'HANDOFF_IDENTITY', 'Invalid prepare/publish artifact handoff');
  const downloadDir = join(env.RUNNER_TEMP, 'release-github-release-download');
  const transportBytes = exactDownloadFile(downloadDir);
  const transportSha = sha256(transportBytes);
  need(transportSha === env.HANDOFF_TRANSPORT_SHA,
    'DOWNLOAD_TRANSPORT', 'Downloaded transport digest differs from handoff');
  const artifactId = Number(env.HANDOFF_ARTIFACT_ID);
  const get = fixedGithubRead(env.GITHUB_TOKEN);
  const served = env.MANGA_RELEASE_RECEIPT_ENABLED === 'true' ? await resolveReceipt(env,source,get,localReceiptVerifier(env,root)) : null;
  need(served && env.HANDOFF_RECEIPT_ID===String(served.receiptId) &&
    env.HANDOFF_RECEIPT_TRANSPORT_SHA===served.receiptTransportSha && env.HANDOFF_RECEIPT_SHA===served.receiptSha &&
    env.HANDOFF_ORIGINAL_SUBJECT_SHA===served.originalSubjectSha,
    'SERVED_BASELINE_UNVERIFIED', 'Missing or changed authenticated baseline receipt handoff');
  const observed = await prepareObservation({
    env,
    source,
    get, publicBaseline:served.baseline, observeRun:served.observeRun,
    role: 'publish',
    root,
    expectedArtifactId: artifactId,
    expectedTransportSha: transportSha,
  });
  need(observed.observed.artifactSize === transportBytes.length,
    'DOWNLOAD_TRANSPORT', 'Transport size differs from exact artifact metadata');
  verifyHandoff(env, observed);
  const transportPath = join(downloadDir, readdirSync(downloadDir)[0]);
  const { receipt, subjectBytes } = runSubjectBridge(env, root, observed, transportPath);
  need(receipt.subjectSha===served.originalSubjectSha,
    'SERVED_BASELINE_UNVERIFIED', 'Receipt original subject differs from independently verified TAR');
  const input = buildReleaseInput(observed, receipt, subjectBytes);
  validateReleaseInput(input);
  return { input, servedReceiptSha: served.receiptSha };
}

export async function runPublish(env = process.env, {
  root = process.cwd(),
  adapterFactory = createGithubReleaseAdapter,
} = {}) {
  const { input } = await prepareVerifiedReleaseInput(env, { root });
  // No exclusive-writer authority adapter exists in this staged phase.
  // Do not make even a read/write transaction until a separately reviewed
  // activation patch establishes the complete census/exclusive writer gate.
  throw new PolicyError('EXCLUSIVE_WRITER_UNVERIFIED', 'Staged receipt phase cannot publish');
  const adapter = adapterFactory({ token: env.GITHUB_TOKEN });
  const result = await executeGithubRelease(input, adapter);
  return result;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const result = await runPublish(process.env);
    console.log(JSON.stringify(result));
    if (result.result !== 'published-verified' &&
        result.result !== 'already-published-verified') {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(JSON.stringify({
      result: 'hold',
      phase: 'PUBLISH_ENTRY',
      reason: safeReason(error),
    }));
    process.exitCode = 1;
  }
}
