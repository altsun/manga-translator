// Read-only projection of independently fetched GitHub observations. This does
// not authenticate supplied JSON or grant signing/publication authority.
import { verifyCiReceipt } from '../../scripts/release-preflight.mjs';
import { verifyWindowsCi } from '../../scripts/release-artifact-receipt.mjs';
const repositoryId = 1469579118;
const lanes = Object.freeze({452272213: '.github/workflows/ci.yml', 465186990: '.github/workflows/windows-ci.yml'});
const ok = (v, message) => { if (!v) throw new Error(message); };
const oid = v => typeof v === 'string' && /^(?!0{40}$)[a-f0-9]{40}$/.test(v);
const id = v => Number.isSafeInteger(v) && v > 0;

function scopedList(observation, source) {
  const rows = observation?.runs?.workflow_runs;
  ok(observation?.branch?.name === 'fork-main' && observation.branch.protected === true &&
     observation.branch.commit?.sha === source.sha && observation.branch.commit?.tree === source.tree,
     'Wrong, stale or unprotected observed branch');
  ok(Array.isArray(rows) && rows.length > 0 && rows.length <= 100 &&
     observation.runs.total_count === rows.length, 'Incomplete run listing');
  const ids = new Set();
  for (const row of rows) {
    ok(id(row?.id) && id(row.workflow_id) && row.repository?.id === repositoryId &&
       row.head_repository?.id === repositoryId && row.head_sha === source.sha &&
       row.head_branch === 'fork-main' && row.event === 'push' && !ids.has(row.id), 'Wrong or duplicate run scope');
    ids.add(row.id);
    if (Object.hasOwn(lanes,row.workflow_id)) ok(row.path === lanes[row.workflow_id], 'Workflow path mismatch');
    else ok(!Object.values(lanes).includes(row.path), 'Required workflow path under wrong identity');
  }
  return rows;
}

export function inspectCiObservation(receipt) {
  const { source, before, after, jobs } = receipt ?? {};
  ok(receipt?.repoId === repositoryId && oid(source?.sha) && oid(source?.tree) &&
     typeof source?.subject === 'string', 'Expected exact source identity');
  const lists = [scopedList(before,source),scopedList(after,source)];
  ok(jobs && Object.keys(jobs).sort().join(',') === Object.keys(lanes).sort().join(','), 'Missing or unexpected job lane');
  function project(workflowId) {
    const scoped = lists.map(rows => rows.filter(row => row.workflow_id === workflowId));
    const envelope = rows => ({total_count:rows.length,workflow_runs:rows});
    return {branch:before.branch,runsBeforeJobs:envelope(scoped[0]),runsAfterJobs:envelope(scoped[1]),
      attemptJobs:jobs[workflowId]};
  }
  const ubuntu = verifyCiReceipt(source.sha,project(452272213));
  const windows = verifyWindowsCi(source.sha,project(465186990));
  ok(ubuntu.runId !== windows.runId && ubuntu.jobId !== windows.jobId,'CI identities collide');
  // Subject shape is one negative signal only; never treat it as candidate qualification.
  const releaseSubjectShape = !/[\r\n]/u.test(source.subject) && /^chore\(release\): bump version to (0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u.test(source.subject);
  return {result:'ci-observation-only',sourceSha:source.sha,sourceTree:source.tree,ubuntu,windows,
    releaseSubjectShape,releaseApproved:false,signingApproved:false,publicationApproved:false};
}
