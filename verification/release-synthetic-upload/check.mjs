import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import fs from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {rehearseSyntheticUpload,runSyntheticUpload} from "./controller.mjs";
const hash=b=>createHash("sha256").update(b).digest("hex");
const NOW=1000000,REPO=1469579118,TAG="mana-mt-upload-rehearsal-20270101-01",ENV="manga-mt-upload-rehearsal-20270101-01";
const NAME="synthetic-upload-rehearsal-marker.json", WF=".github/workflows/release-synthetic-upload.yml";
const marker=Buffer.from('{"schema":1,"purpose":"synthetic-upload-rehearsal","id":"20270101-01"}\n');
function scenario(options={}) {
  const row={schema:1,purpose:"synthetic-upload-rehearsal",repositoryId:REPO,repository:"altsun/manga-translator",
    fork:true,branch:"fork-main",tag:TAG,draftId:1001,tagCommit:"1".repeat(40),sourceSha:"2".repeat(40),workflowSha:"2".repeat(40),
    workflowPath:WF,workflowId:90,runId:91,attempt:1,jobId:92,ownerId:93,writerId:94,environmentId:95,environment:ENV,
    markerArtifactId:96,markerTransportSha:"a".repeat(64),markerSha:hash(marker),markerSize:marker.length,
    issuedAt:NOW-1000,expiresAt:NOW+100000,nonce:"b".repeat(64),operation:"uploadAsset"};
  if(options.tag)row.tag="v0.14.119";
  if(options.draft)row.draftId=503589588;
  if(options.repo)row.repositoryId=1;
  if(options.attempt)row.attempt=2;
  if(options.expired)row.expiresAt=NOW;
  if(options.markerHash)row.markerSha="f".repeat(64);
  if(options.badNonce)row.nonce="b".repeat(64)+"\n";
  const manifestBytes=Buffer.from(JSON.stringify(row)+"\n");
  const manifestSha=hash(manifestBytes);
  const designated=Object.fromEntries(["ownerId","writerId","environmentId","workflowId","runId","jobId","draftId","tagCommit","workflowSha"].map(k=>[k,row[k]]));
  const artifact=(id,name,transportSha,bytesSha,size)=>({id,name,transportSha,bytesSha,size,repositoryId:REPO,
    runId:row.runId,attempt:1,sourceSha:row.sourceSha,complete:true,expired:false});
  const manifestArtifact=artifact(97,"synthetic-upload-approval-manifest","c".repeat(64),manifestSha,manifestBytes.length);
  const markerArtifact=artifact(96,"synthetic-upload-marker",row.markerTransportSha,hash(marker),marker.length);
  if(options.artifact)markerArtifact.expired=true;
  const input={manifestBytes,markerBytes:Buffer.from(marker),designated,manifestArtifact,markerArtifact};
  if(options.noncanonical)input.manifestBytes=Buffer.from(JSON.stringify(row));
  if(options.markerBytes)input.markerBytes[0]^=1;
  if(options.artifactIdentity)manifestArtifact.runId++;
  let writes=0,reads=0,authorityReads=0,claimReads=0,clockReads=0,tagReads=0,assetId=2001;
  const calls=[];
  let attached=options.already===true;
  const api="https://api.github.com/repos/altsun/manga-translator";
  const upload="https://uploads.github.com/repos/altsun/manga-translator/releases/"+row.draftId+"/assets?name="+NAME;
  const blob="https://objects.githubusercontent.com/synthetic/2001";
  const asset=()=>({id:assetId,name:options.wrongName?"manga-static.tar":NAME,size:marker.length,digest:"sha256:"+hash(marker),state:"uploaded"});
  const assets=()=>attached?[asset()]:[];
  const release=()=>({id:row.draftId,tag_name:TAG,target_commitish:row.tagCommit,name:"Synthetic marker upload rehearsal (never publish)",
    body:"Synthetic-only marker; no application artifact or release authority.",draft:!options.published&&!options.publishedRecord,immutable:false,prerelease:false,assets:assets()});
  const response=(url,status,body,type="application/json",headers={})=>{
    const data=Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body));
    return {url,status,redirected:false,headers:new Headers({"content-type":type,...headers}),body:new ReadableStream({
      start(c){c.enqueue(new Uint8Array(data));c.close();}
    })};
  };
  const fixture={kind:"inert-synthetic-upload-fixture",
    now(){clockReads++;if(options.zeroClock)return 0;if(options.clockRegression&&clockReads>3)return NOW-1;if(options.afterClock&&writes)return NOW-1;return NOW;},
    async observeAuthority(){
      authorityReads++;
      if(options.drift&&authorityReads>1)designated.ownerId=999;
      return {result:"synthetic-fixture-exact-owner-grant",manifestSha,ownerId:options.owner?999:row.ownerId,writerId:options.writer?999:row.writerId,
        environmentId:options.environment?999:row.environmentId,environment:ENV,workflowId:options.workflow?999:row.workflowId,workflowPath:WF,workflowSha:row.workflowSha,
        repositoryId:REPO,runId:options.run?999:row.runId,attempt:1,jobId:options.job?999:row.jobId,issuedAt:row.issuedAt,expiresAt:row.expiresAt,
        approvalComment:"manga-synthetic-upload-v1 sha256:"+manifestSha,residualRiskAccepted:!options.noRisk,manifestArtifactId:options.artifactBinding?999:97,
        manifestTransportSha:manifestArtifact.transportSha};
    },
    async observeTagProof(){return {result:"synthetic-fixture-signed-marker-only-tag",repositoryId:REPO,
      tag:TAG,commitSha:row.tagCommit,markerSha:hash(marker),linearMarkerOnly:!options.badTagProof};},
    async observeDurableClaim(){claimReads++;return {result:options.claim?"unknown":"synthetic-fixture-new-exclusive-reservation",
      scope:hash(Buffer.from(JSON.stringify([REPO,row.draftId,TAG]))),manifestSha,claimId:(options.claimDrift&&claimReads>1?"f":"d").repeat(64),terminal:options.terminal===true,runId:row.runId};},
    async fetchImpl(url,init){
      calls.push({url,method:init.method,accept:new Headers(init.headers).get("accept")});
      if(init.method==="POST"){
        writes++;assert.equal(url,upload);assert.equal(hash(Buffer.from(init.body)),hash(marker));
        assert.equal(new Headers(init.headers).get("content-type"),"application/octet-stream");
        if(options.duplicate)return response(url,422,{message:"duplicate"});
        attached=true;
        if(options.ambiguous)return response(url,502,{message:"unknown"});
        if(options.responseUrl)return response("https://example.invalid",201,asset());
        if(options.responseRedirect)return {...response(url,201,asset()),redirected:true};
        return response(url,201,asset());
      }
      assert.equal(init.method,"GET");
      if(url===api+"/git/ref/tags/"+TAG){
        tagReads++;
        if(options.concurrentBefore&&tagReads===3)attached=true;
        if(options.concurrentAfter&&writes)assetId=2002;
        return response(url,200,{ref:"refs/tags/"+TAG,object:{type:"commit",sha:options.wrongTag?"e".repeat(40):row.tagCommit}});
      }
      if(url===api+"/releases/"+row.draftId){
        if(options.duplicateJson)return response(url,200,Buffer.from(JSON.stringify(release()).replace('"draft":true','"draft":false,"draft":true')));
        return response(url,200,release());
      }
      if(url===api+"/releases/"+row.draftId+"/assets?per_page=100")return response(url,200,assets());
      if(url===api+"/releases?per_page=100&page=1"){
        const listed={...release(),draft:!options.published};
        if(options.censusImmutable)listed.immutable=true;
        if(options.censusTarget)listed.target_commitish="f".repeat(40);
        if(options.censusPrerelease)listed.prerelease=true;
        if(options.censusName)listed.name="unexpected title";
        if(options.censusBody)listed.body="unexpected body";
        if(options.censusAssets)listed.assets=[asset()];
        if(options.censusAssetId&&attached)listed.assets=[{...asset(),id:assetId+2}];
        if(options.censusAssetName&&attached)listed.assets=[{...asset(),name:"manga-static.tar"}];
        if(options.censusAssetDigest&&attached)listed.assets=[{...asset(),digest:"sha256:"+"f".repeat(64)}];
        const r=response(url,200,[listed]);
        if(options.partial)r.headers.set("link",'<https://example.invalid>; rel="next"');
        return r;
      }
      if(url===api+"/releases/assets/"+assetId){
        // Official asset endpoint negotiates binary media type; a vendor
        // JSON request returns metadata instead of the signed URL.
        if(new Headers(init.headers).get("accept")!=="application/octet-stream")return response(url,200,asset());
        if(options.negotiationRefused)return response(url,406,{message:"fixture refused media type"});
        if(options.direct200)return response(url,200,marker,"application/octet-stream");
        return response(url,302,{},"application/json",{location:options.redirect?"https://example.invalid/marker":blob});
      }
      if(url===blob){
        assert.equal(new Headers(init.headers).has("authorization"),false);
        reads++;
        const value=Buffer.from(marker);if(options.badBytes||(options.secondRead&&reads===2))value[0]^=1;
        return response(url,200,value,"application/octet-stream");
      }
      throw Error("unexpected fixture endpoint");
    }
  };
  return {input,fixture,calls,writes:()=>writes,reads:()=>reads};
}
// Independent literal fixture oracle. Each parsed, canonical URL must
// exactly equal one of the fixture's known method/origin/path/query tuples;
// an unrelated or lookalike host is not allowed, even on a HOLD result.
const routeTable=new Map([
  [["GET","https://api.github.com","/repos/altsun/manga-translator/git/ref/tags/mana-mt-upload-rehearsal-20270101-01",""],"tag"],
  [["GET","https://api.github.com","/repos/altsun/manga-translator/releases/1001",""],"draft"],
  [["GET","https://api.github.com","/repos/altsun/manga-translator/releases/1001/assets","?per_page=100"],"assets"],
  [["GET","https://api.github.com","/repos/altsun/manga-translator/releases","?per_page=100&page=1"],"census"],
  [["GET","https://api.github.com","/repos/altsun/manga-translator/releases/assets/2001",""],"binary"],
  [["GET","https://api.github.com","/repos/altsun/manga-translator/releases/assets/2002",""],"binary"],
  [["GET","https://objects.githubusercontent.com","/synthetic/2001",""],"signed-download"],
  [["POST","https://uploads.github.com","/repos/altsun/manga-translator/releases/1001/assets","?name=synthetic-upload-rehearsal-marker.json"],"upload"],
].map(([tuple,role])=>[JSON.stringify(tuple),role]));
function routeOf({url,method}){
  if(typeof url!=="string")return null;
  try{
    const u=new URL(url);
    if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||u.href!==url)return null;
    return routeTable.get(JSON.stringify([method,u.origin,u.pathname,u.search]))??null;
  }catch{return null;}
}
function checkRouteOracle(route){
  const known=[
    ["GET","https://api.github.com/repos/altsun/manga-translator/releases/1001","draft"],
    ["GET","https://api.github.com/repos/altsun/manga-translator/releases/assets/2001","binary"],
    ["GET","https://objects.githubusercontent.com/synthetic/2001","signed-download"],
    ["POST","https://uploads.github.com/repos/altsun/manga-translator/releases/1001/assets?name=synthetic-upload-rehearsal-marker.json","upload"],
  ];
  const forbidden=[
    ["GET","not-a-url"],
    ["GET","https://api.github.com.example.invalid/repos/altsun/manga-translator/releases/1001"],
    ["GET","https://api.github.com@other.invalid/repos/altsun/manga-translator/releases/1001"],
    ["GET","https://example.invalid/repos/altsun/manga-translator/releases/1001"],
    ["GET","https://api.github.com/repos/altsun/manga-translator/releases/1002"],
    ["GET","https://api.github.com/repos/altsun/manga-translator/releases/1001?unexpected=1"],
    ["GET","http://api.github.com/repos/altsun/manga-translator/releases/1001"],
    ["GET","https://api.github.com:443/repos/altsun/manga-translator/releases/1001"],
    ["GET","https://api.github.com/repos/altsun/manga-translator/releases/1001#fragment"],
    ["POST","https://api.github.com/repos/altsun/manga-translator/releases/1001"],
    ["POST","https://uploads.github.com/repos/altsun/manga-translator/releases/1001/assets?name=manga-static.tar"],
    ["GET","https://objects.githubusercontent.com.example.invalid/synthetic/2001"],
  ];
  for(const [method,url,role] of known)assert.equal(route({url,method}),role);
  for(const [method,url] of forbidden)assert.equal(route({url,method}),null);
  return {positive:known.length,negative:forbidden.length};
}
const routeControls=checkRouteOracle(routeOf);
// Independent negative control: a permissive route decision must be
// rejected by the same literal oracle.
assert.throws(()=>checkRouteOracle(call=>routeOf(call)??"accepted"),assert.AssertionError);
async function exercise(run,options,status,writes){
  const f=scenario(options);
  const r=await run(f.input,f.fixture);
  assert.equal(r.status,status);assert.equal(r.writes,writes);assert.equal(f.writes(),writes);
  assert.equal(r.hostedAuthority,false);assert.equal(r.publicationApproved,false);assert.equal(r.syntheticOnly,true);
  assert.ok(f.calls.every(x=>routeOf(x)!==null));
  assert.ok(f.calls.filter(x=>routeOf(x)==="binary").every(x=>x.method==="GET"&&x.accept==="application/octet-stream"));
  if(options.negotiationRefused||options.direct200){
    assert.equal(r.phase,"verify");
    assert.equal(f.calls.filter(x=>routeOf(x)==="binary").length,1);
    assert.equal(f.reads(),0);
  }
  return f;
}
const dims=["tag","draft","repo","attempt","expired","markerHash","artifact","owner","claim"];
async function oracle(run){
  let fp=0,fn=0;
  for(let i=0;i<512;i++){
    const opts=Object.fromEntries(dims.map((k,j)=>[k,Boolean(i&(1<<j))]));
    const f=scenario(opts),r=await run(f.input,f.fixture),allowed=i===0;
    fp+=Number(r.status==="attached-verified"&&!allowed);fn+=Number(r.status!=="attached-verified"&&allowed);
    assert.equal(r.writes,allowed?1:0);assert.equal(f.writes(),r.writes);
  }
  assert.deepEqual([fp,fn],[0,0]);
  const controls=[
    [{already:true},"already-attached-verified",0],
    [{noncanonical:true},"hold",0],[{badNonce:true},"hold",0],[{zeroClock:true},"hold",0],[{markerBytes:true},"hold",0],[{artifactIdentity:true},"hold",0],
    [{drift:true},"hold",0],[{writer:true},"hold",0],[{environment:true},"hold",0],
    [{workflow:true},"hold",0],[{run:true},"hold",0],[{job:true},"hold",0],[{noRisk:true},"hold",0],
    [{artifactBinding:true},"hold",0],[{claimDrift:true},"hold",0],[{terminal:true},"hold",0],[{clockRegression:true},"hold",0],[{wrongTag:true},"hold",0],
    [{published:true},"hold",0],[{publishedRecord:true},"hold",0],[{censusImmutable:true},"hold",0],[{censusTarget:true},"hold",0],
    [{censusPrerelease:true},"hold",0],[{censusName:true},"hold",0],[{censusBody:true},"hold",0],[{censusAssets:true},"hold",0],
    [{censusAssetId:true},"hold",1],[{censusAssetName:true},"hold",1],[{censusAssetDigest:true},"hold",1],[{negotiationRefused:true},"hold",1],[{direct200:true},"hold",1],[{duplicateJson:true},"hold",0],[{badTagProof:true},"hold",0],[{partial:true},"hold",0],[{already:true,wrongName:true},"hold",0],
    [{concurrentBefore:true},"hold",0],[{concurrentAfter:true},"hold",1],[{afterClock:true},"hold",1],[{wrongName:true},"hold",1],[{duplicate:true},"hold",1],[{ambiguous:true},"hold",1],[{responseUrl:true},"hold",1],
    [{responseRedirect:true},"hold",1],[{redirect:true},"hold",1],[{badBytes:true},"hold",1],[{secondRead:true},"hold",1],
  ];
  for(const [opts,status,writes] of controls)await exercise(run,opts,status,writes);
  const good=await exercise(run,{},"attached-verified",1);assert.equal(good.reads(),2);
  const ambiguous=scenario({ambiguous:true});
  assert.equal((await run(ambiguous.input,ambiguous.fixture)).writes,1);
  assert.equal((await run(ambiguous.input,ambiguous.fixture)).writes,0);
  assert.equal(ambiguous.writes(),1);
  return controls.length+2;
}
const controls=await oracle(rehearseSyntheticUpload);
await assert.rejects(runSyntheticUpload(),/SYNTHETIC_UPLOAD_DISABLED_NATIVE_AUTHORITY_UNVERIFIED/);
const child=spawnSync(process.execPath,[fileURLToPath(new URL("./controller.mjs",import.meta.url))],{encoding:"utf8",env:{}});
assert.equal(child.status,2);assert.match(child.stderr,/SYNTHETIC_UPLOAD_DISABLED_NATIVE_AUTHORITY_UNVERIFIED/);
const source=fs.readFileSync(new URL("./controller.mjs",import.meta.url),"utf8");
const mutants=[
  ["row.tag===TAG","true"],
  ["require(!keys.has(key));",""],
  ["row.draftId!==503589588","true"],
  ["row.repositoryId===REPO","true"],
  ["row.attempt===1","true"],
  ["t<row.expiresAt","true"],
  ["row.markerSha===markerSha","true"],
  ["artifact(input.markerArtifact,markerExpected);",""],
  ["ownerId:ids.ownerId,writerId:ids.writerId","ownerId:a.ownerId,writerId:ids.writerId"],
  ["writerId:ids.writerId,","writerId:a.writerId,"],
  ["environmentId:ids.environmentId,environment:ENV","environmentId:a.environmentId,environment:ENV"],
  ["workflowId:ids.workflowId,workflowPath:WORKFLOW","workflowId:a.workflowId,workflowPath:WORKFLOW"],
  ["runId:ids.runId,attempt:1,jobId:ids.jobId","runId:a.runId,attempt:1,jobId:ids.jobId"],
  ["jobId:ids.jobId,","jobId:a.jobId,"],
  ["residualRiskAccepted:true,manifestArtifactId:observedManifest.id","residualRiskAccepted:a.residualRiskAccepted,manifestArtifactId:observedManifest.id"],
  ["manifestArtifactId:observedManifest.id,","manifestArtifactId:a.manifestArtifactId,"],
  ["require(c.claimId===claimId);",""],
  ["terminal:false,runId:row.runId","terminal:c.terminal,runId:row.runId"],
  ['exact(c,{result:"synthetic-fixture-new-exclusive-reservation",scope','exact(c,{result:c.result,scope'],
  ["exact(input.designated,ids)","true"],
  ["t>=last","true"],
  ["t.object?.sha===row.tagCommit","true"],
  ["r.draft===true","true"],
  ['Accept:assetRead?"application/octet-stream":"application/vnd.github+json"','Accept:"application/vnd.github+json"'],
  ["match[0].immutable===false","true"],["match[0].target_commitish===row.tagCommit","true"],
  ["match[0].prerelease===false","true"],["match[0].name===TITLE","true"],["match[0].body===BODY","true"],
  ["list.length===match[0].assets.length","true"],["list[0].id===match[0].assets[0].id","true"],["assetMatches(match[0].assets[0])","true"],
  ["r.headers.get(\"link\")===null","true"],
  ["r.url===url","true"],
  ["r.redirected===false","true"],
  ['["objects.githubusercontent.com","release-assets.githubusercontent.com"].includes(u.hostname)',"true"],
  ["linearMarkerOnly:true","linearMarkerOnly:target.linearMarkerOnly"],
  ["require((await bytes(second,1024,\"application/octet-stream\")).equals(marker));","await bytes(second,1024,\"application/octet-stream\");"],
  ["require(await snapshot()===a.id);await fresh();\n    phase=\"verified\"","phase=\"verified\""],
];
let killed=0;
for(const [needle,replacement] of mutants){
  assert.ok(source.includes(needle),needle);
  const code=source.replace(needle,replacement).replace('"../release-github-releases/github-release-adapter.mjs"',
    JSON.stringify(new URL("../release-github-releases/github-release-adapter.mjs",import.meta.url).href));
  const m=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
  try{await oracle(m.rehearseSyntheticUpload);}
  catch(e){assert.ok(e instanceof assert.AssertionError);killed++;continue;}
  console.log("surviving mutation",needle);
}
console.log(JSON.stringify({worlds:512,admitted:1,FP:0,FN:0,controls,mutants:mutants.length,killed,actualProviderCalls:0,hostedAuthority:false,routeControls,routeNegativeControl:1}));
assert.equal(killed,mutants.length);
