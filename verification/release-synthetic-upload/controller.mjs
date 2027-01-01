import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { adapterConstants } from "../release-github-releases/github-release-adapter.mjs";

// Disconnected mechanical proof only. No live credential, native authority,
// workflow registration, real reservation or production release admission.
const REPO = 1469579118;
const TAG = "mana-mt-upload-rehearsal-20270101-01";
const ENV = "manga-mt-upload-rehearsal-20270101-01";
const WORKFLOW = ".github/workflows/release-synthetic-upload.yml";
const NAME = "synthetic-upload-rehearsal-marker.json";
const TITLE = "Synthetic marker upload rehearsal (never publish)";
const BODY = "Synthetic-only marker; no application artifact or release authority.";
const MARKER = Buffer.from('{"schema":1,"purpose":"synthetic-upload-rehearsal","id":"20270101-01"}\n');
const HASH = x => createHash("sha256").update(x).digest("hex");
const SHA = x => typeof x === "string" && /^[a-f0-9]{64}(?![\s\S])/u.test(x);
const OID = x => typeof x === "string" && /^(?!0{40}(?![\s\S]))[a-f0-9]{40}(?![\s\S])/u.test(x);
const POS = x => Number.isSafeInteger(x) && x > 0;
const require = x => { if (!x) throw Error("SYNTHETIC_UPLOAD_HOLD"); };
const exact = (a,b) => a && b && typeof a === "object" && !Array.isArray(a) &&
  Object.keys(a).length === Object.keys(b).length && Object.keys(b).every(k => Object.hasOwn(a,k) && a[k] === b[k]);
const FIELDS = ["schema","purpose","repositoryId","repository","fork","branch","tag","draftId","tagCommit",
  "sourceSha","workflowSha","workflowPath","workflowId","runId","attempt","jobId","ownerId","writerId","environmentId",
  "environment","markerArtifactId","markerTransportSha","markerSha","markerSize","issuedAt","expiresAt","nonce","operation"];
const issuedAttempts = new WeakSet();

