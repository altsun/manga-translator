import { createHash } from 'node:crypto';
import { verifyCiReceipt } from './release-preflight.mjs';

// This module inspects synthetic evidence only. It cannot publish or grant
// authority. The caller must supply trusted, independently sourced observations.
const repositoryId = 1469579118;
const environment = 'offline-artifact-fixture';
const intent = 'inspect-forward-release-artifact';
const maxFiles = 128;
const maxFile = 8 * 1024 * 1024;
const maxTotal = 32 * 1024 * 1024;
const observationWindow = 120_000;
const approvalWindow = 600_000;
const sha1 = x => typeof x === 'string' && /^[0-9a-f]{40}$/u.test(x) && !/^0+$/u.test(x);
const sha256 = x => typeof x === 'string' && /^[0-9a-f]{64}$/u.test(x);
const positiveId = x => Number.isSafeInteger(x) && x > 0;
const label = x => typeof x === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/u.test(x);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const failUnless = (ok, reason) => { if (!ok) throw new Error(reason); };

function allowedPath(path) {
  if (path === 'index.html' || path === '_headers') return true;
  if (typeof path !== 'string' || !/^(?:src|vendor)\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}$/u.test(path)) return false;
  const name = path.slice(path.indexOf('/') + 1);
  return !name.endsWith('.') && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/iu.test(name);
}

function inventory(paths) {
  failUnless(Array.isArray(paths) && paths.length >= 2 && paths.length <= maxFiles, 'Invalid expected artifact inventory');
  const exact = new Set(), folded = new Set();
  for (const p of paths) {
    failUnless(allowedPath(p) && !folded.has(p.toLowerCase()), 'Malformed or duplicate expected artifact path');
    exact.add(p);
    folded.add(p.toLowerCase());
  }
  failUnless(exact.has('index.html') && exact.has('_headers'), 'Missing static entry assets from expected inventory');
  return exact;
}

// Only already materialized regular-file blobs. No archive decoding, symlink
// traversal or filesystem I/O; adapters are responsible for trustworthy types.
export function fingerprintStaticArtifact(entries, expectedPaths) {
  const remaining = inventory(expectedPaths);
  failUnless(Array.isArray(entries) && entries.length === remaining.size, 'Unexpected artifact file count');
  const rows = [];
  let total = 0;
  for (const entry of entries) {
    const path = entry?.path;
    failUnless(allowedPath(path) && remaining.delete(path), 'Unexpected, duplicate or malformed artifact path');
    const bytes = entry.bytes;
    failUnless(entry.kind === 'regular-file' && Buffer.isBuffer(bytes) &&
      !(bytes.buffer instanceof SharedArrayBuffer), 'Artifact entry must be a regular file snapshot');
    const size = bytes.length;
    total += size;
    failUnless(size <= maxFile && total <= maxTotal, 'Artifact exceeds byte limits');
    rows.push([path, size, bytes]);
  }
  failUnless(remaining.size === 0, 'Artifact files are missing');
  rows.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const payload = createHash('sha256').update('manga-static-artifact-payload-v1\n');
  const manifest = rows.map(([path, size, bytes]) => {
    payload.update(`${path.length}:${path}:${size}:`, 'ascii').update(bytes);
    return [path, size, hash(bytes)];
  });
  const digest = payload.digest('hex');
  const manifestDigest = hash('manga-static-artifact-manifest-v1\n' + JSON.stringify(manifest) + '\n');
  return { digest, manifestDigest, fileCount: rows.length, byteCount: total };
}

const ciKeys = ['runId', 'attempt', 'jobId'];
const sameCi = (a, b) => ciKeys.every(key => positiveId(a?.[key]) && a[key] === b?.[key]);
const good = row => row?.status === 'completed' && row.conclusion === 'success';

function latestWindowsRun(list, candidate) {
  const rows = list?.workflow_runs;
  failUnless(Array.isArray(rows) && rows.length > 0 && rows.length <= 100 && list.total_count === rows.length,
    'Incomplete Windows CI listing');
  const ids = new Set(), numbers = new Set();
  let latest;
  for (const row of rows) {
    failUnless(positiveId(row?.id) && positiveId(row.run_number) && positiveId(row.run_attempt) &&
      row.repository?.id === repositoryId && row.head_repository?.id === repositoryId &&
      row.workflow_id === 465186990 && row.path === '.github/workflows/windows-ci.yml' &&
      row.event === 'push' && row.head_branch === 'fork-main' && row.head_sha === candidate &&
      !ids.has(row.id) && !numbers.has(row.run_number), 'Wrong or duplicate Windows CI run scope');
    ids.add(row.id);
    numbers.add(row.run_number);
    if (!latest || latest.run_number < row.run_number) latest = row;
  }
  failUnless(good(latest), 'Latest Windows CI attempt did not complete successfully');
  return latest;
}

