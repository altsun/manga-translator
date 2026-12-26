// Independently labeled synthetic official response fixtures — not live proof.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {observeBuildArtifact} from './live-artifact-binding.mjs';
const sourceSha='1'.repeat(40),sourceTree='2'.repeat(40),transportSha='3'.repeat(64),runId=12345,artifactId=56789,repoId=1469579118,workflowId=9876;
const expected={sourceSha,sourceTree,transportSha,runId,artifactId};
const r='/repos/altsun/manga-translator',runPath=`${r}/actions/runs/${runId}`;
const paths=[`${r}/actions/workflows/release-attestation.yml`,`${r}/branches/fork-main`,runPath,`${runPath}/attempts/1/jobs?per_page=100`,`${runPath}/artifacts?per_page=100`,`${r}/actions/artifacts/${artifactId}`,`${r}/branches/fork-main`,runPath];
function fixture(mask){
 const good=i=>Boolean(mask&(1<<i));
 const workflow={id:workflowId,path:'.github/workflows/release-attestation.yml',state:'active'};
 const branch={name:'fork-main',protected:true,commit:{sha:sourceSha,commit:{tree:{sha:sourceTree}}}};
 const run={id:runId,run_attempt:1,workflow_id:workflowId,path:workflow.path,repository:{id:repoId},head_repository:{id:repoId},head_branch:'fork-main',head_sha:sourceSha,event:'push',status:'in_progress',conclusion:null};
 const jobs={total_count:2,jobs:[{id:111,name:'build',run_id:runId,run_attempt:1,head_sha:sourceSha,status:'completed',conclusion:'success'},{id:222,name:'attest',run_id:runId,run_attempt:1,head_sha:sourceSha,status:'in_progress',conclusion:null}]};
 const artifact={id:artifactId,name:'release-attestation-subject',expired:false,size_in_bytes:100,digest:`sha256:${transportSha}`,workflow_run:{id:runId,repository_id:repoId,head_repository_id:repoId,head_branch:'fork-main',head_sha:sourceSha}};
 const listing={total_count:1,artifacts:[structuredClone(artifact)]};const after=structuredClone(run);
 if(!good(0))workflow.path='.github/workflows/other.yml';
 if(!good(1))branch.commit.commit.tree.sha='a'.repeat(40);
 if(!good(2))run.run_attempt=2;
 if(!good(3))jobs.jobs[0].conclusion='failure';
 if(!good(4))jobs.jobs[1].id=jobs.jobs[0].id;
 if(!good(5))listing.total_count=2;
 if(!good(6))artifact.workflow_run.head_sha='b'.repeat(40);
 if(!good(7))after.run_attempt=2;
 const bodies=[workflow,branch,run,jobs,listing,artifact,structuredClone(branch),after];let i=0;const trace=[];
 return {trace,get:async path=>{trace.push(path);assert.equal(path,paths[i]);return structuredClone(bodies[i++]);}};
}
let pass=0;
for(let mask=0;mask<256;mask++){
 const f=fixture(mask);
 if(mask===255){const result=await observeBuildArtifact(expected,f.get);assert.deepEqual(f.trace,paths);assert.equal(result.buildJobId,111);assert.equal(result.signerJobId,222);assert.equal(result.signingApproved,false);assert.equal(result.publicationApproved,false);pass++;}
 else await assert.rejects(observeBuildArtifact(expected,f.get));
}
assert.equal(pass,1);
const path=new URL('./live-artifact-binding.mjs',import.meta.url),code=readFileSync(path,'utf8');let killed=0;
for(const [from,to,bit] of [
 ['branch.commit?.commit?.tree?.sha===sourceTree','true',1],
 ['run.run_attempt===1&&run.workflow_id','run.workflow_id',7],
 ['build.id!==attest.id&&succeeded(build)','succeeded(build)',4],
 ['run.head_sha===sourceSha,\'Artifact does not belong','true,\'Artifact does not belong',6],
]){
 const candidate=code.replace(from,to);assert.notEqual(candidate,code);const mutant=await import('data:text/javascript;base64,'+Buffer.from(candidate).toString('base64'));const f=fixture(255^(1<<bit));assert.equal((await mutant.observeBuildArtifact(expected,f.get)).publicationApproved,false);killed++;
}
console.log(JSON.stringify({worlds:256,passes:pass,refusals:255,killed,scope:'synthetic same-run metadata only; no signing or publication authority'}));
