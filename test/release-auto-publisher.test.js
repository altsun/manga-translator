import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { qualifyAutomaticBuild, observePublisherRun, runFixtureRelease } from '../verification/release-auto-publisher/controller.mjs';

const repo = 1469579118, ref = 'refs/heads/fork-main', workflow = '.github/workflows/release-attestation.yml';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const now = 1000000;
const rows = [['index.html','fixture'],['_headers','/\n  Cache-Control: no-store\n'],
  ['src/build-info.js','export const BUILD_COMMIT = "'+'1'.repeat(40)+'";\n'],
  ['src/version.js','export const APP_VERSION = "1.2.4";\n']];
// Independent literal sorted file oracle. Does not import the implementation's
// fingerprint function or build expected values by observing its output.
const sorted = [...rows].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
function bytesIdentity(prefix, items) {
  return sha(Buffer.concat([Buffer.from(prefix),...items.flatMap(([p,b])=>[
    Buffer.from(`${p.length}:${p}:${Buffer.byteLength(b)}:`),Buffer.from(b)])]));
}
const payloadDigest = bytesIdentity('manga-static-artifact-payload-v1\n',sorted);
const manifestDigest = sha('manga-static-artifact-manifest-v1\n'+JSON.stringify(sorted.map(([p,b])=>[p,Buffer.byteLength(b),sha(b)]))+'\n');
const expectedServed = bytesIdentity('manga-public-served-v1\n',sorted.filter(([p])=>p!=='_headers'));
const project = {accountId:'a'.repeat(32),projectId:'fixture-project-id',projectName:'fixture-project',
  origin:'https://fixture.invalid',productionBranch:'fork-main'};
