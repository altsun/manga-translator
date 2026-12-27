import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPublisherEntry} from '../verification/release-auto-publisher/live-publisher.mjs';
import {childDiagnostic,createDiagnostic,fixedError} from '../verification/release-auto-publisher/diagnostics.mjs';
import {makePagesTransport} from '../verification/release-auto-publisher/live-transport.mjs';
import {pagesProtocol} from '../verification/release-auto-publisher/pages-adapter.mjs';

const canary='fixture-secret-not-real-123456789';
const malicious=()=>Object.assign(Error(canary),{stack:canary,stderr:canary,stdout:canary,headers:{Authorization:canary},
  cause:Error(canary),url:'https://fixture.invalid/'+canary,env:{CLOUDFLARE_API_TOKEN:canary}});
const fixedPhases=[
  'HOSTED_CONTEXT','LOCAL_SOURCE','WORKFLOW_JOB_CENSUS','VERSION_CI_RECHECK',
  'PUBLISHER_RUN_OBSERVATION','PAGES_CANONICAL_BASELINE','PRIOR_BRIDGE','CANDIDATE_BRIDGE',
  'CANDIDATE_MANIFEST','PROVIDER_CENSUS','UPLOADER_TOOLCHAIN','FINAL_PREFLIGHT',
  'UPLOAD','POST_UPLOAD','BEFORE_ROLLBACK','ROLLBACK','AFTER_ROLLBACK'
];
test('actual entrypoint boundary emits only fixed enum for each independently labeled failing phase',async()=>{
  for(const phase of fixedPhases){
    let calls=0;const log=[];
    const ok=await runPublisherEntry({CLOUDFLARE_API_TOKEN:canary},{run:async(_env,d)=>{
      calls++;d.mark(phase,'IDENTITY');throw malicious();
    },emit:x=>log.push(x)});
    assert.equal(ok,false);assert.equal(calls,1);
    assert.deepEqual(log,[JSON.stringify({result:'hold',phase,category:'IDENTITY'})]);
    assert.ok(!log[0].includes(canary));
  }
  const log=[];assert.equal(await runPublisherEntry({}, {run:async(_e,d)=>{d.mark(canary,canary);throw malicious();},emit:x=>log.push(x)}),false);
  assert.deepEqual(log,[JSON.stringify({result:'hold',phase:'HOSTED_CONTEXT',category:'INTERNAL'})]);
  assert.equal(await runPublisherEntry({}, {run:async()=>{},emit:()=>assert.fail('unexpected diagnostic')}),true);
});
test('real hosted CLI and source-boundary failure remain inert with secret canaries',async()=>{
  const path=fileURLToPath(new URL('../verification/release-auto-publisher/live-publisher.mjs',import.meta.url));
  const env={PATH:process.env.PATH??'',SYSTEMROOT:process.env.SYSTEMROOT??'',GITHUB_TOKEN:canary,CLOUDFLARE_API_TOKEN:canary,GH_TOKEN:canary};
  const bad=spawnSync(process.execPath,[path],{env,encoding:'utf8',timeout:10000});
  assert.equal(bad.status,1);assert.equal(bad.stdout,'');
  assert.deepEqual(JSON.parse(bad.stderr),{result:'hold',phase:'HOSTED_CONTEXT',category:'IDENTITY'});
  const sha='a'.repeat(40),tree='b'.repeat(40),before='c'.repeat(40),hash='d'.repeat(64);
  Object.assign(env,{GITHUB_REPOSITORY:'altsun/manga-translator',GITHUB_REPOSITORY_ID:'1469579118',GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/fork-main',
    GITHUB_REF_PROTECTED:'true',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:sha,GITHUB_RUN_ID:'12',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_JOB:'publish',
    MANGA_RELEASE_AUTOMATION_ENABLED:'true',MANGA_RELEASE_PRODUCTION_ENABLED:'true',
    GITHUB_WORKFLOW_REF:'altsun/manga-translator/.github/workflows/release-attestation.yml@refs/heads/fork-main',GITHUB_WORKFLOW_SHA:sha,
    ARTIFACT_ID:'1',BUILD_RUN_ID:'12',BUILD_ATTEMPT:'1',SOURCE_SHA:sha,SOURCE_TREE:tree,BASELINE_SHA:before,RELEASE_VERSION:'7.8.9',BASELINE_VERSION:'7.8.8',
    TRANSPORT_SHA:hash,SUBJECT_SHA:hash,UBUNTU_RUN:'1',UBUNTU_ATTEMPT:'1',UBUNTU_JOB:'1',WINDOWS_RUN:'2',WINDOWS_ATTEMPT:'1',WINDOWS_JOB:'2',
    GITHUB_WORKSPACE:process.cwd(),RUNNER_TEMP:join(tmpdir(),canary,'missing-runner-temp')});
  const log=[];assert.equal(await runPublisherEntry(env,{emit:x=>log.push(x)}),false);
  assert.deepEqual(log,[JSON.stringify({result:'hold',phase:'LOCAL_SOURCE',category:'IDENTITY'})]);
});
test('only strict bounded child receipt vocabulary crosses bridge, no raw stderr',()=>{
  const good=JSON.stringify({category:'ATTESTATION',phase:'CANDIDATE_ATTESTATION',schema:'manga-release-diagnostic-v1'});
  const d=createDiagnostic();d.mark('CANDIDATE_BRIDGE','ASSET_TRANSPORT');
  assert.deepEqual(d.hold(childDiagnostic(Buffer.from(good+'\n'))),{result:'hold',phase:'CANDIDATE_BRIDGE',category:'ATTESTATION',bridgePhase:'CANDIDATE_ATTESTATION'});
  for(const raw of [canary,good+'\n'+canary,' '.repeat(257)+good,good.replace('ATTESTATION',canary),
    good.replace('"phase":','"extra":1,"phase":'),good.replace('"phase":','"phase":"REQUEST","phase":'),
    good.replace('manga-release-diagnostic-v1',canary),JSON.stringify({schema:'manga-release-diagnostic-v1',phase:'REQUEST',category:'REQUEST',stderr:canary})]){
    assert.equal(childDiagnostic(raw),null);
  }
  assert.deepEqual(d.hold(fixedError(canary,canary)),{result:'hold',phase:'CANDIDATE_BRIDGE',category:'INTERNAL'});
});
test('actual provider transport and envelope classify HTTP/request/identity/malformed without raw errors or retry',async()=>{
  const url='https://manga-translator-altsun.pages.dev/';
  const cfg={method:'GET',url,maxBytes:128,redirect:'error',timeoutMs:15000,credentialClass:'none'};
  const d=createDiagnostic();d.mark('PAGES_CANONICAL_BASELINE','IDENTITY');
  for(const [status,responseUrl,category] of [[401,url,'HTTP_4XX'],[503,url,'HTTP_5XX'],[302,url,'HTTP_OTHER'],[200,url+'?'+canary,'IDENTITY']]){
    let calls=0;
    const t=makePagesTransport(canary,async()=>{calls++;const r=new Response(canary,{status});Object.defineProperty(r,'url',{value:responseUrl});return r;});
    await assert.rejects(t.request(cfg),e=>{assert.deepEqual(d.hold(e),{result:'hold',phase:'PAGES_CANONICAL_BASELINE',category});return true;});
    assert.equal(calls,1);
  }
  for(const response of [null,{status:'200'},{status:200,url,redirected:false,body:{}},{status:200,url,redirected:false,body:{},headers:{}}]){
    let calls=0;const t=makePagesTransport(canary,async()=>{calls++;return response;});
    await assert.rejects(t.request(cfg),e=>{assert.deepEqual(d.hold(e),{result:'hold',phase:'PAGES_CANONICAL_BASELINE',category:'MALFORMED_RESPONSE'});return true;});
    assert.equal(calls,1);
  }
  let calls=0;const t=makePagesTransport(canary,async()=>{calls++;throw malicious();});
  await assert.rejects(t.request(cfg),e=>{assert.deepEqual(d.hold(e),{result:'hold',phase:'PAGES_CANONICAL_BASELINE',category:'REQUEST'});return true;});
  assert.equal(calls,1);
  for(const [body,category] of [[canary,'MALFORMED_RESPONSE'],[JSON.stringify({success:false,errors:[{message:canary}]}),'PROVIDER_REJECTED']]){
    const protocol=pagesProtocol({kind:'offline-pages-transport-fixture',request:async req=>({status:200,url:req.url,bytes:Buffer.from(body)})});
    await assert.rejects(protocol.current(),e=>{assert.deepEqual(d.hold(e),{result:'hold',phase:'PAGES_CANONICAL_BASELINE',category});return true;});
  }
});
test('actual Python bridge diagnostic receipt and canaries normal/-O',
  {skip:process.platform!=='linux'?'Linux hosted Python bridge':false,timeout:30000},()=>{
  const script=fileURLToPath(new URL('../verification/release-auto-publisher/check-diagnostics.py',import.meta.url));
  const env={PATH:process.env.PATH??'',PYTHONDONTWRITEBYTECODE:'1',GH_TOKEN:canary,CLOUDFLARE_API_TOKEN:canary};
  const normal=execFileSync('python3',['-B',script],{env,encoding:'utf8',timeout:10000});
  const optimized=execFileSync('python3',['-B','-O',script],{env,encoding:'utf8',timeout:10000});
  assert.equal(normal,optimized);assert.ok(!normal.includes(canary));
  const r=JSON.parse(normal);assert.equal(r.phases,9);assert.equal(r.controls,5);assert.equal(r.cli,2);
});

