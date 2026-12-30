// INACTIVE read-only provider observation. No approval mutation or lock.
// Fixed repository and endpoints; trust owner/environment expected IDs must
// be independently provisioned rather than sourced from the receipt itself.
const REPO_ID=1469579118;
const PATH='.github/workflows/release-github-release.yml';
const ENV='manga-release-github-releases';
const id=n=>Number.isSafeInteger(n)&&n>0;
const need=x=>{if(!x)throw Error('MAINTENANCE_APPROVAL_HOLD')};
const hash=(s,n)=>typeof s==='string'&&s.length===n&&new RegExp('^[a-f0-9]{'+n+'}$','u').test(s);
function runIdentity(run,x){
  need(run?.id===x.runId&&run.workflow_id===x.workflowId&&run.path===PATH&&
    run.run_attempt===1&&run.event==='workflow_run'&&run.status==='in_progress'&&
    run.head_sha===x.sourceSha&&run.head_branch==='fork-main'&&
    run.repository?.id===REPO_ID&&run.head_repository?.id===REPO_ID);
}
function jobsIdentity(res,x){
  need(res?.total_count===2&&Array.isArray(res.jobs)&&res.jobs.length===2);
  const prepare=res.jobs.filter(j=>j.name==='prepare'), publish=res.jobs.filter(j=>j.name==='publish');
  need(prepare.length===1&&publish.length===1);
  const [a]=prepare,[b]=publish;
  need(id(a.id)&&a.id!==b.id&&b.id===x.jobId&&[a,b].every(j=>j.run_id===x.runId&&j.run_attempt===1&&j.head_sha===x.sourceSha)&&
    a.status==='completed'&&a.conclusion==='success'&&b.status==='in_progress'&&b.conclusion===null);
}
export async function observeMaintenanceApproval(expected,get){
  const x=expected;
  need(x?.repositoryId===REPO_ID&&[x.ownerId,x.environmentId,x.workflowId,x.runId,x.jobId].every(id)&&
    x.attempt===1&&hash(x.sourceSha,40)&&hash(x.receiptSha,64)&&typeof get==='function');
  const run='/actions/runs/'+x.runId;
  runIdentity(await get(run),x);
  jobsIdentity(await get(run+'/attempts/1/jobs?per_page=100'),x);
  const exactApproval=rows=>{
    need(Array.isArray(rows)&&rows.length===1);
    const a=rows[0];
    need(a?.user?.id===x.ownerId&&a.state==='approved'&&a.comment==='manga-release-window-v1 sha256:'+x.receiptSha&&
      Array.isArray(a.environments)&&a.environments.length===1&&a.environments[0]?.id===x.environmentId&&a.environments[0]?.name===ENV);
  };
  exactApproval(await get(run+'/approvals'));
  exactApproval(await get(run+'/approvals'));
  // Review history does not independently name the run attempt. Bind it
  // between exact attempt-one run and job observations; no unconditional
  // claim of immutable approval history or atomic exclusion.
  jobsIdentity(await get(run+'/attempts/1/jobs?per_page=100'),x);
  runIdentity(await get(run),x);
  return Object.freeze({result:'observed-exact-owner-approval',ownerId:x.ownerId,environmentId:x.environmentId,
    runId:x.runId,attempt:1,jobId:x.jobId,receiptSha:x.receiptSha,hardExclusive:false});
}