// Bound duplicate-member and nesting ambiguity before normal JSON decoding.
// The input is already byte-bounded and UTF-8 checked by each caller.
function strictJson(text) {
  let offset=0;
  const ws=()=>{while(/[\t\n\r ]/u.test(text[offset]??""))offset++;};
  const quoted=()=>{
    const re=/"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/yu;
    re.lastIndex=offset;const m=re.exec(text);require(m);offset=re.lastIndex;return JSON.parse(m[0]);
  };
  const walk=depth=>{
    require(depth<=64);ws();const c=text[offset];
    if(c==="{") {
      offset++;ws();const keys=new Set();
      if(text[offset]==="}"){offset++;return;}
      for(;;){ws();const key=quoted();require(!keys.has(key));keys.add(key);ws();require(text[offset++]===":");
        walk(depth+1);ws();const end=text[offset++];if(end==="}")return;require(end===",");}
    }
    if(c==="["){
      offset++;ws();if(text[offset]==="]"){offset++;return;}
      for(;;){walk(depth+1);ws();const end=text[offset++];if(end==="]")return;require(end===",");}
    }
    if(c==='"'){quoted();return;}
    const re=/(?:-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null)/yu;
    re.lastIndex=offset;require(re.exec(text));offset=re.lastIndex;
  };
  walk(0);ws();require(offset===text.length);return JSON.parse(text);
}
function canonical(raw) {
  require(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= 4096);
  const parsed = strictJson(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  require(parsed && typeof parsed === "object" && !Array.isArray(parsed) &&
    Object.keys(parsed).length === FIELDS.length && FIELDS.every(k => Object.hasOwn(parsed,k)));
  require(raw.equals(Buffer.from(JSON.stringify(Object.fromEntries(FIELDS.map(k => [k,parsed[k]])))+"\n")));
  return Object.freeze(parsed);
}

// The immutable manifest artifact is not self-referential. Its independently
// observed ID/transport digest and canonical bytes are bound to this same run.
function artifact(row, expected) {
  require(exact(row, expected));
}

export async function runSyntheticUpload() {
  throw Error("SYNTHETIC_UPLOAD_DISABLED_NATIVE_AUTHORITY_UNVERIFIED");
}

export async function rehearseSyntheticUpload(input, fixture) {
  let writes=0, phase="admission";
  const result = status => ({status,phase,writes,syntheticOnly:true,hostedAuthority:false,publicationApproved:false});
  try {
    require(fixture?.kind === "inert-synthetic-upload-fixture" && typeof fixture.fetchImpl === "function" &&
      fixture.fetchImpl !== globalThis.fetch && !issuedAttempts.has(fixture));
    issuedAttempts.add(fixture);
    const fetchImpl=fixture.fetchImpl;
    // Copy approved canonical bytes and trust scalars before any asynchronous
    // observation. The injected seam is not trusted native provider authority.
    require(Buffer.isBuffer(input.manifestBytes) && Buffer.isBuffer(input.markerBytes) &&
      !(input.manifestBytes.buffer instanceof SharedArrayBuffer) && !(input.markerBytes.buffer instanceof SharedArrayBuffer));
    const raw=Buffer.from(input.manifestBytes), marker=Buffer.from(input.markerBytes), row=canonical(raw);
    const ids=Object.freeze({...input.designated});
    const observedManifest=Object.freeze({...input.manifestArtifact});
    const manifestSha=HASH(raw), markerSha=HASH(marker);
    require(row.schema===1 && row.purpose==="synthetic-upload-rehearsal" && row.repositoryId===REPO &&
      row.repository==="altsun/manga-translator" && row.fork===true && row.branch==="fork-main" && row.tag===TAG &&
      row.environment===ENV && row.workflowPath===WORKFLOW && row.operation==="uploadAsset" && row.attempt===1 &&
      [row.draftId,row.workflowId,row.runId,row.jobId,row.ownerId,row.writerId,row.environmentId,row.markerArtifactId].every(POS) &&
      row.draftId!==503589588 && OID(row.tagCommit) && OID(row.sourceSha) && row.sourceSha===row.workflowSha &&
      row.tagCommit!==row.sourceSha && row.tagCommit!=="bcbac4650862ab39b94381d4c1464b69995e3118" &&
      SHA(row.markerTransportSha) && SHA(row.markerSha) && SHA(row.nonce) &&
      marker.length<=1024 && marker.equals(MARKER) && row.markerSize===marker.length && row.markerSha===markerSha &&
      POS(row.issuedAt) && POS(row.expiresAt) && row.expiresAt>row.issuedAt && row.expiresAt-row.issuedAt<=900000);
    const idFields=["ownerId","writerId","environmentId","workflowId","runId","jobId","draftId","tagCommit","workflowSha"];
    require(Object.keys(ids).length===idFields.length && idFields.every(k=>Object.hasOwn(ids,k)&&ids[k]===row[k]));
    require(POS(observedManifest.id) && observedManifest.id!==row.markerArtifactId && SHA(observedManifest.transportSha));
    const bindArtifact=(id,name,transportSha,bytesSha,size)=>({id,name,transportSha,bytesSha,size,repositoryId:REPO,
      runId:row.runId,attempt:1,sourceSha:row.sourceSha,complete:true,expired:false});
    const manifestExpected=bindArtifact(observedManifest.id,"synthetic-upload-approval-manifest",observedManifest.transportSha,manifestSha,raw.length);
    artifact(observedManifest,manifestExpected);
    const markerExpected=bindArtifact(row.markerArtifactId,"synthetic-upload-marker",row.markerTransportSha,markerSha,marker.length);
    artifact(input.markerArtifact,markerExpected);
    const scope=HASH(Buffer.from(JSON.stringify([REPO,row.draftId,TAG])));
    let last=0, claimId;
    const now=()=>{
      const t=fixture.now();
      require(POS(t)&&t>=last&&t>=row.issuedAt&&t<row.expiresAt&&exact(input.designated,ids));
      last=t;return t;
    };
    const fresh=async()=>{
      const a=await fixture.observeAuthority();
      now();
      require(exact(a,{result:"synthetic-fixture-exact-owner-grant",manifestSha,ownerId:ids.ownerId,writerId:ids.writerId,
        environmentId:ids.environmentId,environment:ENV,workflowId:ids.workflowId,workflowPath:WORKFLOW,
        workflowSha:ids.workflowSha,repositoryId:REPO,runId:ids.runId,attempt:1,jobId:ids.jobId,
        issuedAt:row.issuedAt,expiresAt:row.expiresAt,approvalComment:"manga-synthetic-upload-v1 sha256:"+manifestSha,
        residualRiskAccepted:true,manifestArtifactId:observedManifest.id,manifestTransportSha:observedManifest.transportSha}));
      // An already established external reservation is an injected synthetic
      // fixture here, never a native CAS result or a process-local substitute.
      const c=await fixture.observeDurableClaim();
      now();
      require(SHA(c?.claimId) &&
        exact(c,{result:"synthetic-fixture-new-exclusive-reservation",scope,manifestSha,claimId:c.claimId,terminal:false,runId:row.runId}));
      if(claimId===undefined) claimId=c.claimId;
      require(c.claimId===claimId);
      const target=await fixture.observeTagProof();
      now();
      require(exact(target,{result:"synthetic-fixture-signed-marker-only-tag",repositoryId:REPO,
        tag:TAG,commitSha:row.tagCommit,markerSha,linearMarkerOnly:true}));
    };
    now();await fresh();
    const api=adapterConstants.API_ORIGIN+adapterConstants.REPOSITORY_PATH;
    const release=api+"/releases/"+row.draftId;
    const upload=adapterConstants.UPLOADS_ORIGIN+adapterConstants.REPOSITORY_PATH+"/releases/"+row.draftId+"/assets?name="+NAME;
    const auth="Bearer synthetic-fixture-token-not-a-secret";
    // Fixed internal request constructors only; never export a generic write
    // primitive. Unlike the production adapter this synthetic-only census
    // conservatively refuses pagination.
    async function request(url,method,expectedStatus,body,download=false,assetRead=false) {
      require(!assetRead || (method==="GET" && expectedStatus===302 && !download && body===undefined &&
        url.startsWith(api+"/releases/assets/") && /^[1-9][0-9]{0,15}$/u.test(url.slice((api+"/releases/assets/").length))));
      const r=await fetchImpl(url,{method,redirect:download?"error":"manual",cache:"no-store",credentials:"omit",
        headers:download?{"Accept-Encoding":"identity"}:{Authorization:auth,Accept:assetRead?"application/octet-stream":"application/vnd.github+json",
          ...(method==="POST"?{"Content-Type":"application/octet-stream"}:{})},...(body?{body}:{}),signal:AbortSignal.timeout(5000)});
      require(r?.status===expectedStatus && r.redirected===false && r.url===url);
      return r;
    }
    async function bytes(r,limit,type) {
      require((r.headers?.get("content-type")||"").split(";")[0]===type);
      const declared=r.headers.get("content-length");
      require(declared===null || /^(?:0|[1-9][0-9]*)$/u.test(declared)&&Number(declared)<=limit);
      require(r.body&&typeof r.body.getReader==="function");
      let n=0;const chunks=[],reader=r.body.getReader();
      try { for(;;){const part=await reader.read();if(part.done)break;require(part.value instanceof Uint8Array);n+=part.value.length;require(n<=limit);chunks.push(Buffer.from(part.value));} }
      finally { await reader.cancel().catch(()=>{}); }
      require(declared===null || Number(declared)===n);
      return Buffer.concat(chunks);
    }
    async function json(url,method="GET",status=200,body) {
      const r=await request(url,method,status,body);
      require(r.headers.get("link")===null);
      return strictJson(new TextDecoder("utf-8",{fatal:true}).decode(await bytes(r,262144,"application/json")));
    }
    const assetMatches=a=>a && POS(a.id)&&a.name===NAME&&a.state==="uploaded"&&a.size===marker.length&&a.digest==="sha256:"+markerSha;
    async function readBytes(a) {
      require(assetMatches(a));
      // GitHub negotiates the download with the binary media type. This
      // rehearsal conservatively HOLDs a direct 200; only the exact 302
      // and independently verified signed-download read are admitted.
      const first=await request(api+"/releases/assets/"+a.id,"GET",302,undefined,false,true);
      const location=first.headers.get("location");
      const u=new URL(location);
      require(u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.hash&&
        ["objects.githubusercontent.com","release-assets.githubusercontent.com"].includes(u.hostname)&&typeof location==="string"&&location===u.href);
      const second=await request(location,"GET",200,undefined,true);
      require((await bytes(second,1024,"application/octet-stream")).equals(marker));
    }
    async function snapshot() {
      const t=await json(api+"/git/ref/tags/"+TAG);
      require(t?.ref==="refs/tags/"+TAG&&t.object?.type==="commit"&&t.object?.sha===row.tagCommit);
      const r=await json(release), list=await json(release+"/assets?per_page=100"), census=await json(api+"/releases?per_page=100&page=1");
      require(Array.isArray(census)&&census.length<100&&census.every(x=>x&&POS(x.id)&&typeof x.tag_name==="string"&&typeof x.draft==="boolean")&&
        new Set(census.map(x=>x.id)).size===census.length);
      const match=census.filter(x=>x.tag_name===TAG);
      require(match.length===1&&match[0].id===row.draftId&&match[0].draft===true&&
        match[0].immutable===false&&match[0].target_commitish===row.tagCommit&&match[0].prerelease===false&&
        match[0].name===TITLE&&match[0].body===BODY&&Array.isArray(match[0].assets)&&r?.id===row.draftId&&
        r.tag_name===TAG&&r.target_commitish===row.tagCommit&&r.name===TITLE&&r.body===BODY&&r.draft===true&&
        r.immutable===false&&r.prerelease===false&&Array.isArray(r.assets)&&Array.isArray(list)&&list.length===r.assets.length&&list.length===match[0].assets.length&&list.length<=1);
      if(!list.length)return null;
      require(assetMatches(list[0])&&assetMatches(r.assets[0])&&assetMatches(match[0].assets[0])&&list[0].id===r.assets[0].id&&list[0].id===match[0].assets[0].id);
      await readBytes(list[0]);return list[0].id;
    }
    phase="observe";
    const before=await snapshot();require(await snapshot()===before);
    await fresh();
    if(before!==null){require(await snapshot()===before);await fresh();phase="verified";return result("already-attached-verified");}
    phase="upload";
    require(await snapshot()===null);await fresh();now();
    require(HASH(marker)===markerSha);
    writes++;
    const a=await json(upload,"POST",201,marker);require(assetMatches(a));
    phase="verify";
    require(await snapshot()===a.id);await fresh();
    require(await snapshot()===a.id);await fresh();
    phase="verified";return result("attached-verified");
  } catch { return result("hold"); }
}

if(process.argv[1] && import.meta.url.startsWith("file:") && fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
  try { await runSyntheticUpload(); }
  catch { console.error("SYNTHETIC_UPLOAD_DISABLED_NATIVE_AUTHORITY_UNVERIFIED"); process.exitCode=2; }
}
