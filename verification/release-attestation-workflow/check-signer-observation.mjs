import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recheckSignerCi} from './signer-ci-binding.mjs';
import {runSignerObservation} from './signer-observation-gate.mjs';
import {validateHostedContext,awaitExactQualification,handoffOutputs} from './run-live-build-gate.mjs';
const replay=JSON.parse(readFileSync(new URL('./ci-observation-20261224.json',import.meta.url),'utf8'));
const sha=replay.source.sha,tree=replay.source.tree,repo='/repos/altsun/manga-translator',repoId=1469579118;
const subject='chore(release): bump version to 0.14.110',transport='3'.repeat(64),runId=12345,artifactId=56789;
const ci={sourceSha:sha,sourceTree:tree,subject,ubuntu:{runId:51475010945,attempt:1,jobId:replay.jobs['452272213'].jobs[0].id},windows:{runId:51475011019,attempt:1,jobId:replay.jobs['465186990'].jobs[0].id}};
const baseEnv={GITHUB_REPOSITORY:'altsun/manga-translator',GITHUB_REPOSITORY_ID:String(repoId),GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/fork-main',GITHUB_REF_PROTECTED:'true',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:sha,GITHUB_RUN_ID:String(runId),BUILD_RUN_ID:String(runId),BUILD_ATTEMPT:'1',SOURCE_SHA:sha,SOURCE_TREE:tree,ARTIFACT_ID:String(artifactId),TRANSPORT_SHA:transport,UBUNTU_RUN:String(ci.ubuntu.runId),UBUNTU_ATTEMPT:'1',UBUNTU_JOB:String(ci.ubuntu.jobId),WINDOWS_RUN:String(ci.windows.runId),WINDOWS_ATTEMPT:'1',WINDOWS_JOB:String(ci.windows.jobId)};
const identity={id:repoId,full_name:'altsun/manga-translator',private:false},commit={sha,tree:{sha:tree},message:subject},rawBranch={name:'fork-main',protected:true,commit:{sha,commit:{tree:{sha:tree}}}};
const runs=repo+'/actions/runs?head_sha='+sha+'&event=push&per_page=100';
const runPath=repo+'/actions/runs/'+runId,workflowPath=repo+'/actions/workflows/release-attestation.yml';
const paths=[repo,repo+'/git/commits/'+sha,repo+'/branches/fork-main',runs,repo+'/actions/runs/'+ci.ubuntu.runId+'/attempts/1/jobs?per_page=100',repo+'/actions/runs/'+ci.windows.runId+'/attempts/1/jobs?per_page=100',repo+'/branches/fork-main',runs];
function ciBodies(){return structuredClone([identity,commit,rawBranch,replay.before.runs,replay.jobs['452272213'],replay.jobs['465186990'],rawBranch,replay.after.runs]);}
const artifactPaths=[workflowPath,repo+'/branches/fork-main',runPath,runPath+'/attempts/1/jobs?per_page=100',runPath+'/artifacts?per_page=100',repo+'/actions/artifacts/'+artifactId,repo+'/branches/fork-main',runPath];
function artifactBodies(){
  const workflow={id:9876,path:'.github/workflows/release-attestation.yml',state:'active'};
  const run={id:runId,run_attempt:1,workflow_id:workflow.id,path:workflow.path,repository:{id:repoId},head_repository:{id:repoId},head_branch:'fork-main',head_sha:sha,event:'push',status:'in_progress',conclusion:null};
  const job=name=>({name,id:name==='build'?111:222,run_id:runId,run_attempt:1,head_sha:sha,status:name==='build'?'completed':'in_progress',conclusion:name==='build'?'success':null});
  const artifact={id:artifactId,name:'release-attestation-subject',expired:false,size_in_bytes:100,digest:'sha256:'+transport,workflow_run:{id:runId,repository_id:repoId,head_repository_id:repoId,head_branch:'fork-main',head_sha:sha}};
  return structuredClone([workflow,rawBranch,run,{total_count:2,jobs:[job('build'),job('attest')]},{total_count:1,artifacts:[artifact]},artifact,rawBranch,run]);
}
const reader=(bodies,expected)=>{let calls=0;return {get:async path=>{assert.equal(path,expected[calls]);return bodies[calls++];},count:()=>calls};};
function fixtures(mask){
  const a=ciBodies(),b=artifactBodies(),c=ciBodies(),env={...baseEnv},good=i=>Boolean(mask&(1<<i));
  if(!good(0))env.GITHUB_RUN_ATTEMPT='2';
  if(!good(1))a[0].id=1;
  if(!good(2))a[1].tree.sha='a'.repeat(40);
  if(!good(3))a[3].workflow_runs[0].run_attempt=2;
  if(!good(4))a[4].jobs[0].id++;
  if(!good(5))b[5]={...b[5],expired:true};
  if(!good(6))c[5].jobs[0].conclusion='failure';
  if(!good(7))c[6].commit.sha='b'.repeat(40);
  return {env,...reader([...a,...b,...c],[...paths,...artifactPaths,...paths])};
}
let positives=0;
for(let mask=0;mask<256;mask++){
  const f=fixtures(mask);
  if(mask===255){const r=await runSignerObservation(f.env,f.get,'0.14.110');assert.equal(r.signingApproved,false);assert.equal(r.publicationApproved,false);assert.equal(f.count(),24);positives++;}
  else await assert.rejects(runSignerObservation(f.env,f.get,'0.14.110'));
}
assert.equal(positives,1);
for(const [field,val] of [['GITHUB_REPOSITORY','other/fork'],['GITHUB_REPOSITORY_ID','1'],['GITHUB_EVENT_NAME','workflow_dispatch'],['GITHUB_REF','refs/heads/main'],['GITHUB_REF_PROTECTED','false'],['GITHUB_RUN_ATTEMPT','2'],['GITHUB_SHA','a'],['GITHUB_RUN_ID','0']]){
  assert.throws(()=>validateHostedContext({...baseEnv,[field]:val}));
}
validateHostedContext(baseEnv);
let calls=0,waits=0;
assert.equal(await awaitExactQualification(async()=>{if(++calls<3)throw Error('CI_PENDING: fixture');return 7;},{attempts:3,wait:async()=>{waits++;}}),7);
assert.equal(calls,3);assert.equal(waits,2);
calls=0;await assert.rejects(awaitExactQualification(async()=>{calls++;throw Error('CI failed');},{attempts:18,wait:async()=>{throw Error('unexpected wait');}}),/CI failed/);assert.equal(calls,1);
calls=0;await assert.rejects(awaitExactQualification(async()=>{calls++;throw Error('CI_PENDING: fixture');},{attempts:3,wait:async()=>{}}),/CI_PENDING/);assert.equal(calls,3);
await assert.rejects(awaitExactQualification(async()=>true,{attempts:19}));
const handoff={result:'qualified-version-and-ci-observation-only',sourceSha:sha,sourceTree:tree,ubuntu:ci.ubuntu,windows:ci.windows,signingApproved:false,publicationApproved:false};
assert.equal(handoffOutputs(handoff).split('\n').filter(Boolean).length,8);
assert.throws(()=>handoffOutputs({...handoff,publicationApproved:true}));
assert.throws(()=>handoffOutputs({...handoff,sourceSha:sha+'\n'}));
assert.throws(()=>handoffOutputs({...handoff,ubuntu:{...ci.ubuntu,jobId:'1\nINJECTED=x'}}));
// Independent direct CI witnesses for stale or ambiguous run selection.
for(const bad of ['late','duplicate','wrong-path']){
  const b=ciBodies(),u=b[3].workflow_runs.find(r=>r.workflow_id===452272213);
  if(bad==='late')b[3].workflow_runs.push({...u,id:98765,run_number:u.run_number+1});
  if(bad==='duplicate')b[3].workflow_runs.push({...u,id:98765});
  if(bad==='wrong-path')u.path='.github/workflows/other.yml';
  b[3].total_count=b[3].workflow_runs.length;
  await assert.rejects(recheckSignerCi(ci,reader(b,paths).get));
}
// Mutants the independent expected masks must reject.
const signerUrl=new URL('./signer-observation-gate.mjs',import.meta.url),rawSignerCode=readFileSync(signerUrl,'utf8');
const signerCode=rawSignerCode.replaceAll('\r\n','\n');
let killed=0;
for(const [from,to,bit] of [
  ["env.GITHUB_RUN_ATTEMPT==='1'&&","",0],
  ['await observeBuildArtifact(artifact,get);','await observeBuildArtifact(artifact,async path=>{const v=await get(path);if(path.includes("/actions/artifacts/"))v.expired=false;return v;});',5],
  ['await recheckSignerCi(ci,get);\n  return','\n  return',6],
]){
  const distinct=new Set();
  for(const input of [signerCode,signerCode.replaceAll('\n','\r\n')]){
  const crlf=input.includes('\r\n');
  const normalized=input.replaceAll('\r\n','\n');
  assert.equal(normalized.split(from).length,2,'Expected exactly one mutation anchor');
  const changed=normalized.replace(from,to);assert.notEqual(changed,normalized);
  const codeLF=changed.replace('./signer-ci-binding.mjs',new URL('./signer-ci-binding.mjs',signerUrl).href).replace('./live-artifact-binding.mjs',new URL('./live-artifact-binding.mjs',signerUrl).href);
  const code=crlf?codeLF.replaceAll('\n','\r\n'):codeLF;
  const countLF=(code.match(/\n/gu)??[]).length;
  const countCRLF=(code.match(/\r\n/gu)??[]).length;
  assert.ok(countLF>0);
  assert.equal(countCRLF,crlf?countLF:0);
  assert.ok(!code.replaceAll('\r\n','').includes('\r'));
  const bytes=Buffer.from(code).toString('base64');
  assert.ok(!distinct.has(bytes),'Mutation variants must have distinct bytes');
  distinct.add(bytes);
  const m=await import('data:text/javascript;base64,'+bytes);
  const f=fixtures(255^(1<<bit));assert.equal((await m.runSignerObservation(f.env,f.get,'0.14.110')).publicationApproved,false);killed++;
  }
  assert.equal(distinct.size,2);
}
assert.equal(killed,6);
console.log(JSON.stringify({worlds:256,positives,refusals:255,mutants:killed/2,mutationExecutions:killed,hostedControls:8,pollControls:4,outputControls:3,ciControls:3,scope:'offline observation only; no signing or publication'}));