const ci = {ubuntu:{runId:101,attempt:1,jobId:201},windows:{runId:102,attempt:1,jobId:202}};
function input() {
  const source={repositoryId:repo,ref,event:'push',protected:true,attempt:1,sha:'1'.repeat(40),tree:'2'.repeat(40),
    version:'1.2.4',subject:'chore(release): bump version to 1.2.4',workflow,workflowSha:'1'.repeat(40),
    workflowId:30,runId:31,publishJobId:34,ci:structuredClone(ci)};
  const baseline={id:'old-deployment',sha:'3'.repeat(40),tree:'4'.repeat(40),version:'1.2.3',
    servedDigest:'5'.repeat(64),knownVerified:true,baselineEvidence:'offline-known-good-deployment-fixture'};
  const subjectBytes=Buffer.from('synthetic already-inspected subject bytes'),subjectSha=sha(subjectBytes),transportSha='6'.repeat(64);
  return {config:{mode:'offline-automatic-release-fixture',enabled:true,credentialAvailable:true,
    exclusiveWriter:true,environmentRef:ref,automaticRoutineReleases:true,project:{...project}},source,baseline,
    qualification:{result:'qualified-version-and-ci-observation-only',signingApproved:false,publicationApproved:false,
      sourceSha:source.sha,sourceTree:source.tree,version:source.version,baselineSha:baseline.sha,
      baselineVersion:baseline.version,...structuredClone(ci)},
    artifact:{id:35,transportSha,measuredTransportSha:transportSha,subjectBytes,subjectSha,
      expectedPaths:rows.map(([p])=>p),entries:rows.map(([path,b])=>({path,kind:'regular-file',bytes:Buffer.from(b)})),
      inspection:{kind:'offline-reviewed-archive-inspection-fixture',sourceSha:source.sha,sourceTree:source.tree,
        subjectSha,transportSha,digest:payloadDigest,manifestDigest}},
    observation:{result:'publisher-observation-only',publicationApproved:false,sourceSha:source.sha,sourceTree:source.tree,
      runId:source.runId,attempt:1,workflowId:source.workflowId,publishJobId:source.publishJobId,buildJobId:32,signerJobId:33,
      artifactId:35,transportSha},
    attestation:{kind:'offline-cryptographic-verifier-fixture',verified:true,repositoryId:repo,sourceRef:ref,
      sourceSha:source.sha,signerWorkflow:workflow,signerDigest:source.sha,subjectSha,runId:source.runId,attempt:1,signerJobId:33,
      githubHosted:true,issuer:'https://token.actions.githubusercontent.com',predicateType:'https://slsa.dev/provenance/v1'}};
}
function observation(i, candidate=false) {
  const canonical={...(candidate?i.source:i.baseline),id:candidate?'new-deployment':i.baseline.id,status:'success',environment:'production'};
  return {observedAt:now-10,project:{...i.config.project,gitAutoDeployOff:true},canonical,
    public:{origin:i.config.project.origin,...canonical,servedDigest:candidate?expectedServed:i.baseline.servedDigest,
      headersVerified:true,immutableDeploymentBytesVerified:true},
    rollback:{...i.baseline,status:'success',environment:'production',immutableBytesVerified:true,headersVerified:true},
    release:{sourceSha:i.source.sha,sourceTree:i.source.tree,uniqueOriginalRun:true,attempt:1,
      runId:i.source.runId,uncertainPredecessor:false,priorCandidateDeployment:false,...structuredClone(ci)}};
}
function adapter(i, change=()=>{}, scenario='success') {
  const trace=[];
  return {trace,kind:'offline-synthetic-release-adapter',now:()=>now,
    observe:async stage=>{
      trace.push(stage);
      if (scenario==='post-observation-failed'&&stage==='post-upload') throw Error('unavailable');
      const s=observation(i,stage==='post-upload'||stage==='before-rollback');
      // Negative cases distinguish known mismatch from a timeout/unknown.
      if (scenario!=='success'&&stage==='post-upload') {
        s.public.servedDigest='8'.repeat(64);s.public.outcome='observed-mismatch';
      }
      if (scenario==='unknown-identity'&&stage==='post-upload') s.canonical.id='concurrent-deployment';
      if (scenario==='unknown-bytes'&&stage==='post-upload') delete s.public.servedDigest;
      if (scenario==='concurrent-before-rollback'&&stage==='before-rollback') s.canonical.id='concurrent-deployment';
      if (scenario==='missing-rollback'&&stage==='before-rollback') s.rollback.immutableBytesVerified=false;
      if (scenario==='rollback-mismatch'&&stage==='after-rollback') s.public.servedDigest='8'.repeat(64);
      change(stage,s);return s;
    },
    upload:async(target,entries)=>{
      trace.push('upload');
      assert.equal(target.servedDigest,expectedServed);
      assert.equal(target.digest,payloadDigest);assert.equal(target.manifestDigest,manifestDigest);
      assert.equal(entries.length,4);
      if (scenario==='upload-unknown') throw Error('timeout');
      if (scenario==='upload-wrong-project') return {outcome:'confirmed',deploymentId:'new-deployment',project:{...i.config.project,projectId:'wrong'},...i.source};
      return {outcome:'confirmed',deploymentId:'new-deployment',project:i.config.project,...i.source};
    },
    rollback:async(target)=>{
      trace.push('rollback');
      assert.equal(target.currentId,'new-deployment');assert.equal(target.baselineId,'old-deployment');
      if (scenario==='rollback-unknown') throw Error('timeout');
      return {outcome:'confirmed',deploymentId:'old-deployment',project:i.config.project};
    }};
}

test('dynamic version/baseline reuse the existing qualification, no per-release constant', async()=>{
  for(const [old,next] of [['1.2.3','1.2.4'],['0.14.110','0.14.111']]){
    const i=input();i.source.subject='chore(release): bump version to '+next;
    let calls=0;
    const result=await qualifyAutomaticBuild({root:'fixture',source:i.source,
      publicBaseline:{origin:project.origin,sha:i.baseline.sha,version:old},origin:project.origin},()=>{},async args=>{
        calls++;assert.equal(args.expectedVersion,next);assert.equal(args.baseline.version,old);
        return {...i.qualification,version:next};
      });
    assert.equal(calls,1);assert.equal(result.baselineVersion,old);assert.equal(result.publicationApproved,false);
  }
  for(const subject of ['fix: code','chore(release): bump version to 1.2.4 (#1)','chore(release): bump version to 1.2.4\n']){
    const i=input();i.source.subject=subject;
    await assert.rejects(qualifyAutomaticBuild({root:'fixture',source:i.source,
      publicBaseline:{origin:project.origin,sha:i.baseline.sha,version:'1.2.3'},origin:project.origin},
    ()=>{},()=>{throw Error('must not enter planner');}),/exact version-only/);
  }
});

