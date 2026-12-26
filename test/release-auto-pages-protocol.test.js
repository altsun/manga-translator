import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pagesProtocol,pagesTarget } from '../verification/release-auto-publisher/pages-adapter.mjs';

const old='573d8a62-54d0-43c6-984d-2fd0ff0b9734',next='01234567-1234-1234-1234-0123456789ab';
const api='https://api.cloudflare.com/client/v4/accounts/ec172c1b004ae8ef507d8b0c3c46afda/pages/projects/manga-translator-altsun';
const base='https://manga-translator-altsun.pages.dev';
const deployment=(id,stamp)=>({id,environment:'production',latest_stage:{name:'deploy',status:'success'},
  deployment_trigger:{metadata:{branch:'fork-main',commit_hash:stamp.repeat(40)}},uses_functions:false,
  url:'https://a123.manga-translator-altsun.pages.dev'});
function fixture(mutate=()=>{}) {
  let current=next;const calls=[];
  const row=()=>({id:'39a6934f-4459-4c33-a403-28e2c0c6f926',name:'manga-translator-altsun',
    subdomain:'manga-translator-altsun.pages.dev',production_branch:'fork-main',uses_functions:false,
    source:{type:'github',config:{repo_id:'1469579118',owner:'altsun',repo_name:'manga-translator',
      production_deployments_enabled:false}},canonical_deployment:deployment(current,current===next?'2':'1')});
  const transport={kind:'offline-pages-transport-fixture',request:async request=>{
    calls.push(request);const {method,url}=request;let r;
    if(url===api)r={result:row()};
    else if(url===api+'/deployments/'+old)r={result:deployment(old,'1')};
    else if(url===api+'/deployments/'+old+'/rollback'&&method==='POST'){current=old;r={result:deployment(old,'1')};}
    else if(url===base+'/')return {url,status:200,bytes:Buffer.from('x'),headers:{
      'cross-origin-opener-policy':'same-origin','cross-origin-embedder-policy':'require-corp'}};
    else throw Error('unexpected fixture URL');
    mutate(r.result);
    return {url,status:200,bytes:Buffer.from(JSON.stringify({success:true,errors:[],...r}))};
  }};
  return {protocol:pagesProtocol(transport),calls};
}

test('exact fixed provider target, separate public transport and one confirmed rollback',async()=>{
  const {protocol,calls}=fixture();
  const prior=await protocol.current();assert.deepEqual(prior.project,{...pagesTarget,gitAutoDeployOff:true});
  assert.equal(prior.canonical.id,next);
  const p=await protocol.served(base,[{path:'index.html',bytes:Buffer.from('irrelevant expectation')}]);
  const expected=createHash('sha256').update('manga-public-served-v1\n10:index.html:1:x').digest('hex');
  assert.equal(p.servedDigest,expected);assert.equal(p.headersVerified,true);
  assert.equal((await protocol.rollback({currentId:next,baselineId:old})).deploymentId,old);
  assert.equal((await protocol.current()).canonical.id,old);
  assert.equal(calls.filter(x=>x.method==='POST').length,1);
  for(const c of calls)assert.equal(c.credentialClass,c.url.startsWith(api)?'pages-account-edit':'none');
  assert.equal(calls.every(c=>c.redirect==='error'&&c.timeoutMs===15000),true);
});
test('literal negative controls: wrong project, auto-deploy, wrong branch, functions, status, immutable host',async()=>{
  for(const mutate of [p=>p.id='other',p=>p.source.config.production_deployments_enabled=true,
    p=>p.canonical_deployment.deployment_trigger.metadata.branch='other',p=>p.uses_functions=true,
    p=>p.canonical_deployment.latest_stage.status='failure',p=>p.canonical_deployment.url='https://wrong.invalid']){
    const {protocol,calls}=fixture(mutate);
    await assert.rejects(protocol.current());assert.equal(calls.filter(c=>c.method==='POST').length,0);
  }
  const {protocol,calls}=fixture();
  await assert.rejects(protocol.rollback({currentId:old,baselineId:next}));
  await assert.rejects(protocol.served('https://other.invalid',[{path:'index.html'}]));
  await assert.rejects(protocol.served(base,[{path:'src/../x'}]));
  assert.equal(calls.filter(c=>c.method==='POST').length,0);
});

test('complete two-page census; literal absence, skipped-vs-failed, mutation and duplicate controls',async()=>{
  const candidate='1'.repeat(40);
  const row=(n,source='2'.repeat(40),extra={})=>({
    id:'12345678-1234-1234-1234-'+String(n).padStart(12,'0'),
    project_id:pagesTarget.projectId,project_name:pagesTarget.projectName,environment:'production',
    deployment_trigger:{type:'ad_hoc',metadata:{branch:'fork-main',commit_hash:source,commit_dirty:false}},
    is_skipped:false,latest_stage:{name:'deploy',status:'success'},...extra
  });
  function make(mode='positive') {
    const rows=Array.from({length:21},(_,i)=>row(i));
    let count=0;const requests=[];
    if(mode==='failed')rows[20]=row(20,candidate,{latest_stage:{name:'deploy',status:'failure'}});
    if(['skipped','not-idle','wrong-skip-reason'].includes(mode))rows[20]=row(20,candidate,{is_skipped:true,skip_reason:'production_deployments_disabled',
      deployment_trigger:{type:'github:push',metadata:{branch:'fork-main',commit_hash:candidate,commit_dirty:false}},
      latest_stage:{name:'queued',status:'idle'},stages:['queued','initialize','clone_repo','build','deploy'].map(name=>({name,status:'idle'}))});
    if(mode==='not-idle')rows[20].stages[4].status='active';
    if(mode==='wrong-skip-reason')rows[20].skip_reason='preview_deployments_disabled';
    const transport={kind:'offline-pages-transport-fixture',request:async ({method,url})=>{
      requests.push(url);assert.equal(method,'GET');
      const page=Number(new URL(url).searchParams.get('page'));
      assert.equal(url,api+'/deployments?page='+page+'&per_page=20');
      const list=structuredClone(rows.slice((page-1)*20,page*20));
      if(mode==='duplicate'&&page===2)list[0]=rows[0];
      if(mode==='changing'&&++count===4)list[0].id=row(22).id;
      if(mode==='unknown-status'&&page===2)list[0].latest_stage.status='unknown';
      const info={page,per_page:20,count:list.length,total_count:mode==='denominator'&&page===2?22:21,total_pages:2};
      if(mode==='missing-info')delete info.total_count;
      return {url,status:200,bytes:Buffer.from(JSON.stringify({success:true,errors:[],result_info:info,result:list}))};
    }};
    return {protocol:pagesProtocol(transport),requests};
  }
  for(const [mode,expected] of [['positive',false],['failed',true],['skipped',false],['not-idle',true],['wrong-skip-reason',true]]){
    const {protocol,requests}=make(mode);
    const o=await protocol.stableCensus(candidate);
    assert.equal(o.rows.length,21);assert.equal(o.priorCandidateDeployment,expected);assert.equal(requests.length,4);
  }
  for(const mode of ['duplicate','changing','unknown-status','denominator','missing-info']){
    const {protocol}=make(mode);await assert.rejects(protocol.stableCensus(candidate));
  }
});