export function verifyWindowsCi(candidate, receipt) {
  failUnless(receipt?.branch?.name === 'fork-main' && receipt.branch.commit?.sha === candidate,
    'Wrong Windows CI branch head');
  const run = latestWindowsRun(receipt.runsBeforeJobs, candidate);
  const jobs = receipt.attemptJobs?.jobs;
  failUnless(Array.isArray(jobs) && jobs.length === 1 && receipt.attemptJobs.total_count === 1,
    'Expected exactly one Windows CI job');
  const [job] = jobs;
  failUnless(positiveId(job?.id) && job.run_id === run.id && job.run_attempt === run.run_attempt &&
    job.head_sha === candidate && job.name === 'Windows unit, verification, and static build' && good(job),
    'Failed or mismatched Windows CI job');
  const after = latestWindowsRun(receipt.runsAfterJobs, candidate);
  failUnless(after.id === run.id && after.run_number === run.run_number && after.run_attempt === run.run_attempt,
    'Windows CI changed while observing the job');
  return { runId: run.id, attempt: run.run_attempt, jobId: job.id };
}


export function verifyFixtureArtifactReceipt({ source, entries, proof, approval, before, after, rollback, now } = {}) {
  failUnless(source?.repositoryId === repositoryId && sha1(source.sha) && sha1(source.tree), 'Expected exact source repository, commit and tree');
  failUnless(approval?.environment === environment && approval.intent === intent, 'Only forward offline evidence is in scope; rollback and deployment are not');
  failUnless(label(approval.id) && approval.repositoryId === repositoryId && approval.sourceSha === source.sha &&
    approval.sourceTree === source.tree && sha1(approval.baselineSha) && approval.baselineSha !== source.sha &&
    source.baselineSha === approval.baselineSha && source.relation === 'strict-descendant-fixture' &&
    positiveId(approval.revision) && sha256(approval.digest) && sha256(approval.manifestDigest) &&
    sha1(approval.baselineTree) && sha256(approval.rollbackDigest) && sha256(approval.rollbackManifestDigest), 'Approval is not bound to exact source and baseline');

  const measured = fingerprintStaticArtifact(entries, source.expectedPaths);
  failUnless(measured.digest === approval.digest && measured.manifestDigest === approval.manifestDigest,
    'Artifact bytes or independent file manifest do not match approval digest');
  failUnless(proof?.kind === 'synthetic-trusted-verifier-result-v1' && proof.verdict === 'verified-fixture' &&
    proof.repositoryId === repositoryId && proof.sourceSha === source.sha && proof.sourceTree === source.tree &&
    proof.checkoutSha === source.sha && proof.checkoutTree === source.tree &&
    proof.digest === measured.digest && proof.manifestDigest === measured.manifestDigest,
    'Fixture provenance is absent or does not match source, checkout and artifact');
  failUnless(rollback?.kind === 'synthetic-rollback-file-receipt-v1' && rollback.verdict === 'verified-fixture' &&
    rollback.sourceSha === approval.baselineSha && rollback.sourceTree === approval.baselineTree &&
    positiveId(rollback.availableUntil) && rollback.availableUntil >= approval.expiresAt,
    'Missing, expired or mismatched rollback fixture evidence');
  const fallback = fingerprintStaticArtifact(rollback.entries, rollback.expectedPaths);
  failUnless(fallback.digest === approval.rollbackDigest && fallback.manifestDigest === approval.rollbackManifestDigest,
    'Rollback fixture bytes or manifest do not match approval');
  failUnless(fallback.digest !== measured.digest, 'Forward and rollback fixture bytes must be distinct');

  failUnless([now, approval.approvedAt, approval.expiresAt, proof.verifiedAt, before?.observedAt, after?.observedAt]
    .every(positiveId) && proof.verifiedAt <= before.observedAt && before.observedAt < approval.approvedAt &&
    approval.approvedAt < after.observedAt && after.observedAt <= now && now < approval.expiresAt &&
    now - proof.verifiedAt <= observationWindow && approval.expiresAt - approval.approvedAt <= approvalWindow,
  'Stale, future or unordered fixture evidence');

  for (const observation of [before, after]) {
    failUnless(observation.repositoryId === repositoryId && observation.environment === environment &&
      observation.intent === intent && observation.revision === approval.revision &&
      observation.baselineSha === approval.baselineSha && observation.approvalId === approval.id,
    'Fixture authorization state changed or does not match approval');
    failUnless(observation.approvalState === 'unused', 'Fixture approval replay or unknown approval state');
    failUnless([observation.ci, observation.windowsCi].every(receipt =>
      receipt?.branch?.repositoryId === repositoryId && receipt.branch.treeSha === source.tree),
    'CI branch provenance is not source-bound');
    const ci = verifyCiReceipt(source.sha, observation.ci);
    const windows = verifyWindowsCi(source.sha, observation.windowsCi);
    failUnless(ci.runId !== windows.runId, 'Ubuntu and Windows must have distinct run IDs');
    failUnless(ci.jobId !== windows.jobId, 'Ubuntu and Windows must have distinct job IDs');
    failUnless(sameCi(ci, approval.ci?.ubuntu) && sameCi(ci, proof.ci?.ubuntu) &&
      sameCi(windows, approval.ci?.windows) && sameCi(windows, proof.ci?.windows),
    'CI attempt does not match approval and fixture provenance');
  }
  return { result: 'verified-fixture-snapshot-only', repositoryId, environment, intent,
    sourceSha: source.sha, sourceTree: source.tree, approvalId: approval.id,
    digest: measured.digest, manifestDigest: measured.manifestDigest, fileCount: measured.fileCount, byteCount: measured.byteCount };
}