test('bounded actual consumer admission: only all-good world emits one upload',async()=>{
  // Independent all-good truth table, with each bit a literal invalid input.
  const faults=[
    i=>{i.config.enabled=false;}, i=>{i.config.credentialAvailable=false;},
    i=>{i.config.exclusiveWriter=false;}, i=>{i.source.attempt=2;},
    i=>{i.source.workflowSha='9'.repeat(40);}, i=>{i.qualification.baselineSha='9'.repeat(40);},
    i=>{i.qualification.windows.jobId=201;}, i=>{i.artifact.measuredTransportSha='9'.repeat(64);},
    i=>{i.artifact.subjectBytes=Buffer.from('changed');}, i=>{i.attestation.signerDigest='9'.repeat(40);},
    i=>{i.artifact.entries[0].bytes=Buffer.from('changed');}, i=>{i.baseline.knownVerified=false;},
  ];
  let accepts=0,rejects=0;
  for(let mask=0;mask<(1<<faults.length);mask++){
    const i=input();faults.forEach((f,j)=>{if(mask&(1<<j))f(i);});
    const a=adapter(i);
    if(mask===0){const r=await runFixtureRelease(i,a);assert.equal(r.result,'published-verified-fixture');assert.equal(r.attempts,1);accepts++;}
    else{await assert.rejects(runFixtureRelease(i,a));assert.ok(!a.trace.includes('upload')&&!a.trace.includes('rollback'));rejects++;}
  }
  assert.deepEqual([accepts,rejects],[1,4095]);
});

test('provider state, staleness and duplicate/uncertain predecessor controls deny upload',async()=>{
  for(const mutate of [
    s=>{s.project.gitAutoDeployOff=false;},s=>{s.project.projectId='other';},
    s=>{s.canonical.id='other';},s=>{s.public.servedDigest='9'.repeat(64);},
    s=>{s.rollback.immutableBytesVerified=false;},s=>{s.release.uniqueOriginalRun=false;},
    s=>{s.release.priorCandidateDeployment=true;},s=>{s.release.uncertainPredecessor=true;},
    s=>{s.observedAt=now-120001;},s=>{s.release.windows.attempt=2;},
  ]){
    const i=input(),a=adapter(i,(stage,s)=>{if(stage==='after')mutate(s);});
    await assert.rejects(runFixtureRelease(i,a));assert.ok(!a.trace.includes('upload'));
  }
});

test('literal independent transition oracle: one upload, at most one safe rollback, no retry',async()=>{
  const cases=[
    ['success','published-verified-fixture',0],
    ['upload-unknown','upload-unconfirmed-hold',0],
    ['upload-wrong-project','upload-unconfirmed-hold',0],
    ['post-observation-failed','postdeploy-identity-unknown-hold',0],
    ['unknown-identity','postdeploy-identity-unknown-hold',0],
    ['unknown-bytes','postdeploy-identity-unknown-hold',0],
    ['concurrent-before-rollback','rollback-identity-unknown-hold',0],
    ['missing-rollback','rollback-identity-unknown-hold',0],
    ['mismatch','rollback-verified-fixture',1],
    ['rollback-unknown','rollback-unconfirmed-hold',1],
    ['rollback-mismatch','rollback-unconfirmed-hold',1],
  ];
  for(const [scenario,result,rollbackAttempts] of cases){
    const i=input(),a=adapter(i,()=>{},scenario),r=await runFixtureRelease(i,a);
    assert.equal(r.result,result,scenario);assert.equal(r.attempts,1);assert.equal(r.rollbackAttempts,rollbackAttempts);
    assert.equal(a.trace.filter(x=>x==='upload').length,1);assert.equal(a.trace.filter(x=>x==='rollback').length,rollbackAttempts);
  }
});

