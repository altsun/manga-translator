// Staged read-only original-run receipt census and producer. No writes to GitHub.
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fixedGithubRead} from '../release-attestation-workflow/official-github-read.mjs';
const path='/repos/altsun/manga-translator',repo='altsun/manga-translator',repoId=1469579118;
const workflow='.github/workflows/release-attestation.yml';
const oid=x=>typeof x==='string'&&/^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}(?![\s\S])/u.test(x);
const ver=x=>typeof x==='string'&&/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?![\s\S])/u.test(x);
const id=x=>Number.isSafeInteger(x)&&x>0;
const need=x=>{if(!x)throw Error('ORIGINAL_RECEIPT_OBSERVATION_HOLD')};
export const RECEIPT_ARTIFACT='release-served-baseline-receipt';
export const ORIGINAL_ARTIFACT='release-attestation-subject';
export const SUBJECT='served-baseline-receipt.json';
export const PRODUCER_STEP='Create exact served baseline receipt after verified publish';
export const ATTEST_STEP='Attest served baseline receipt only';
export const UPLOAD_STEP='Retain immutable served baseline receipt';
export const PUBLISH_STEP='Verify exact prior and current subjects, publish once, observe or fail closed';
const validSuccess=r=>r?.status==='completed'&&r.conclusion==='success';
const stepOk=(job,name)=> {
 const rows=job.steps?.filter(x=>x.name===name);
 return rows?.length===1&&validSuccess(rows[0]);
};
function checkedArtifact(row,expected,name) {
 need(row?.name===name&&id(row.id)&&row.expired===false&&id(row.size_in_bytes)&&
   row.size_in_bytes<=(name===RECEIPT_ARTIFACT?64*1024:34*1024*1024)&&
   typeof row.digest==='string'&&row.digest.startsWith('sha256:')&&digest(row.digest.slice(7))&&
   row.workflow_run?.id===expected.runId&&row.workflow_run.repository_id===repoId&&
   row.workflow_run.head_repository_id===repoId&&row.workflow_run.head_branch==='fork-main'&&
   row.workflow_run.head_sha===expected.sourceSha);
 return {id:row.id,name,transportSha:row.digest.slice(7),size:row.size_in_bytes};
}
export async function observeReceiptRun(expected,get,phase='read') {
 need(oid(expected?.sourceSha)&&oid(expected?.sourceTree)&&id(expected.runId)&&typeof get==='function'&&['produce','read'].includes(phase));
 const workflowId=await get(path+'/actions/workflows/release-attestation.yml');
 need(id(workflowId?.id)&&workflowId.path===workflow&&workflowId.state==='active');
 const runPath=path+'/actions/runs/'+expected.runId;
 const snapshot=async()=>{
  const official=await get(path);
  need(official?.id===repoId&&official.full_name===repo&&official.private===false);
  const branch=await get(path+'/branches/fork-main');
  need(branch?.name==='fork-main'&&branch.protected===true&&branch.commit?.sha===expected.sourceSha&&branch.commit?.commit?.tree?.sha===expected.sourceTree);
  const run=await get(runPath);
  need(run?.id===expected.runId&&run.run_attempt===1&&run.workflow_id===workflowId.id&&run.path===workflow&&
    run.repository?.id===repoId&&run.head_repository?.id===repoId&&run.head_sha===expected.sourceSha&&
    run.head_branch==='fork-main'&&run.event==='push'&&(phase==='read'?validSuccess(run):run.status==='in_progress'&&run.conclusion===null));
  const jobs=await get(runPath+'/attempts/1/jobs?per_page=100');
  need(Array.isArray(jobs?.jobs)&&jobs.jobs.length===3&&jobs.total_count===3);
  const ids=new Set(),names=new Set();
  for(const job of jobs.jobs){
   need(id(job?.id)&&!ids.has(job.id)&&!names.has(job.name)&&['build','attest','publish'].includes(job.name)&&
     job.run_id===expected.runId&&job.run_attempt===1&&job.head_sha===expected.sourceSha);
   ids.add(job.id);names.add(job.name);
  }
  const build=jobs.jobs.find(j=>j.name==='build'),attest=jobs.jobs.find(j=>j.name==='attest'),publish=jobs.jobs.find(j=>j.name==='publish');
  need(validSuccess(build)&&validSuccess(attest)&&stepOk(publish,PUBLISH_STEP));
  if(phase==='read')need(validSuccess(publish)&&[PRODUCER_STEP,ATTEST_STEP,UPLOAD_STEP].every(n=>stepOk(publish,n)));
  else need(publish.status==='in_progress'&&publish.conclusion===null);
  const list=await get(runPath+'/artifacts?per_page=100');
  const count=phase==='read'?2:1;
  need(Array.isArray(list?.artifacts)&&list.artifacts.length===count&&list.total_count===count);
  const namesA=new Set(list.artifacts.map(x=>x.name)), idsA=new Set(list.artifacts.map(x=>x.id));
  need(namesA.size===count&&idsA.size===count&&namesA.has(ORIGINAL_ARTIFACT)&&(phase==='produce'||namesA.has(RECEIPT_ARTIFACT)));
  const original=checkedArtifact(list.artifacts.find(x=>x.name===ORIGINAL_ARTIFACT),expected,ORIGINAL_ARTIFACT);
  need(JSON.stringify(original)===JSON.stringify(checkedArtifact(await get(path+'/actions/artifacts/'+original.id),expected,ORIGINAL_ARTIFACT)));
  let receipt=null;
  if(phase==='read'){
   receipt=checkedArtifact(list.artifacts.find(x=>x.name===RECEIPT_ARTIFACT),expected,RECEIPT_ARTIFACT);
   need(JSON.stringify(receipt)===JSON.stringify(checkedArtifact(await get(path+'/actions/artifacts/'+receipt.id),expected,RECEIPT_ARTIFACT)));
  }
  return {runId:run.id,attempt:1,workflowId:workflowId.id,buildJobId:build.id,signerJobId:attest.id,publishJobId:publish.id,original,receipt};
 };
 const before=await snapshot(),after=await snapshot();
 need(JSON.stringify(before)===JSON.stringify(after));
 return Object.freeze(before);
}
export function makeReceipt(expected,observed) {
 need(oid(expected.sourceSha)&&oid(expected.sourceTree)&&ver(expected.sourceVersion)&&oid(expected.baselineSha)&&
  ver(expected.baselineVersion)&&expected.sourceSha!==expected.baselineSha&&expected.sourceVersion!==expected.baselineVersion&&
  id(expected.runId)&&expected.runId===observed.runId&&observed.attempt===1&&observed.receipt===null&&
  id(observed.buildJobId)&&id(observed.publishJobId)&&id(expected.artifactId)&&
  expected.artifactId===observed.original.id&&digest(expected.transportSha)&&expected.transportSha===observed.original.transportSha&&digest(expected.subjectSha));
 return Buffer.from(JSON.stringify({schema:1,repository:repo,sourceSha:expected.sourceSha,sourceTree:expected.sourceTree,
  sourceVersion:expected.sourceVersion,runId:expected.runId,attempt:1,buildJobId:observed.buildJobId,publishJobId:observed.publishJobId,
  artifactId:expected.artifactId,transportSha:expected.transportSha,subjectSha:expected.subjectSha,
  baselineSha:expected.baselineSha,baselineVersion:expected.baselineVersion,origin:'https://manga-translator-altsun.pages.dev'})+'\n');
}
export async function produceReceipt(env,get,write) {
 need(env.GITHUB_REPOSITORY===repo&&env.GITHUB_REPOSITORY_ID===String(repoId)&&env.GITHUB_EVENT_NAME==='push'&&
  env.GITHUB_REF==='refs/heads/fork-main'&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_RUN_ATTEMPT==='1'&&
  env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_JOB==='publish'&&env.MANGA_RELEASE_RECEIPT_ENABLED==='true'&&
  env.GITHUB_WORKFLOW_REF===repo+'/'+workflow+'@refs/heads/fork-main'&&env.GITHUB_SHA===env.SOURCE_SHA&&
  env.BUILD_RUN_ID===env.GITHUB_RUN_ID&&env.BUILD_ATTEMPT==='1'&&/^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID)&&/^[1-9][0-9]{0,15}$/.test(env.ARTIFACT_ID));
 const expected={sourceSha:env.SOURCE_SHA,sourceTree:env.SOURCE_TREE,sourceVersion:env.RELEASE_VERSION,
  runId:Number(env.GITHUB_RUN_ID),artifactId:Number(env.ARTIFACT_ID),transportSha:env.TRANSPORT_SHA,subjectSha:env.SUBJECT_SHA,
  baselineSha:env.BASELINE_SHA,baselineVersion:env.BASELINE_VERSION};
 const observed=await observeReceiptRun(expected,get,'produce');
 const bytes=makeReceipt(expected,observed);need(bytes.length<=4096);
 await write(bytes);
 return {result:'receipt-prepared-for-separate-attestation',receiptSha:createHash('sha256').update(bytes).digest('hex'),publicationApproved:false};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  // The future staged workflow supplies only its own protected outputs.
  const env=process.env;
  need(typeof env.RUNNER_TEMP==='string'&&env.RUNNER_TEMP.length>0);
  const dir=join(resolve(env.RUNNER_TEMP),'served-baseline-receipt');
  const result=await produceReceipt(env,fixedGithubRead(env.GITHUB_TOKEN),bytes=>{
    mkdirSync(dir,{mode:0o700});writeFileSync(join(dir,SUBJECT),bytes,{flag:'wx',mode:0o600});
  });console.log(JSON.stringify(result));
 }catch{console.error('ORIGINAL_RECEIPT_OBSERVATION_HOLD');process.exitCode=1}
}
