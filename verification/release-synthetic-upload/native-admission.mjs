import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

// Read-only, disconnected stage. No credential lookup or live provider
// transport; #129/#131 remain unchanged and their write gates remain HOLD.
const REPO=1469579118, OWNER=23631165, NAME="altsun/manga-translator", BRANCH="fork-main";
const PATH=".github/workflows/release-synthetic-upload.yml";
const TAG="mana-mt-upload-rehearsal-20270101-01", ENV="manga-mt-upload-rehearsal-20270101-01";
const LEDGER="refs/heads/mana-mt-upload-ledger-20270101-01";
const FILE="synthetic-upload-rehearsal-marker.json";
const TITLE="Synthetic marker upload rehearsal (never publish)";
const BODY="Synthetic-only marker; no application artifact or release authority.";
const MARKER=Buffer.from('{"schema":1,"purpose":"synthetic-upload-rehearsal","id":"20270101-01"}\n');
const H=x=>createHash("sha256").update(x).digest("hex");
const OID=x=>typeof x==="string"&&/^(?!0{40}$)[0-9a-f]{40}$/u.test(x)&&x.length===40;
const SHA=x=>typeof x==="string"&&/^[0-9a-f]{64}$/u.test(x)&&x.length===64;
const POS=x=>Number.isSafeInteger(x)&&x>0;
const need=(condition,stage)=>{if(!condition)throw Error(stage);};
const object=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(a,b)=>object(a)&&Object.keys(a).length===Object.keys(b).length&&
  Object.keys(b).every(k=>Object.hasOwn(a,k)&&a[k]===b[k]);
const owner=x=>object(x)&&x.id===OWNER&&x.login==="altsun";
const repository=x=>object(x)&&x.id===REPO&&x.full_name===NAME;
const copied=(x,limit)=>{need(Buffer.isBuffer(x)&&!(x.buffer instanceof SharedArrayBuffer)&&x.length>0&&x.length<=limit,"bytes");
  return Buffer.from(x);};
const grantKeys=["kind","repositoryId","ownerId","sourceSha","workflowId","workflowDigest",
  "environmentId","environmentUpdatedAt","draftId","tagCommit","markerTree","ledgerGenesis","issuedAt","expiresAt",
  "nonce","ownerAcceptsRepoWideResidual","ownerAttestsAdminBypassDisabled","actualWriterRole"];
const manifestKeys=["kind","grantSha","runId","attempt","markerArtifactId","markerSha","markerSize"];
const canonical=(raw,keys)=>{const value=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  need(object(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k))&&
    raw.equals(Buffer.from(JSON.stringify(Object.fromEntries(keys.map(k=>[k,value[k]])))+"\n")),"canonical");
  return Object.freeze(value);};
// Full timestamp semantics: strict date/offset and integer nanoseconds.
// No Date.parse truncation comparison or unknown -00:00 timezone.
function instant(value){
  if(typeof value!=="string"||value.length>35)return null;
  const m=/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)$/u.exec(value);
  if(!m||m[0]!==value||m[8]==="-00:00")return null;
  const nominal=m.slice(1,7).map(Number);
  if(nominal[0]<100||nominal[3]>23||nominal[4]>59||nominal[5]>59)return null;
  const ms=Date.UTC(nominal[0],nominal[1]-1,...nominal.slice(2));
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,19)!==value.slice(0,19))return null;
  let offset=0;
  if(m[8]!=="Z"){const h=Number(m[8].slice(1,3)),minute=Number(m[8].slice(4,6));if(h>23||minute>59)return null;
    offset=(m[8][0]==="+"?1:-1)*(h*60+minute);}
  return BigInt(ms-offset*60000)*1000000n+BigInt((m[7]??"").padEnd(9,"0")||"0");
}
function sameInstant(a,b){const left=instant(a);return left!==null&&left===instant(b);}
const isoOrder=(a,b,lower,upper)=>{const x=instant(a),y=instant(b);return x!==null&&y!==null&&
  x>=BigInt(lower)*1000000n&&x<=y&&y<=BigInt(upper)*1000000n;};