test('actual diagnostic sanitizer bounded enum matrix and guard mutations, LF/CRLF',async()=>{
  // Independent literal public contract, not derived from module's arrays.
  const phases=[...fixedPhases,'ASSET_INITIAL_CHECK','ASSET_UPLOAD','ASSET_REGISTER','ASSET_FINAL_CHECK'];
  const categories=['IDENTITY','REQUEST','HTTP_4XX','HTTP_5XX','HTTP_OTHER','MALFORMED_RESPONSE','PROVIDER_REJECTED',
    'MISSING_SET_NONEMPTY','ASSET_TRANSPORT','TOOLCHAIN','ATTESTATION','MATERIALIZATION','INTERNAL'];
  let worlds=0;
  for(const phase of [...phases,canary])for(const category of [...categories,canary]){
    const log=[];
    await runPublisherEntry({}, {run:async(_env,d)=>{d.mark(phase,category);throw malicious();},emit:x=>log.push(x)});
    const expected={result:'hold',phase:phase===canary?'HOSTED_CONTEXT':phase,
      category:phase===canary||category===canary?'INTERNAL':category};
    assert.deepEqual(log,[JSON.stringify(expected)]);worlds++;
  }
  assert.equal(worlds,308);
  const {readFileSync}=await import('node:fs');
  const raw=readFileSync(new URL('../verification/release-auto-publisher/diagnostics.mjs',import.meta.url),'utf8');
  const source=raw.replaceAll('\r\n','\n');
  const controls=[
    {from:"phase=phases.includes(p)?p:'HOSTED_CONTEXT';",to:'phase=p;',case:'phase'},
    {from:"fallback=phases.includes(p)&&categories.includes(c)?c:'INTERNAL';",to:'fallback=c;',case:'category'},
    {from:'category:tagged?.category??fallback',to:'category:error.message',case:'message'},
    {from:"if(s!==exact&&s!==exact+'\\n')return null;",to:'if(false)return null;',case:'duplicate'},
    {from:'if(Buffer.byteLength(stderr)>256)return null;',to:'if(false)return null;',case:'bound'},
  ];
  let mutants=0;
  for(const c of controls){
    assert.equal(source.split(c.from).length,2,'mutation anchor unique');
    const changed=source.replace(c.from,c.to);assert.notEqual(changed,source);
    const seen=new Set();
    for(const crlf of [false,true]){
      const variant=crlf?changed.replaceAll('\n','\r\n'):changed;
      const data=Buffer.from(variant).toString('base64');assert.ok(!seen.has(data));seen.add(data);
      const m=await import('data:text/javascript;base64,'+data);
      if(c.case==='duplicate'){
        const raw='{"category":"REQUEST","phase":"REQUEST","phase":"REQUEST","schema":"manga-release-diagnostic-v1"}';
        assert.equal(childDiagnostic(raw),null);assert.ok(m.childDiagnostic(raw));
      }else if(c.case==='bound'){
        // The size guard is a resource invariant, not just acceptance.
        // Observe whether the parser is invoked on oversized input even
        // though exact canonical syntax would later reject that input.
        const raw=' '.repeat(300)+'{"category":"REQUEST","phase":"REQUEST","schema":"manga-release-diagnostic-v1"}';
        const parse=JSON.parse;let calls=0;
        try{
          JSON.parse=(...args)=>{calls++;return parse(...args);};
          assert.equal(childDiagnostic(raw),null);assert.equal(calls,0);
          assert.equal(m.childDiagnostic(raw),null);assert.equal(calls,1);
        }finally{JSON.parse=parse;}
      }else{
        const d=m.createDiagnostic();d.mark(c.case==='phase'?canary:'HOSTED_CONTEXT',c.case==='category'?canary:'IDENTITY');
        assert.ok(JSON.stringify(d.hold(malicious())).includes(canary));
      }
      mutants++;
    }
    assert.equal(seen.size,2);
  }
  assert.equal(mutants,10);
  console.log(JSON.stringify({diagnosticWorlds:worlds,mutationExecutions:mutants,killed:10,survivors:0}));
});

