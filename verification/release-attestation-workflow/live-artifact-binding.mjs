// Read-only same-run metadata binding for a *future* reviewed signer or
// independent consumer. This cannot grant authority or attest bytes.
const repo='/repos/altsun/manga-translator',repoId=1469579118;
const workflowFile='release-attestation.yml',workflowPath='.github/workflows/'+workflowFile;
const oid=x=>typeof x==='string'&&/^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}(?![\s\S])/u.test(x);
const id=x=>Number.isSafeInteger(x)&&x>0;
const need=(ok,reason)=>{if(!ok)throw Error(reason);};
const succeeded=x=>x?.status==='completed'&&x.conclusion==='success';
const live=x=>x?.status==='in_progress'||succeeded(x);
function exactList(envelope,key,n){
  const rows=envelope?.[key];need(Array.isArray(rows)&&envelope.total_count===n&&rows.length===n,'Incomplete or unexpected observed listing');return rows;
}
export async function observeBuildArtifact(expected,get){
  const {sourceSha,sourceTree,runId,artifactId,transportSha}=expected??{};
  need(oid(sourceSha)&&oid(sourceTree)&&id(runId)&&id(artifactId)&&digest(transportSha),'Invalid expected build identity');
  const workflow=await get(`${repo}/actions/workflows/${workflowFile}`);
  need(id(workflow?.id)&&workflow.path===workflowPath&&workflow.state==='active','Wrong reviewed workflow identity');
  const runPath=`${repo}/actions/runs/${runId}`;
  const artifactPath=`${repo}/actions/artifacts/${artifactId}`;
  async function current(){
    const branch=await get(`${repo}/branches/fork-main`);
    need(branch?.name==='fork-main'&&branch.protected===true&&branch.commit?.sha===sourceSha&&branch.commit?.commit?.tree?.sha===sourceTree,'Current protected source changed');
    const run=await get(runPath);
    need(run?.id===runId&&run.run_attempt===1&&run.workflow_id===workflow.id&&run.path===workflowPath&&run.repository?.id===repoId&&run.head_repository?.id===repoId&&run.head_branch==='fork-main'&&run.head_sha===sourceSha&&run.event==='push'&&live(run),'Wrong or failed original run');
  }
  await current();
  const jobs=exactList(await get(`${runPath}/attempts/1/jobs?per_page=100`),'jobs',2);
  for(const job of jobs)need(id(job?.id)&&job.run_id===runId&&job.run_attempt===1&&job.head_sha===sourceSha,'Wrong job identity');
  const build=jobs.find(j=>j.name==='build'),attest=jobs.find(j=>j.name==='attest');
  need(build&&attest&&build.id!==attest.id&&succeeded(build)&&live(attest),'Missing successful original build or active signer job');
  function checked(a){
    need(a?.id===artifactId&&a.name==='release-attestation-subject'&&a.expired===false&&id(a.size_in_bytes)&&a.size_in_bytes<=34*1024*1024&&a.digest===`sha256:${transportSha}`,'Wrong retained artifact record');
    const run=a.workflow_run;need(run?.id===runId&&run.repository_id===repoId&&run.head_repository_id===repoId&&run.head_branch==='fork-main'&&run.head_sha===sourceSha,'Artifact does not belong to original source run');
  }
  const [listed]=exactList(await get(`${runPath}/artifacts?per_page=100`),'artifacts',1);checked(listed);
  checked(await get(artifactPath));
  await current();
  return {result:'artifact-observation-only',sourceSha,sourceTree,runId,attempt:1,buildJobId:build.id,signerJobId:attest.id,artifactId,transportSha,signingApproved:false,publicationApproved:false};
}