// Provider response bodies are not canonical JSON. Refuse duplicate keys,
// depth/encoding ambiguity and trailing tokens before ordinary decoding.
function providerJson(raw){
  const text=new TextDecoder("utf-8",{fatal:true}).decode(copied(raw,262144));
  let i=0;
  const ws=()=>{while(/[\t\r\n ]/u.test(text[i]??""))i++;};
  const string=()=>{const re=/"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/yu;re.lastIndex=i;
    const match=re.exec(text);need(match,"provider-json");i=re.lastIndex;return JSON.parse(match[0]);};
  const walk=depth=>{need(depth<=40,"provider-json");ws();const c=text[i];
    if(c==="{"){i++;ws();const keys=new Set();if(text[i]==="}"){i++;return;}
      for(;;){ws();const key=string();need(!keys.has(key),"provider-json");keys.add(key);ws();need(text[i++]===":","provider-json");
        walk(depth+1);ws();const end=text[i++];if(end==="}")return;need(end===",","provider-json");}}
    if(c==="["){i++;ws();if(text[i]==="]"){i++;return;}
      for(;;){walk(depth+1);ws();const end=text[i++];if(end==="]")return;need(end===",","provider-json");}}
    if(c==='"'){string();return;}
    const re=/(?:-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null)/yu;
    re.lastIndex=i;const token=re.exec(text);need(token,"provider-json");i=re.lastIndex;
    if(/^[-0-9]/u.test(token[0]))need(/^-?(?:0|[1-9][0-9]*)$/u.test(token[0])&&Number.isSafeInteger(Number(token[0]))&&!Object.is(Number(token[0]),-0),"provider-json");
  };
  walk(0);ws();need(i===text.length,"provider-json");return JSON.parse(text);
}
const attempts=new WeakSet();
export async function inspectSyntheticNativeAdmission(input,fixture){
  let reads=0,phase="input",visibility="unobserved",last=0;
  const report=(reason,ready=false,claim="unverified")=>Object.freeze({
    result:"HOLD",reason,stage:phase,reads,writeAttempts:0,readOnlyPreview:ready,
    writerRole:"UNKNOWN",writeAuthority:false,hostedAuthority:false,claim,adminBypassVisibility:visibility});
  try{
    need(fixture?.kind==="inert-mt-native-read-fixture"&&typeof fixture.read==="function"&&
      typeof fixture.now==="function"&&!attempts.has(fixture),"fixture");
    attempts.add(fixture);
    const read=fixture.read,clock=fixture.now;
    const grantRaw=copied(input.grantBytes,4096),manifestRaw=copied(input.manifestBytes,4096),marker=copied(input.markerBytes,1024);
    const g=canonical(grantRaw,grantKeys),m=canonical(manifestRaw,manifestKeys);
    const grantSha=H(grantRaw),manifestSha=H(manifestRaw),markerSha=H(marker);
    const claim=input.claim===null?null:Object.freeze({...input.claim});
    need(g.kind==="mt-synthetic-native-admission-v1"&&g.repositoryId===REPO&&g.ownerId===OWNER&&g.actualWriterRole==="UNKNOWN"&&
      g.ownerAcceptsRepoWideResidual===true&&g.ownerAttestsAdminBypassDisabled===true&&
      [g.workflowId,g.environmentId,g.draftId,g.issuedAt,g.expiresAt].every(POS)&&
      g.draftId!==503589588&&OID(g.sourceSha)&&SHA(g.workflowDigest)&&OID(g.tagCommit)&&OID(g.markerTree)&&OID(g.ledgerGenesis)&&
      g.tagCommit!==g.sourceSha&&g.tagCommit!=="bcbac4650862ab39b94381d4c1464b69995e3118"&&
      g.tagCommit!==g.ledgerGenesis&&SHA(g.nonce)&&instant(g.environmentUpdatedAt)!==null&&
      g.expiresAt>g.issuedAt&&g.expiresAt-g.issuedAt<=900000,"grant");
    need(exact(m,{kind:"mt-synthetic-native-manifest-v1",grantSha,runId:m.runId,attempt:1,
      markerArtifactId:m.markerArtifactId,markerSha,markerSize:marker.length})&&POS(m.runId)&&POS(m.markerArtifactId)&&marker.equals(MARKER),"manifest");
    // A pre-dispatch setup grant cannot know a future run or waiting job ID.
    // Bind the explicit dispatch ACK separately; the final approval digest
    // binds the actual uniquely observed upload job, not a guessed ID.
    const dispatch=Object.freeze({...input.dispatchReceipt});
    need(exact(dispatch,{kind:"mt-synthetic-dispatch-receipt-fixture",grantSha,runId:m.runId,attempt:1,
      workflowId:g.workflowId,sourceSha:g.sourceSha,ownerId:OWNER,ack:"explicit-id",actualProvider:false}),"dispatch-receipt");
    const now=()=>{const t=clock();need(POS(t)&&t>=last&&t>=g.issuedAt&&t<g.expiresAt,"clock");last=t;return t;};
    // Fixed read-only routes, never accepts caller-supplied URL or credentials.
    const base="/repos/"+NAME,run=base+"/actions/runs/"+m.runId,env=base+"/environments/"+ENV;
    async function get(path){
      now();need(reads<18,"read-cap");reads++;
      const r=await read({method:"GET",path});
      now();need(r?.status===200&&r.link===null&&r.path===path&&r.contentType==="application/json","provider-response");
      return providerJson(r.body);
    }
    phase="repository";
    const repo=await get(base);
    need(repository(repo)&&owner(repo.owner)&&repo.private===false&&repo.fork===true&&repo.archived===false&&
      repo.disabled===false&&repo.default_branch===BRANCH,"repo");
    const main=()=>get(base+"/git/ref/heads/"+BRANCH);
    const checkMain=r=>need(r?.ref==="refs/heads/"+BRANCH&&r.object?.type==="commit"&&r.object.sha===g.sourceSha,"source");
    checkMain(await main());
    phase="workflow";
    const wf=await get(base+"/actions/workflows/"+g.workflowId);
    need(wf?.id===g.workflowId&&wf.path===PATH&&wf.state==="active","workflow");
    const wfBytes=await get(base+"/contents/"+PATH+"?ref="+g.sourceSha);
    need(wfBytes?.path===PATH&&wfBytes.type==="file"&&wfBytes.encoding==="base64"&&
      typeof wfBytes.content==="string"&&wfBytes.content.length<=65536&&POS(wfBytes.size),"workflow-bytes");
    const decoded=Buffer.from(wfBytes.content.replace(/\n/g,""),"base64");
    need(decoded.length===wfBytes.size&&decoded.toString("base64")===wfBytes.content.replace(/\n/g,"")&&H(decoded)===g.workflowDigest,"workflow-bytes");
    phase="run";
    const checkRun=r=>need(r?.id===m.runId&&r.run_attempt===1&&r.event==="workflow_dispatch"&&r.workflow_id===g.workflowId&&
      r.path===PATH&&r.head_sha===g.sourceSha&&r.head_branch===BRANCH&&r.status==="in_progress"&&r.conclusion===null&&
      owner(r.actor)&&owner(r.triggering_actor)&&repository(r.repository)&&repository(r.head_repository)&&
      isoOrder(r.created_at,r.updated_at,g.issuedAt,last),"run");
    checkRun(await get(run));
    const jobs=await get(run+"/attempts/1/jobs?per_page=10&page=1");
    need(jobs?.total_count===2&&Array.isArray(jobs.jobs)&&jobs.jobs.length===2&&new Set(jobs.jobs.map(j=>j.id)).size===2,"jobs");
    const validateJob=j=>POS(j?.id)&&j.run_id===m.runId&&j.run_attempt===1&&j.head_sha===g.sourceSha;
    const prepare=jobs.jobs.find(j=>j.name==="prepare-marker"),pilot=jobs.jobs.find(j=>j.name==="upload-marker");
    need(validateJob(prepare)&&validateJob(pilot)&&prepare.status==="completed"&&prepare.conclusion==="success"&&
      pilot.status==="in_progress"&&pilot.conclusion===null,"jobs");
    phase="artifacts";
    const arts=await get(run+"/artifacts?per_page=10&page=1");
    need(arts?.total_count===2&&Array.isArray(arts.artifacts)&&arts.artifacts.length===2&&
      new Set(arts.artifacts.map(a=>a.id)).size===2,"artifacts");
    const markerArt=arts.artifacts.find(a=>a.name==="synthetic-upload-marker");
    const manifestArt=arts.artifacts.find(a=>a.name==="synthetic-upload-approval-manifest");
    const validArtifact=(a,bytes,digest)=>POS(a?.id)&&a.size_in_bytes===bytes&&a.expired===false&&a.digest==="sha256:"+digest&&
      a.workflow_run?.id===m.runId&&a.workflow_run.repository_id===REPO&&a.workflow_run.head_repository_id===REPO&&
      a.workflow_run.head_sha===g.sourceSha;
    need(validArtifact(markerArt,marker.length,markerSha)&&markerArt.id===m.markerArtifactId&&
      validArtifact(manifestArt,manifestRaw.length,manifestSha)&&manifestArt.id!==markerArt.id,"artifacts");
    // Raw (archive:false) artifacts must be externally downloaded and verified;
    // the fixture supplies those bytes. This digest is new, disjoint from #131.
    const approvalSha=H(Buffer.from(JSON.stringify([grantSha,manifestSha,manifestArt.id,manifestArt.digest,
      markerArt.id,markerArt.digest,m.runId,1,pilot.id,g.environmentId])));
    phase="environment";
    const e=await get(env);
    need(e?.id===g.environmentId&&e.name===ENV&&sameInstant(e.updated_at,g.environmentUpdatedAt)&&
      exact(e.deployment_branch_policy,{protected_branches:false,custom_branch_policies:true})&&
      Array.isArray(e.protection_rules)&&e.protection_rules.length===2,"environment");
    if(Object.hasOwn(e,"can_admins_bypass")){need(e.can_admins_bypass===false,"admin-bypass");visibility="job-observed-disabled";}
    else visibility="owner-attested-not-job-visible";
    const rr=e.protection_rules.find(x=>x.type==="required_reviewers");
    need(e.protection_rules.some(x=>x.type==="branch_policy")&&rr?.prevent_self_review===false&&
      Array.isArray(rr.reviewers)&&rr.reviewers.length===1&&rr.reviewers[0].type==="User"&&owner(rr.reviewers[0].reviewer),"environment");
    const policies=await get(env+"/deployment-branch-policies?per_page=10&page=1");
    need(policies?.total_count===1&&Array.isArray(policies.branch_policies)&&policies.branch_policies.length===1&&
      policies.branch_policies[0].type==="branch"&&policies.branch_policies[0].name===BRANCH,"environment-branch");
    phase="approval";
    const approvals=await get(run+"/approvals");
    need(Array.isArray(approvals)&&approvals.length===1&&approvals[0].state==="approved"&&owner(approvals[0].user)&&
      approvals[0].comment==="mt-synthetic-native-v1 sha256:"+approvalSha&&Array.isArray(approvals[0].environments)&&
      approvals[0].environments.length===1&&approvals[0].environments[0].id===g.environmentId&&approvals[0].environments[0].name===ENV,"approval");
    phase="tag";
    const tag=await get(base+"/git/ref/tags/"+TAG);
    need(tag?.ref==="refs/tags/"+TAG&&tag.object?.type==="commit"&&tag.object.sha===g.tagCommit,"tag");
    const commit=await get(base+"/git/commits/"+g.tagCommit);
    need(commit?.sha===g.tagCommit&&commit.tree?.sha===g.markerTree&&Array.isArray(commit.parents)&&commit.parents.length===0&&
      commit.verification?.verified===true&&commit.verification.reason==="valid","marker-commit");
    const tree=await get(base+"/git/trees/"+g.markerTree);
    const blob=createHash("sha1").update(Buffer.from("blob "+marker.length+"\0")).update(marker).digest("hex");
    need(tree?.sha===g.markerTree&&tree.truncated===false&&Array.isArray(tree.tree)&&tree.tree.length===1&&
      tree.tree[0].path===FILE&&tree.tree[0].type==="blob"&&tree.tree[0].mode==="100644"&&tree.tree[0].sha===blob&&
      tree.tree[0].size===marker.length,"marker-tree");
    phase="draft";
    const detail=await get(base+"/releases/"+g.draftId);
    const assets=await get(base+"/releases/"+g.draftId+"/assets?per_page=100&page=1");
    const census=await get(base+"/releases?per_page=100&page=1");
    const emptyDraft=r=>r?.id===g.draftId&&r.tag_name===TAG&&r.target_commitish===g.tagCommit&&r.draft===true&&
      r.immutable===false&&r.prerelease===false&&r.name===TITLE&&r.body===BODY&&Array.isArray(r.assets)&&r.assets.length===0;
    need(emptyDraft(detail)&&Array.isArray(assets)&&assets.length===0&&Array.isArray(census)&&census.length<100&&
      census.every(r=>POS(r?.id)&&typeof r.tag_name==="string"&&typeof r.draft==="boolean")&&
      new Set(census.map(r=>r.id)).size===census.length&&census.filter(r=>r.tag_name===TAG).length===1&&
      emptyDraft(census.find(r=>r.tag_name===TAG)),"empty-draft");
    phase="final-read";
    checkMain(await main());checkRun(await get(run));
    // No real CAS result or mutable release exclusivity can be established by
    // this fixture. A future separate verified native reservation must bind
    // the exact scope/envelope and survive durable readback, not be inferred.
    phase="cas";
    const scopeSha=H(Buffer.from(JSON.stringify([REPO,g.draftId,TAG])));
    if(claim!==null){
      need(OID(claim?.reservationCommit)&&claim.reservationCommit!==g.ledgerGenesis&&exact(claim,{
        kind:"mt-synthetic-reservation-fixture",scopeSha,approvalSha,repositoryId:REPO,draftId:g.draftId,tag:TAG,
        runId:m.runId,attempt:1,ledgerRef:LEDGER,previousHead:g.ledgerGenesis,
        reservationCommit:claim.reservationCommit,state:"reserved",ack:"confirmed",partial:false,actualProvider:false}),"cas-uncertain");
    }
    now();
    return report("NATIVE_CAS_AND_WRITER_UNVERIFIED",true,claim===null?"absent":"fixture-reservation-unverified");
  }catch{return report("ADMISSION_HOLD");}
}
// CLI remains disabled with no native token/environment authority.
if(process.argv[1]&&import.meta.url.startsWith("file:")&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  console.error(JSON.stringify({result:"HOLD",reason:"NATIVE_ADMISSION_DISABLED",writeAuthority:false}));
  process.exitCode=2;
}