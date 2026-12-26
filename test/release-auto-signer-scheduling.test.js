import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projectSignerJobs} from '../verification/release-auto-publisher/signer-job-census.mjs';
import {observeBuildArtifact} from '../verification/release-attestation-workflow/live-artifact-binding.mjs';

const source='d82ab82cb38b0fabb8c41589dd697ef089d822e2',runId=51973311909;
const env={BUILD_RUN_ID:String(runId),SOURCE_SHA:source};
const repo='/repos/altsun/manga-translator',runPath=repo+'/actions/runs/'+runId;
const jobsPath=runPath+'/attempts/1/jobs?per_page=100';
const ids={build:160692937828,attest:160693778654,publish:160693850138};
const job=(name,i)=>({id:ids[name]??(100+i),name,run_id:runId,run_attempt:1,head_sha:source,
  status:name==='build'?'completed':name==='attest'?'in_progress':'queued',conclusion:name==='build'?'success':null});
const invoke=(rows,total=rows.length,fn=projectSignerJobs)=>fn(async path=>{
  assert.equal(path,jobsPath);return {jobs:structuredClone(rows),total_count:total};
},env)(jobsPath);
const goodTwo=[job('build',0),job('attest',1)],goodThree=[...goodTwo,job('publish',2)];

test('historical late dependency witness, not an at-time raw jobs receipt',async()=>{
  // Actual provider job timing: the publish job did not exist until after
  // signer refusal. Reconstruct the plausible earlier job view as a fixture.
  const observed={buildCreated:'2026-12-26T16:11:21Z',buildCompleted:'2026-12-26T16:13:31Z',
    signerCreated:'2026-12-26T16:13:31Z',signerStarted:'2026-12-26T16:13:33Z',
    signerRefused:'2026-12-26T16:13:40.394Z',signerCompleted:'2026-12-26T16:13:42Z',
    publishCreated:'2026-12-26T16:13:42Z'};
  assert.ok(Date.parse(observed.buildCompleted)<=Date.parse(observed.signerStarted));
  assert.ok(Date.parse(observed.publishCreated)>Date.parse(observed.signerRefused));
  assert.deepEqual(await invoke(goodTwo),{total_count:2,jobs:goodTwo});
  for(const status of ['queued','waiting','pending','requested']){
    const rows=[...goodTwo,{...goodThree[2],status}];
    assert.deepEqual(await invoke(rows),{total_count:2,jobs:goodTwo});
  }
  // At signer time a completed/skipped publisher is not valid evidence.
  await assert.rejects(invoke([...goodTwo,{...goodThree[2],status:'completed',conclusion:'skipped'}]));
});

test('bounded independent signer projection oracle: exact two or inactive third only',async()=>{
  // Expected labels are assigned directly to the input families, not by
  // running or translating the implementation predicate.
  const shapes=[
    {names:['build','attest'],valid:true}, {names:['attest','build'],valid:true},
    {names:['build','attest','publish'],valid:true,publisher:true},
    {names:['publish','attest','build'],valid:true,publisher:true},
    {names:[],valid:false},{names:['build'],valid:false},
    {names:['build','foreign'],valid:false},{names:['build','build'],valid:false},
    {names:['build','attest','foreign'],valid:false},{names:['build','publish','publish'],valid:false},
    {names:['build','attest','publish','foreign'],valid:false},{names:['build','attest','foreign','other'],valid:false}
  ];
  const statuses=[['queued',true],['waiting',true],['pending',true],['requested',true],
    ['in_progress',false],['completed',false],['skipped',false]];
  const identities=['exact','duplicate','foreign-run','stale-attempt','stale-source','zero-id','noninteger-id'];
  let worlds=0,accepted=0,denied=0;
  for(const shape of shapes){
    const publisherStates=shape.names.includes('publish')?statuses:[['queued',true]];
    for(const [status,inactive] of publisherStates)
      for(const conclusion of shape.names.includes('publish')?[null,'success','failure']:[null])
        for(const identity of identities)
          for(const countDelta of [-1,0,1]){
            if(!shape.names.length&&identity!=='exact'||shape.names.length<2&&identity==='duplicate')continue;
            const rows=shape.names.map((name,i)=>job(name,i));
            // Duplicate names are tested separately from duplicate IDs.
            for(let i=0;i<rows.length;i++)rows[i].id=1000+i;
            for(const row of rows)if(row.name==='publish')Object.assign(row,{status,conclusion});
            if(identity==='duplicate')rows.at(-1).id=rows[0].id;
            if(identity==='foreign-run')rows.at(-1).run_id=runId+1;
            if(identity==='stale-attempt')rows.at(-1).run_attempt=2;
            if(identity==='stale-source')rows.at(-1).head_sha='a'.repeat(40);
            if(identity==='zero-id')rows.at(-1).id=0;
            if(identity==='noninteger-id')rows.at(-1).id=1.5;
            worlds++;
            const shouldAccept=shape.valid===true&&identity==='exact'&&countDelta===0&&
              (!shape.publisher||inactive&&conclusion===null);
            if(shouldAccept){
              const result=await invoke(rows,rows.length+countDelta);
              assert.deepEqual(result,{total_count:2,jobs:rows.filter(row=>row.name==='build'||row.name==='attest')});accepted++;
            }else{await assert.rejects(invoke(rows,rows.length+countDelta));denied++;}
          }
  }
  assert.equal(accepted,10);assert.equal(worlds,denied+accepted);assert.ok(denied>1000);
  console.log(JSON.stringify({signerSchedulingWorlds:worlds,accepted,denied}));
});