test('actual guard-removal mutations admit the independently rejected controls',async()=>{
  const url=new URL('../verification/release-auto-publisher/controller.mjs',import.meta.url);
  const source=readFileSync(url,'utf8').replaceAll('\r\n','\n');
  const cases=[
    ['config.credentialAvailable === true','true',i=>{i.config.credentialAvailable=false;}],
    ['source.attempt === 1','true',i=>{i.source.attempt=2;}],
    ['attestation.signerDigest === source.sha','true',i=>{i.attestation.signerDigest='9'.repeat(40);}],
    ['artifact.transportSha === artifact.measuredTransportSha','true',i=>{i.artifact.measuredTransportSha='9'.repeat(64);}],
  ];
  for(const [from,to,fault] of cases){
    assert.equal(source.split(from).length,2,'unique mutant target');
    const changed=source.replace(from,to).replace(/from '(\.\.\/[^']+)'/g,(_,p)=>`from '${new URL(p,url)}'`);
    const mutant=(await import('data:text/javascript;base64,'+Buffer.from(changed).toString('base64'))).runFixtureRelease;
    const i=input();fault(i);const a=adapter(i);
    assert.equal((await mutant(i,a)).result,'published-verified-fixture');assert.ok(a.trace.includes('upload'));
  }
});

test('reuse actual exact CI/artifact readers with complete three-job publisher census',async()=>{
  function official(fault='none'){
    const i=input(),s=i.source, base='/repos/altsun/manga-translator', runPath=base+'/actions/runs/'+s.runId;
    const identity={id:repo,full_name:'altsun/manga-translator',private:false};
    const branch={name:'fork-main',protected:true,commit:{sha:s.sha,commit:{tree:{sha:s.tree}}}};
    const row=(workflow_id,path,id,run_number,status='completed')=>({id,workflow_id,path,run_number,run_attempt:1,
      repository:{id:repo},head_repository:{id:repo},event:'push',head_branch:'fork-main',head_sha:s.sha,
      status,conclusion:status==='completed'?'success':null});
    const ur=row(452272213,'.github/workflows/ci.yml',101,1),wr=row(465186990,'.github/workflows/windows-ci.yml',102,2);
    const release=row(s.workflowId,workflow,s.runId,3,'in_progress');
    const runs={total_count:3,workflow_runs:[ur,wr,release]};
    const job=(name,id,run_id,status='completed')=>({name,id,run_id,run_attempt:1,head_sha:s.sha,status,
      conclusion:status==='completed'?'success':null});
    const jobs={total_count:3,jobs:[job('build',32,s.runId),job('attest',33,s.runId),job('publish',34,s.runId,'in_progress')]};
    const art={id:i.artifact.id,name:'release-attestation-subject',expired:false,size_in_bytes:100,
      digest:'sha256:'+i.artifact.transportSha,workflow_run:{id:s.runId,repository_id:repo,
        head_repository_id:repo,head_branch:'fork-main',head_sha:s.sha}};
    const wf={id:s.workflowId,path:workflow,state:'active'};
    switch(fault){
      case 'duplicate':runs.workflow_runs.push({...release,id:90,run_number:4});runs.total_count++;break;
      case 'stale':branch.commit.sha='9'.repeat(40);break;
      case 'wrong-workflow':wf.id=999;break;
      case 'signer-pending':jobs.jobs[1].status='in_progress';jobs.jobs[1].conclusion=null;break;
      case 'wrong-publisher':jobs.jobs[2].id=99;break;
      case 'wrong-attempt':jobs.jobs[2].run_attempt=2;break;
      case 'wrong-source':jobs.jobs[2].head_sha='9'.repeat(40);break;
      case 'extra-job':jobs.jobs.push(job('extra',99,s.runId));jobs.total_count++;break;
      case 'wrong-artifact':art.digest='sha256:'+'9'.repeat(64);break;
      case 'failed-ci':ur.conclusion='failure';break;
    }
    const bodies=new Map([[base,identity],[base+'/git/commits/'+s.sha,{sha:s.sha,tree:{sha:s.tree},message:s.subject}],
      [base+'/branches/fork-main',branch],[base+'/actions/runs?head_sha='+s.sha+'&event=push&per_page=100',runs],
      [base+'/actions/runs/101/attempts/1/jobs?per_page=100',{total_count:1,jobs:[job('Unit, verification, and static build',201,101)]}],
      [base+'/actions/runs/102/attempts/1/jobs?per_page=100',{total_count:1,jobs:[job('Windows unit, verification, and static build',202,102)]}],
      [base+'/actions/workflows/release-attestation.yml',wf],[runPath,release],[runPath+'/attempts/1/jobs?per_page=100',jobs],
      [runPath+'/artifacts?per_page=100',{total_count:1,artifacts:[art]}],[base+'/actions/artifacts/'+i.artifact.id,art]]);
    const expected={source:s,qualification:i.qualification,runId:s.runId,workflowId:s.workflowId,publishJobId:s.publishJobId,
      artifactId:i.artifact.id,transportSha:i.artifact.transportSha};
    const trace=[];
    return {expected,trace,get:async path=>{trace.push(path);assert.ok(bodies.has(path),'unexpected official path');return structuredClone(bodies.get(path));}};
  }
  const f=official(),result=await observePublisherRun(f.expected,f.get);
  assert.equal(result.result,'publisher-observation-only');assert.equal(result.publicationApproved,false);
  assert.equal(result.publishJobId,34);assert.equal(result.signerJobId,33);assert.equal(result.buildJobId,32);
  assert.equal(f.trace.filter(p=>p.endsWith('attempts/1/jobs?per_page=100')).length,5,
    'actual dual-CI re-observation twice and exact three-job publisher census once');
  for(const fault of ['duplicate','stale','wrong-workflow','signer-pending','wrong-publisher','wrong-attempt',
    'wrong-source','extra-job','wrong-artifact','failed-ci']){
    const bad=official(fault);await assert.rejects(observePublisherRun(bad.expected,bad.get),undefined,fault);
  }
});

