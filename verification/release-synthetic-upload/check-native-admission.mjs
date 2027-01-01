import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as actual from "./native-admission.mjs";

// Independent literal fixtures; no import of controller constants or
// expected route builder. All request destinations are explicit.
const repo=1469579118, owner={id:23631165,login:"altsun"};
const prefix="/repos/altsun/manga-translator", branch="fork-main";
const wf=".github/workflows/release-synthetic-upload.yml", envName="manga-mt-upload-rehearsal-20270101-01";
const tag="mana-mt-upload-rehearsal-20270101-01", name="synthetic-upload-rehearsal-marker.json";
const source="1".repeat(40), markerCommit="2".repeat(40), treeSha="3".repeat(40), genesis="4".repeat(40), reservation="5".repeat(40);
const now=Date.parse("2027-01-01T00:05:00Z"), issued=now-10000, expiry=now+10000;
const marker=Buffer.from('{"schema":1,"purpose":"synthetic-upload-rehearsal","id":"20270101-01"}\n');
const workflowBytes=Buffer.from("synthetic source fixture, not an active workflow\n");
const hash=x=>createHash("sha256").update(x).digest("hex");
const raw=x=>Buffer.from(JSON.stringify(x)+"\n");
const identity={id:repo,full_name:"altsun/manga-translator"};
const routeRun=prefix+"/actions/runs/74", routeEnv=prefix+"/environments/"+envName;
const mainPath=prefix+"/git/ref/heads/fork-main";
const routes=[
  prefix,mainPath,prefix+"/actions/workflows/82",prefix+"/contents/"+wf+"?ref="+source,routeRun,
  routeRun+"/attempts/1/jobs?per_page=10&page=1",routeRun+"/artifacts?per_page=10&page=1",
  routeEnv,routeEnv+"/deployment-branch-policies?per_page=10&page=1",routeRun+"/approvals",
  prefix+"/git/ref/tags/"+tag,prefix+"/git/commits/"+markerCommit,prefix+"/git/trees/"+treeSha,
  prefix+"/releases/85",prefix+"/releases/85/assets?per_page=100&page=1",prefix+"/releases?per_page=100&page=1",
  mainPath,routeRun
];
const grantBase={kind:"mt-synthetic-native-admission-v1",repositoryId:repo,ownerId:owner.id,
  sourceSha:source,workflowId:82,workflowDigest:hash(workflowBytes),environmentId:77,
  environmentUpdatedAt:"2027-01-01T07:00:00.123456789+07:00",draftId:85,tagCommit:markerCommit,
  markerTree:treeSha,ledgerGenesis:genesis,issuedAt:issued,expiresAt:expiry,nonce:"a".repeat(64),
  ownerAcceptsRepoWideResidual:true,ownerAttestsAdminBypassDisabled:true,actualWriterRole:"UNKNOWN"};