test('unchanged original artifact observation rejects bad producer/artifact after projection',async()=>{
  const tree='2'.repeat(40),transport='3deb813d26e8ff006eeaf1db050787a9fceb225a70816d7cffbdc9ebe4cc8930',artifactId=17921094784;
  const expected={sourceSha:source,sourceTree:tree,transportSha:transport,runId,artifactId};
  const workflow={id:9876,path:'.github/workflows/release-attestation.yml',state:'active'};
  const rawRun={id:runId,run_attempt:1,workflow_id:workflow.id,path:workflow.path,repository:{id:1469579118},head_repository:{id:1469579118},head_branch:'fork-main',head_sha:source,event:'push',status:'in_progress',conclusion:null};
  const branch={name:'fork-main',protected:true,commit:{sha:source,commit:{tree:{sha:tree}}}};
  const artifact={id:artifactId,name:'release-attestation-subject',expired:false,size_in_bytes:100,digest:'sha256:'+transport,
    workflow_run:{id:runId,repository_id:1469579118,head_repository_id:1469579118,head_branch:'fork-main',head_sha:source}};
  async function run(rows,change){
    const j=structuredClone(rows),a=structuredClone(artifact);
    if(change==='build-failed')j.find(x=>x.name==='build').conclusion='failure';
    if(change==='signer-failed')Object.assign(j.find(x=>x.name==='attest'),{status:'completed',conclusion:'failure'});
    if(change==='artifact-expired')a.expired=true;
    if(change==='artifact-digest')a.digest='sha256:'+'0'.repeat(64);
    const responses=new Map([[repo+'/actions/workflows/release-attestation.yml',workflow],
      [repo+'/branches/fork-main',branch],[runPath,rawRun],[jobsPath,{total_count:j.length,jobs:j}],
      [runPath+'/artifacts?per_page=100',{total_count:1,artifacts:[a]}],[repo+'/actions/artifacts/'+artifactId,a]]);
    return observeBuildArtifact(expected,projectSignerJobs(async path=>{
      assert.ok(responses.has(path));return structuredClone(responses.get(path));
    },env));
  }
  for(const rows of [goodTwo,goodThree]){
    const receipt=await run(rows);
    assert.equal(receipt.buildJobId,ids.build);assert.equal(receipt.signerJobId,ids.attest);
    assert.equal(receipt.signingApproved,false);assert.equal(receipt.publicationApproved,false);
    for(const bad of ['build-failed','signer-failed','artifact-expired','artifact-digest'])await assert.rejects(run(rows,bad));
  }
});

test('actual signer helper regressions and guard mutations killed on LF and CRLF',async()=>{
  const raw=readFileSync(new URL('../verification/release-auto-publisher/signer-job-census.mjs',import.meta.url),'utf8');
  const normalized=raw.replaceAll('\r\n','\n');
  const wrong=(key,value,rows=goodTwo)=>rows.map((j,i)=>i===rows.length-1?{...j,[key]:value}:j);
  const controls=[
    {from:'![2,3].includes(rows.length)',to:'rows.length!==3',rows:goodTwo,regression:true},
    {from:'||![2,3].includes(rows.length)',to:'',rows:[...goodThree,job('foreign',3)]},
    {from:'||r.total_count!==rows.length',to:'',rows:goodTwo,total:3},
    {from:'||new Set(rows.map(j=>j.id)).size!==rows.length',to:'',rows:wrong('id',goodTwo[0].id)},
    {from:'Number.isSafeInteger(j.id)&&j.id>0&&',to:'',rows:wrong('id',0)},
    {from:'String(j.run_id)===env.BUILD_RUN_ID&&',to:'',rows:wrong('run_id',runId+1)},
    {from:'j.run_attempt===1&&',to:'',rows:wrong('run_attempt',2)},
    {from:'&&j.head_sha===env.SOURCE_SHA',to:'',rows:wrong('head_sha','a'.repeat(40))},
    {from:"rows.filter(j=>j.name==='attest').length!==1",to:'false',rows:wrong('name','foreign')},
    {from:"!['queued','waiting','pending','requested'].includes(p.status)||",to:'',rows:wrong('status','in_progress',goodThree)},
    {from:'||p.conclusion!==null',to:'',rows:wrong('conclusion','success',goodThree)}
  ];
  let killed=0;
  for(const c of controls){
    const total=c.total??c.rows.length;
    if(c.regression)await invoke(c.rows,total);
    else await assert.rejects(invoke(c.rows,total));
    const bytes=new Set();
    for(const crlf of [false,true]){
      assert.equal(normalized.split(c.from).length,2,'mutation anchor is unique');
      const changed=normalized.replace(c.from,c.to);
      assert.notEqual(changed,normalized);
      const variant=crlf?changed.replaceAll('\n','\r\n'):changed;
      const encoded=Buffer.from(variant).toString('base64');
      assert.ok(!bytes.has(encoded));bytes.add(encoded);
      const mutant=await import('data:text/javascript;base64,'+encoded);
      if(c.regression)await assert.rejects(invoke(c.rows,total,mutant.projectSignerJobs));
      else await invoke(c.rows,total,mutant.projectSignerJobs);
      killed++;
    }
    assert.equal(bytes.size,2);
  }
  assert.equal(killed,22);
});