test('prior HTTP correlation strict canonical receipt; exact status, origin, bounded index and UTC only',async()=>{
  const at='2026-12-27T00:38:56.123Z';
  const receipt=(http,category,phase='PRIOR_PUBLIC_BYTES')=>JSON.stringify({category,http,phase,schema:'manga-release-diagnostic-v2'});
  const d=createDiagnostic();d.mark('PRIOR_BRIDGE','ATTESTATION');
  let worlds=0;
  // Independent literal classification and domain, with valid and invalid edges.
  for(const status of [99,100,302,399,400,403,404,429,499,500,503,599,600,'403'])
    for(const origin of ['canonical','immutable',canary])
      for(const inventoryIndex of [-1,0,1,126,127,1.5,'0'])
        for(const category of ['HTTP_OTHER','HTTP_4XX','HTTP_5XX','REQUEST']){
          const http={at,inventoryIndex,origin,status};
          const parsed=childDiagnostic(receipt(http,category)+'\n');
          const validStatus=[100,302,399,400,403,404,429,499,500,503,599].includes(status);
          const expectedCategory=[100,302,399].includes(status)?'HTTP_OTHER':[400,403,404,429,499].includes(status)?'HTTP_4XX':'HTTP_5XX';
          const good=validStatus&&['canonical','immutable'].includes(origin)&&[0,1,126].includes(inventoryIndex)&&category===expectedCategory;
          assert.equal(!!parsed,good);
          if(good)assert.deepEqual(d.hold(parsed),{result:'hold',phase:'PRIOR_BRIDGE',category,bridgePhase:'PRIOR_PUBLIC_BYTES',http});
          worlds++;
        }
  const valid={at,inventoryIndex:0,origin:'canonical',status:403};
  const raw=receipt(valid,'HTTP_4XX');
  for(const bad of [
    receipt({...valid,at:'2026-02-30T00:00:00.000Z'},'HTTP_4XX'),receipt({...valid,at:canary},'HTTP_4XX'),
    receipt({...valid,rayId:canary},'HTTP_4XX'),receipt(valid,'HTTP_4XX','CANDIDATE_ATTESTATION'),
    raw.replace('"status":403','"status":403,"status":403'),raw+'\n'+canary,
    raw.replace('"origin":"canonical"','"origin":"https://fixture.invalid/"'),raw.replace('diagnostic-v2','diagnostic-v1'),
    raw.replace('"inventoryIndex":0','"inventoryIndex":0.0')]){
    assert.equal(childDiagnostic(bad),null);
  }
  d.mark('CANDIDATE_BRIDGE','ATTESTATION');assert.ok(!('http' in d.hold(childDiagnostic(raw))));
  // Guard mutations are nonvacuous: each independent invalid receipt becomes
  // admitted by exactly the targeted weakened guard.
  const {readFileSync}=await import('node:fs');
  const source=readFileSync(new URL('../verification/release-auto-publisher/diagnostics.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const mutants=[
    ["http.inventoryIndex>=127","http.inventoryIndex>=128",receipt({...valid,inventoryIndex:127},'HTTP_4XX')],
    ["!['canonical','immutable'].includes(http.origin)","false",receipt({...valid,origin:canary},'HTTP_4XX')],
    ["o.phase!=='PRIOR_PUBLIC_BYTES'","false",receipt(valid,'HTTP_4XX','CANDIDATE_ATTESTATION')],
    ["return category===(http.status>=500?'HTTP_5XX':http.status>=400?'HTTP_4XX':'HTTP_OTHER');","return true;",receipt(valid,'HTTP_5XX')],
    ["new Date(http.at).toISOString()!==http.at","false",receipt({...valid,at:'2026-02-30T00:00:00.000Z'},'HTTP_4XX')],
  ];
  let killed=0;
  for(const [from,to,bad] of mutants){
    assert.equal(source.split(from).length,2);assert.equal(childDiagnostic(bad),null);
    for(const crlf of [false,true]){
      const changed=source.replace(from,to);
      const mod=await import('data:text/javascript;base64,'+Buffer.from(crlf?changed.replaceAll('\n','\r\n'):changed).toString('base64'));
      assert.ok(mod.childDiagnostic(bad));killed++;
    }
  }
  assert.equal(worlds,1176);assert.equal(killed,10);
  console.log(JSON.stringify({publicHttpWorlds:worlds,mutantsKilled:killed}));
});
test('actual prior reconstruction correlation and fail-closed reader, offline normal/-O',
  {skip:process.platform!=='linux'?'Linux hosted Python bridge':false,timeout:30000},()=>{
    const script=fileURLToPath(new URL('../verification/release-auto-publisher/check-public-http-diagnostics.py',import.meta.url));
    const env={PATH:process.env.PATH??'',PYTHONDONTWRITEBYTECODE:'1'};
    const normal=execFileSync('python3',['-B',script],{env,encoding:'utf8',timeout:10000});
    const optimized=execFileSync('python3',['-B','-O',script],{env,encoding:'utf8',timeout:10000});
    assert.equal(normal,optimized);
    assert.deepEqual(JSON.parse(normal),{actualReaderControls:2,maxIndexAndStaleControls:3,negativeControls:7,pythonMutantsKilled:3,reconstructWorlds:36});
});
