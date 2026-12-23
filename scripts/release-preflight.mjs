import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyReleaseCandidate } from './prepare-release.mjs';

const repositoryId = 1469579118;
const workflowId = 452272213;
const workflowPath = '.github/workflows/ci.yml';
const branchName = 'fork-main';
const jobName = 'Unit, verification, and static build';
const maxRows = 100;
const sha = /^[a-f0-9]{40}$/u;
const positiveId = x => Number.isSafeInteger(x) && x > 0;
const good = row => row?.status === 'completed' && row.conclusion === 'success';

const require = (ok, reason) => { if (!ok) throw new Error(reason); };

function completeRows(receipt, key) {
  const rows = receipt?.[key];
  require(Array.isArray(rows) && rows.length > 0 && rows.length <= maxRows &&
    receipt.total_count === rows.length, 'Missing or incomplete CI listing');
  return rows;
}

function latest(receipt, candidate) {
  const rows = completeRows(receipt, 'workflow_runs');
  const ids = new Set();
  const numbers = new Set();
  let result;
  for (const row of rows) {
    require(positiveId(row?.id) && positiveId(row.run_number) && positiveId(row.run_attempt) &&
      row.repository?.id === repositoryId && row.head_repository?.id === repositoryId &&
      row.workflow_id === workflowId && row.path === workflowPath &&
      row.event === 'push' && row.head_branch === branchName && row.head_sha === candidate,
    'Wrong or incomplete workflow run scope');
    require(!ids.has(row.id) && !numbers.has(row.run_number), 'Duplicate CI run identity');
    ids.add(row.id);
    numbers.add(row.run_number);
    if (!result || row.run_number > result.run_number) result = row;
  }
  require(good(result), 'Latest CI attempt did not complete successfully');
  return result;
}

// Receipt is supplied by a trusted read-only caller. This does not authenticate JSON.
export function verifyCiReceipt(candidate, receipt) {
  require(typeof candidate === 'string' && sha.test(candidate), 'Expected exact GitHub candidate SHA');
  require(receipt?.branch?.name === branchName && receipt.branch.commit?.sha === candidate,
    'Candidate must be the observed fork-main tip');
  const run = latest(receipt.runsBeforeJobs, candidate);
  const [job, ...extra] = completeRows(receipt.attemptJobs, 'jobs');
  require(!extra.length && positiveId(job?.id) && job.run_id === run.id &&
    job.run_attempt === run.run_attempt && job.head_sha === candidate &&
    job.name === jobName && good(job), 'Missing, failed, or mismatched build job');
  const after = latest(receipt.runsAfterJobs, candidate);
  require(after.id === run.id && after.run_number === run.run_number &&
    after.run_attempt === run.run_attempt, 'CI evidence changed while observing the job');
  return { runId: run.id, attempt: run.run_attempt, jobId: job.id };
}

function readReceipt(path) {
  // Open nonblocking where supported so a FIFO cannot stall the regular-file check.
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd);
    const max = 2 * 1024 * 1024;
    require(stat.isFile() && stat.size > 0 && stat.size <= max, 'Expected a bounded receipt file');
    const bytes = Buffer.alloc(stat.size + 1);
    let used = 0;
    while (used < bytes.length) {
      const count = readSync(fd, bytes, used, bytes.length - used, null);
      if (!count) break;
      used += count;
    }
    require(used === stat.size, 'Receipt file changed during read');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used)));
  } finally {
    closeSync(fd);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const [released, candidate, path, cutover, ...extra] = process.argv.slice(2);
    require(released && candidate && path && !extra.length,
      'Usage: node scripts/release-preflight.mjs RELEASED_SHA CANDIDATE_SHA RECEIPT_JSON [CUTOVER_SHA]');
    const ci = verifyCiReceipt(candidate, readReceipt(path));
    const root = process.cwd();
    const changes = execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false',
      '-C', root, 'status', '--porcelain=v1', '--untracked-files=all'], {
      encoding: 'utf8', timeout: 10_000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    });
    require(!changes, 'Release preflight requires a clean checkout');
    const plan = verifyReleaseCandidate(root, released, candidate, cutover);
    console.log(JSON.stringify({ result: 'verified-snapshot-only', candidate: plan.candidate,
      released: plan.released, version: plan.next, ci }, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