function fixture(options={}){
  const g={...grantBase,...options.grant};
  const grantBytes=raw(g);
  const m={kind:"mt-synthetic-native-manifest-v1",grantSha:hash(grantBytes),runId:74,attempt:1,
    markerArtifactId:83,markerSha:hash(marker),markerSize:marker.length,...options.manifest};
  const manifestBytes=raw(m);
  const markerDigest="sha256:"+hash(marker),manifestDigest="sha256:"+hash(manifestBytes);
  const approvalSha=hash(Buffer.from(JSON.stringify([hash(grantBytes),hash(manifestBytes),84,manifestDigest,83,markerDigest,74,1,76,77])));
  const art=(id,name,size,digest)=>({id,name,size_in_bytes:size,expired:false,digest,
    workflow_run:{id:74,repository_id:repo,head_repository_id:repo,head_sha:source}});
  const run={id:74,workflow_id:82,run_attempt:1,event:"workflow_dispatch",path:wf,head_sha:source,head_branch:branch,
    status:"in_progress",conclusion:null,created_at:"2027-01-01T00:04:55Z",updated_at:"2027-01-01T00:04:59.999999999Z",
    actor:{...owner},triggering_actor:{...owner},repository:{...identity},head_repository:{...identity}};
  const job=(id,name,status,conclusion)=>({id,name,status,conclusion,run_id:74,run_attempt:1,head_sha:source});
  const draft={id:85,tag_name:tag,target_commitish:markerCommit,draft:true,immutable:false,prerelease:false,
    name:"Synthetic marker upload rehearsal (never publish)",body:"Synthetic-only marker; no application artifact or release authority.",assets:[]};
  const blob=createHash("sha1").update(Buffer.from("blob "+marker.length+"\0")).update(marker).digest("hex");
  const objects=[{...identity,owner:{...owner},private:false,fork:true,archived:false,disabled:false,default_branch:branch},
    {ref:"refs/heads/fork-main",object:{type:"commit",sha:source}},
    {id:82,path:wf,state:"active"},
    {path:wf,type:"file",encoding:"base64",content:workflowBytes.toString("base64"),size:workflowBytes.length},
    run,{total_count:2,jobs:[job(75,"prepare-marker","completed","success"),job(76,"upload-marker","in_progress",null)]},
    {total_count:2,artifacts:[art(83,"synthetic-upload-marker",marker.length,markerDigest),art(84,"synthetic-upload-approval-manifest",manifestBytes.length,manifestDigest)]},
    {id:77,name:envName,updated_at:"2027-01-01T00:00:00.123456789Z",can_admins_bypass:false,
      deployment_branch_policy:{protected_branches:false,custom_branch_policies:true},
      protection_rules:[{type:"required_reviewers",prevent_self_review:false,reviewers:[{type:"User",reviewer:{...owner}}]},{type:"branch_policy"}]},
    {total_count:1,branch_policies:[{type:"branch",name:branch}]},
    [{state:"approved",user:{...owner},comment:"mt-synthetic-native-v1 sha256:"+approvalSha,environments:[{id:77,name:envName}]}],
    {ref:"refs/tags/"+tag,object:{type:"commit",sha:markerCommit}},
    {sha:markerCommit,tree:{sha:treeSha},parents:[],verification:{verified:true,reason:"valid"}},
    {sha:treeSha,truncated:false,tree:[{path:name,type:"blob",mode:"100644",sha:blob,size:marker.length}]},
    draft,[],[draft],{ref:"refs/heads/fork-main",object:{type:"commit",sha:source}},run
  ].map(x=>structuredClone(x));
  const claim=options.claim===undefined?null:{kind:"mt-synthetic-reservation-fixture",scopeSha:hash(Buffer.from(JSON.stringify([repo,85,tag]))),
    approvalSha,repositoryId:repo,draftId:85,tag,runId:74,attempt:1,ledgerRef:"refs/heads/mana-mt-upload-ledger-20270101-01",
    previousHead:genesis,reservationCommit:reservation,state:"reserved",ack:"confirmed",partial:false,actualProvider:false,...options.claim};
  const dispatchReceipt={kind:"mt-synthetic-dispatch-receipt-fixture",grantSha:hash(grantBytes),runId:74,attempt:1,
    workflowId:82,sourceSha:source,ownerId:owner.id,ack:"explicit-id",actualProvider:false,...options.dispatch};
  const input={grantBytes,manifestBytes,markerBytes:Buffer.from(marker),dispatchReceipt,claim};
  const traffic=[];
  let calls=0;
  const port={kind:"inert-mt-native-read-fixture",now:()=>options.clock?.(calls,traffic.length)??now,
    read:async({method,path})=>{
      const i=calls++;
      traffic.push([method,path]);
      assert.equal(method,"GET");assert.equal(path,routes[i],"independent exact route");
      let object=objects[i],response={status:200,path,link:null,contentType:"application/json"};
      if(options.swapClock&&i===2)port.now=()=>now;
      if(options.swapReader&&i===2)port.read=async()=>{throw Error("replacement reader must not run");};
      if(options.change)({object,response}=options.change(i,object,response)??{object,response});
      return {...response,body:options.wire?.(i,raw(object))??raw(object)};
    }};
  return {input,port,traffic};
}
const mutate=(index,fn)=>(i,object,response)=>{if(i===index)fn(object,response);return {object,response};};
const controls=[
  ["wrong-repo",{change:mutate(0,x=>x.id=1)},1],
  ["other-owner",{change:mutate(0,x=>x.owner.id=1)},1],
  ["private",{change:mutate(0,x=>x.private=true)},1],
  ["wrong-source",{change:mutate(1,x=>x.object.sha=reservation)},2],
  ["workflow-id",{change:mutate(2,x=>x.id=83)},3],
  ["workflow-bytes",{change:mutate(3,x=>x.content=Buffer.from("other").toString("base64"))},4],
  ["workflow-wrong-attempt",{change:mutate(4,x=>x.run_attempt=2)},5],
  ["wrong-actor",{change:mutate(4,x=>x.triggering_actor.id=1)},5],
  ["run-future",{change:mutate(4,x=>x.updated_at="2027-01-01T00:05:00.000000001Z")},5],
  ["run-backward",{change:mutate(4,x=>x.created_at="2027-01-01T00:05:00Z")},5],
  ["wrong-job-binding",{change:mutate(5,x=>x.jobs[1].id=79)},10],
  ["partial-jobs",{change:mutate(5,x=>x.total_count=3)},6],
  ["wrong-marker-artifact",{change:mutate(6,x=>x.artifacts[0].id=84)},7],
  ["wrong-digest",{change:mutate(6,x=>x.artifacts[0].digest="sha256:"+"0".repeat(64))},7],
  ["foreign-artifact-run",{change:mutate(6,x=>x.artifacts[1].workflow_run.id=75)},7],
  ["expired-artifact",{change:mutate(6,x=>x.artifacts[0].expired=true)},7],
  ["env-1ns",{change:mutate(7,x=>x.updated_at="2027-01-01T00:00:00.123456790Z")},8],
  ["env-unknown-zone",{change:mutate(7,x=>x.updated_at="2027-01-01T00:00:00.123456789-00:00")},8],
  ["admin-bypass",{change:mutate(7,x=>x.can_admins_bypass=true)},8],
  ["wrong-env-reviewer",{change:mutate(7,x=>x.protection_rules[0].reviewers[0].reviewer.id=99)},8],
  ["wrong-env-branch",{change:mutate(8,x=>x.branch_policies[0].name="main")},9],
  ["wrong-approval",{change:mutate(9,x=>x[0].comment="old marker")},10],
  ["wrong-approval-env",{change:mutate(9,x=>x[0].environments[0].id=99)},10],
  ["tag-immutable",{change:mutate(10,x=>x.object.sha="bcbac4650862ab39b94381d4c1464b69995e3118")},11],
  ["marker-not-signed",{change:mutate(11,x=>x.verification.verified=false)},12],
  ["marker-extra-parent",{change:mutate(11,x=>x.parents=[{sha:source}])},12],
  ["marker-extra-file",{change:mutate(12,x=>x.tree.push(x.tree[0]))},13],
  ["draft-immutable",{change:mutate(13,x=>x.immutable=true)},16],
  ["partial-asset",{change:(i,o,r)=>({object:i===14?[{id:999,state:"starter"}]:o,response:r})},16],
  ["conflicting-census",{change:mutate(15,x=>x[0].target_commitish=source)},16],
  ["duplicate-census",{change:mutate(15,x=>x.push(x[0]))},16],
  ["final-main-drift",{change:mutate(16,x=>x.object.sha=reservation)},17],
  ["final-run-cancel",{change:mutate(17,x=>x.status="completed")},18],
  ["unknown-provider",{change:mutate(2,(_,r)=>r.status=502)},3],
  ["pagination",{change:mutate(5,(_,r)=>r.link="next")},6],
  ["duplicate-response",{wire:(i,b)=>i===4?Buffer.from(b.toString().replace('"id":74','"id":75,"id":74')):b},5],
  ["equal-float-response",{wire:(i,b)=>i===4?Buffer.from(b.toString().replace('"id":74','"id":74.0')):b},5],
  ["expired-midread",{clock:(_,n)=>n===3?expiry:now},3],
  ["rollback-midread",{clock:(_,n)=>n===3?now-1:now},3],
  ["clock-reference-replaced",{swapClock:true,clock:(_,n)=>n===3?expiry:now},3],
  ["unknown-role-is-not-authority",{grant:{actualWriterRole:"KNOWN"},},0],
  ["owner-risk-denied",{grant:{ownerAcceptsRepoWideResidual:false}},0],
  ["immutable-release-input",{grant:{draftId:503589588}},0],
  ["wrong-repo-grant",{grant:{repositoryId:1450053763}},0],
  ["wrong-dispatch-run",{dispatch:{runId:79}},0],
  ["ambiguous-dispatch-ack",{dispatch:{ack:"unknown"}},0],
  ["wrong-manifest-run",{manifest:{runId:79}},0],
  ["partial-claim",{claim:{partial:true}},18],
  ["lost-ack",{claim:{ack:"unknown"}},18],
  ["terminal-claim",{claim:{state:"terminal"}},18],
  ["claimed-provider-authority",{claim:{actualProvider:true}},18],
  ["foreign-claim-scope",{claim:{repositoryId:1450053763}},18]
];
async function compare(subject,options,ready,at){
  const {input,port,traffic}=fixture(options);
  const got=await subject.inspectSyntheticNativeAdmission(input,port);
  const replay=await subject.inspectSyntheticNativeAdmission(input,port);
  return got.result==="HOLD"&&got.readOnlyPreview===ready&&got.reads===at&&got.writeAttempts===0&&
    got.writeAuthority===false&&got.hostedAuthority===false&&got.writerRole==="UNKNOWN"&&
    traffic.length===at&&replay.result==="HOLD"&&replay.reads===0&&replay.writeAuthority===false;
}
async function verify(subject){
  let fp=0,fn=0,fail=0;
  // Independent finite truth matrix over six independent observed predicates.
  for(let mask=0;mask<64;mask++){
    const change=(i,o,r)=>{
      if((mask&1)&&i===0)o.private=true;
      if((mask&2)&&i===4)o.run_attempt=2;
      if((mask&4)&&i===6)o.artifacts[0].expired=true;
      if((mask&8)&&i===7)o.can_admins_bypass=true;
      if((mask&16)&&i===9)o[0].comment="wrong";
      if((mask&32)&&i===13)o.immutable=true;
      return {object:o,response:r};
    };
    const {input,port}=fixture({change});
    const got=await subject.inspectSyntheticNativeAdmission(input,port);
    if(got.readOnlyPreview&&mask!==0)fp++;
    if(!got.readOnlyPreview&&mask===0)fn++;
    if(got.result!=="HOLD"||got.writeAuthority||got.writeAttempts!==0||got.hostedAuthority||got.writerRole!=="UNKNOWN")fail++;
  }
  for(const [label,options,at] of controls)if(!await compare(subject,options,false,at))fail++;
  for(const options of [{},{claim:{}},{change:mutate(7,x=>delete x.can_admins_bypass)},{swapReader:true}])
    if(!await compare(subject,options,true,18))fail++;
  return {fp,fn,fail};
}
const result=await verify(actual);
assert.deepEqual(result,{fp:0,fn:0,fail:0});
const success=fixture({claim:{}});
const observed=await actual.inspectSyntheticNativeAdmission(success.input,success.port);
assert.equal(observed.reason,"NATIVE_CAS_AND_WRITER_UNVERIFIED");
assert.equal(observed.claim,"fixture-reservation-unverified");
const hidden=fixture({change:mutate(7,x=>delete x.can_admins_bypass)});
assert.equal((await actual.inspectSyntheticNativeAdmission(hidden.input,hidden.port)).adminBypassVisibility,"owner-attested-not-job-visible");
const sourceText=await readFile(new URL("./native-admission.mjs",import.meta.url),"utf8");
const mutations=[
  ['g.actualWriterRole==="UNKNOWN"&&',''],
  ['g.draftId!==503589588&&',''],
  ['ack:"explicit-id",actualProvider:false}),"dispatch-receipt")','ack:dispatch.ack,actualProvider:false}),"dispatch-receipt")'],
  ['repo.private===false&&',''],
  ['r.run_attempt===1&&',''],
  ['a.expired===false&&',''],
  ['sameInstant(e.updated_at,g.environmentUpdatedAt)&&',''],
  ['e.can_admins_bypass===false','true'],
  ['approvals[0].comment==="mt-synthetic-native-v1 sha256:"+approvalSha&&',''],
  ['commit.verification?.verified===true&&',''],
  ['r.immutable===false&&',''],
  ['checkMain(await main());checkRun(await get(run));','checkRun(await get(run));'],
  ['&&t>=last&&t>=g.issuedAt','&&t>=g.issuedAt'],
  ['&&t<g.expiresAt',''],
  ['need(!keys.has(key),"provider-json");',''],
  ['if(/^[-0-9]/u.test(token[0]))need(/^-?(?:0|[1-9][0-9]*)$/u.test(token[0])&&Number.isSafeInteger(Number(token[0]))&&!Object.is(Number(token[0]),-0),"provider-json");',''],
  ['partial:false,actualProvider:false','partial:claim.partial,actualProvider:false'],
  ['const t=clock();','const t=fixture.now();'],
  ['await read({method:', 'await fixture.read({method:']
];
for(const [before,after] of mutations){
  assert.equal(sourceText.split(before).length,2,before);
  const module=await import("data:text/javascript;base64,"+Buffer.from(sourceText.replace(before,after)).toString("base64"));
  const outcome=await verify(module);
  assert.ok(outcome.fp+outcome.fn+outcome.fail>0,"surviving mutant "+before);
}
const child=spawnSync(process.execPath,[fileURLToPath(new URL("./native-admission.mjs",import.meta.url))],{encoding:"utf8"});
assert.equal(child.status,2);
assert.match(child.stderr,/NATIVE_ADMISSION_DISABLED/u);
console.log("MT native read-only admission PASS 64 finite worlds, 1 ready preview, FP/FN 0/0, "+controls.length+
  " direct negatives, 4 positives, "+mutations.length+"/"+mutations.length+" source mutants; 18 reads, zero writes, CLI HOLD.");