test('actual rollback guard mutations would roll back on unknown/concurrent/missing identity',async()=>{
  const url=new URL('../verification/release-auto-publisher/controller.mjs',import.meta.url);
  const source=readFileSync(url,'utf8').replaceAll('\r\n','\n');
  for(const [from,to,scenario] of [
    ['!currentCandidate(post) || !knownMismatch(post)','!currentCandidate(post)','unknown-bytes'],
    ['!currentCandidate(preRollback) || !availableRollback(preRollback,baseline)','!availableRollback(preRollback,baseline)','concurrent-before-rollback'],
    ['!currentCandidate(preRollback) || !availableRollback(preRollback,baseline)','!currentCandidate(preRollback)','missing-rollback'],
  ]){
    assert.equal(source.split(from).length,2,'unique rollback mutation target');
    const changed=source.replace(from,to).replace(/from '(\.\.\/[^']+)'/g,(_,p)=>`from '${new URL(p,url)}'`);
    const mutant=(await import('data:text/javascript;base64,'+Buffer.from(changed).toString('base64'))).runFixtureRelease;
    const i=input(),a=adapter(i,()=>{},scenario);
    assert.equal((await mutant(i,a)).result,'rollback-verified-fixture');assert.ok(a.trace.includes('rollback'));
  }
});

test('the same fixture adapter cannot retry a successful or uncertain attempt',async()=>{
  for(const scenario of ['success','upload-unknown']){
    const i=input(),a=adapter(i,()=>{},scenario);
    await runFixtureRelease(i,a);
    await assert.rejects(runFixtureRelease(i,a),/already consumed/);
    assert.equal(a.trace.filter(x=>x==='upload').length,1);
  }
  // Two concurrent invocations may both finish local observation, but only
  // one crosses the upload boundary in the shared in-process fixture.
  const i=input(),a=adapter(i);
  const settled=await Promise.allSettled([runFixtureRelease(i,a),runFixtureRelease(i,a)]);
  assert.equal(settled.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(a.trace.filter(x=>x==='upload').length,1);
});
