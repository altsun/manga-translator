import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { rehearseDraftUpload } from "./policy.mjs";
import { rehearseNativeDraftUpload, runDraftUpload } from "./entry.mjs";
import { parseUploadManifest } from "./manifest.mjs";
import { createGithubReleaseAdapter } from "../release-github-releases/github-release-adapter.mjs";
// Reuse the existing local synthetic exact release input contract; no live
// provider is used, and the expected outcomes below are independently literal.
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const REPO = 1469579118;
const WORKFLOW = '.github/workflows/release-attestation.yml';
const SUBJECT = 'manga-static.tar';
const SOURCE_SHA = '1'.repeat(40);
const SOURCE_TREE = '2'.repeat(40);
const BASELINE_SHA = '3'.repeat(40);
const BASELINE_VERSION = '1.2.3';
const VERSION = '1.2.4';
const TAG = `v${VERSION}`;
const SUBJECT_BYTES = Buffer.from('synthetic attested manga-static.tar bytes for release policy');
const SUBJECT_SHA = sha(SUBJECT_BYTES);
const TRANSPORT_SHA = sha(Buffer.from('synthetic retained transport ZIP bytes'));
const ARTIFACT_ID = 601;
const RUN_ID = 301;
const ASSET_ID = 2001;
const RELEASE_ID = 1001;

function makeInput() {
  const ci = {
    ubuntu: { runId: 101, attempt: 1, jobId: 201 },
    windows: { runId: 102, attempt: 1, jobId: 202 },
  };
  return {
    repository: { id: REPO, fullName: 'altsun/manga-translator', private: false },
    source: {
      ref: 'refs/heads/fork-main', branch: 'fork-main', event: 'push',
      protected: true, attempt: 1, sha: SOURCE_SHA, tree: SOURCE_TREE,
      subject: `chore(release): bump version to ${VERSION}`, version: VERSION,
      workflowPath: WORKFLOW,
    },
    baseline: { sha: BASELINE_SHA, version: BASELINE_VERSION },
    qualification: {
      result: 'qualified-version-and-ci-observation-only',
      sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, version: VERSION,
      baselineSha: BASELINE_SHA, baselineVersion: BASELINE_VERSION,
      signingApproved: false, publicationApproved: false,
      ubuntu: { ...ci.ubuntu }, windows: { ...ci.windows },
    },
    ciRecheck: {
      result: 'signer-ci-observation-only',
      signingApproved: false, publicationApproved: false,
    },
    originalRun: {
      id: RUN_ID, attempt: 1, workflowId: 401, workflowPath: WORKFLOW,
      event: 'push', headBranch: 'fork-main', headSha: SOURCE_SHA,
      repositoryId: REPO, headRepositoryId: REPO,
      status: 'completed', conclusion: 'success',
      buildJobId: 501, signerJobId: 502, publishJobId: 503,
      artifactId: ARTIFACT_ID, artifactName: 'release-attestation-subject',
      transportSha: TRANSPORT_SHA, artifactSize: 120,
    },
    artifact: {
      sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, version: VERSION,
      runId: RUN_ID, attempt: 1, artifactId: ARTIFACT_ID,
      transportSha: TRANSPORT_SHA, subjectSha: SUBJECT_SHA,
      subjectSize: SUBJECT_BYTES.length, subjectBytes: Buffer.from(SUBJECT_BYTES),
      memberCount: 5, canonicalTarVerified: true, sourceInventoryVerified: true,
      observedSignerJobId: 502,
      attestation: {
        verified: true, verifier: 'gh-attestation-verify-v1',
        runId: RUN_ID, attempt: 1, repositoryId: REPO,
        sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, subjectSha: SUBJECT_SHA,
        signerWorkflow: WORKFLOW, signerDigest: SOURCE_SHA,
        sourceRef: 'refs/heads/fork-main', githubHosted: true,
        issuer: 'https://token.actions.githubusercontent.com',
        predicateType: 'https://slsa.dev/provenance/v1',
        subjectName: SUBJECT,
      },
    },
  };
}

function expectedBody() {
  return [
    `Manga Translator ${VERSION}`,
    '',
    `Version: ${VERSION}`,
    `Release commit SHA: ${SOURCE_SHA}`,
    `Source tree SHA: ${SOURCE_TREE}`,
    'Ubuntu CI: run 101, attempt 1, job 201',
    'Windows CI: run 102, attempt 1, job 202',
    `Release workflow run: ${RUN_ID}, attempt 1`,
    'Build job: 501',
    'Attest job: 502',
    `Attested artifact ID: ${ARTIFACT_ID}`,
    `Artifact transport SHA-256: ${TRANSPORT_SHA}`,
    `Attested subject SHA-256: ${SUBJECT_SHA}`,
    `Attested subject: ${SUBJECT} (${SUBJECT_BYTES.length} bytes)`,
    `Baseline commit SHA: ${BASELINE_SHA}`,
    `Baseline version: ${BASELINE_VERSION}`,
    '',
  ].join('\n');
}

function expectedMetadata() {
  return {
    tag: TAG, name: `Manga Translator ${VERSION}`, body: expectedBody(),
    assetName: SUBJECT, assetDigest: `sha256:${SUBJECT_SHA}`,
    sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, version: VERSION,
    subjectSha: SUBJECT_SHA, subjectSize: SUBJECT_BYTES.length,
    transportSha: TRANSPORT_SHA, artifactId: ARTIFACT_ID, runId: RUN_ID,
  };
}

function assetRecord({ bytesVerified = true, bytesSha256 = SUBJECT_SHA,
  bytesSize = SUBJECT_BYTES.length, digest = `sha256:${SUBJECT_SHA}`,
  size = SUBJECT_BYTES.length, name = SUBJECT, state = 'uploaded', id = ASSET_ID } = {}) {
  return {
    id, name, size, digest, state,
    bytesVerified, bytesSha256, bytesSize,
  };
}

function releaseRecord({ id = RELEASE_ID, draft = false, assets = [assetRecord()],
  body = expectedBody(), name = `Manga Translator ${VERSION}`, tagName = TAG,
  targetCommitish = SOURCE_SHA, prerelease = false } = {}) {
  return { id, tagName, targetCommitish, name, body, draft, prerelease, assets };
}

function existingState(overrides = {}) {
  return {
    complete: true,
    tag: {
      exists: true, ref: `refs/tags/${TAG}`, objectType: 'commit',
      objectSha: SOURCE_SHA,
    },
    release: releaseRecord(),
    matchingReleases: [{ id: RELEASE_ID, tagName: TAG, draft: false }],
    ...overrides,
  };
}

function absentState() {
  return { complete: true, tag: { exists: false }, release: null, matchingReleases: [] };
}


const BIND = Object.freeze({ repositoryId: REPO, draftId: RELEASE_ID, tag: TAG,
  sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, subjectSha: SUBJECT_SHA,
  subjectSize: SUBJECT_BYTES.length, originalRun: RUN_ID, originalAttempt: 1,
  artifactId: ARTIFACT_ID, transportSha: TRANSPORT_SHA,
  ubuntuRun: 101, ubuntuAttempt: 1, ubuntuJob: 201,
  windowsRun: 102, windowsAttempt: 1, windowsJob: 202, operation: "upload-only" });
const NOW = 1000000;
function fixture(options = {}) {
  const input = makeInput();
  let state = existingState();
  state.release = { ...releaseRecord({ draft: true, assets: options.already ? [assetRecord()] : [] }), immutable: false };
  state.matchingReleases[0].draft = true;
  const approval = { result: "observed-exact-owner-approval", binding: { ...BIND },
    risk: "per-release-residual-writer-risk-accepted", writerScope: "exact-draft-upload-only",
    ownerId: 901, writerId: 902, environmentId: 903, workflowId: 904,
    runAttempt: 1, runId: 801, jobId: 802, issuedAt: NOW - 1000, expiresAt: NOW + 300000 };
  let claim, observed = 0, writes = 0, approvals = 0, clockReads = 0, claimReads = 0;
  if (options.invalidOwner) approval.ownerId++;
  if (options.invalidWriter) approval.writerId++;
  if (options.unknownApproval) approval.result = "unknown";
  if (options.futureApproval) approval.issuedAt = NOW + 1;
  if (options.wrongBinding) approval.binding.sourceSha = "9".repeat(40);
  if (options.noRisk) approval.risk = "unknown";
  if (options.wrongScope) approval.writerScope = "repository-write";
  if (options.expired) approval.expiresAt = NOW;
  if (options.wrongTag) state.tag.objectSha = "8".repeat(40);
  if (options.incomplete) state.complete = false;
  if (options.wrongDraft) state.release.id++;
  if (options.immutable) state.release.immutable = true;
  if (options.partial) state.release.assets = [assetRecord({ state: "starter" })];
  if (options.wrongDigest) state.release.assets = [assetRecord({ digest: "sha256:" + "f".repeat(64) })];
  if (options.badCi) input.originalRun.conclusion = "failure";
  if (options.badAttestation) input.artifact.attestation.verified = false;
  const io = { kind: "synthetic-draft-upload",
    async observe() {
      observed++;
      const copy = structuredClone(state);
      if (options.concurrentBefore && observed === 3) copy.release.assets = [assetRecord()];
      if (options.concurrentAfter && writes) copy.release.assets = [assetRecord({ id: ASSET_ID + 1 })];
      if (options.transientAfter && writes && observed === 4) copy.release.assets = [assetRecord({ id: ASSET_ID + 1 })];
      return copy;
    },
    async upload(id, expected) {
      writes++;
      assert.equal(id, RELEASE_ID);
      assert.equal(sha(expected.subjectBytes), SUBJECT_SHA);
      if (options.rejected422) throw Error("synthetic duplicate 422");
      state.release.assets = [assetRecord()];
      if (options.uncertain502) throw Error("synthetic unknown 502 after side effect");
      return assetRecord();
    },
  };
  const trust = { kind: "synthetic-authority", now() {
    clockReads++;
    if (options.firstClockZero && clockReads === 1) return 0;
    if (options.clockRegression && approvals === 1) return NOW + 1000;
    if (options.prewriteRegression && claimReads === 2) return NOW - 1;
    if (options.prewriteExpired && claimReads === 2) return NOW + 300000;
    if (options.postwriteRegression && writes) return NOW - 1;
    if (options.claimExpiryAfter && claimReads >= 4) return NOW + 300000;
    if (options.negativeIssued) return 1000;
    return NOW;
  }, ownerId: 901, writerId: 902, environmentId: 903, workflowId: 904,
    async observeApproval() {
      approvals++;
      const copy = structuredClone(approval);
      if (options.negativeIssued) { copy.issuedAt = -1; copy.expiresAt = 2000; }
      if (approvals > 1 && options.driftIdentity) {
        trust[options.driftIdentity] = 999;
        copy[options.driftIdentity] = 999;
      }
      if (options.changedApproval && approvals > 1) copy.jobId++;
      return copy;
    },
    async reserve(scope) { claim = { scope, id: 5010, reserved: !options.claimRefused }; return claim; },
    async readClaim() {
      claimReads++;
      if (options.claimIdentityDrift && claimReads === 2) trust.ownerId = 999;
      return options.lostClaim ? { ...claim, reserved: false } : claim;
    },
  };
  return { input, io, trust, writes: () => writes };
}
async function exercise(run, options, expectedStatus, expectedWrites) {
  const f = fixture(options);
  const r = await run(f.input, RELEASE_ID, f.io, f.trust);
  assert.equal(r.status, expectedStatus);
  assert.equal(r.writes, expectedWrites);
  assert.equal(f.writes(), expectedWrites);
  assert.equal(r.publicationApproved, false);
  assert.equal(r.hardExclusive, false);
  assert.equal(r.syntheticOnly, true);
}
const dimensions = ["invalidOwner", "wrongBinding", "noRisk", "wrongScope",
  "expired", "wrongTag", "incomplete", "wrongDraft", "invalidWriter"];
async function oracle(run) {
  let fp = 0, fn = 0;
  for (let i = 0; i < 2 ** dimensions.length; i++) {
    const options = Object.fromEntries(dimensions.map((key, bit) => [key, Boolean(i & (1 << bit))]));
    const f = fixture(options);
    const r = await run(f.input, RELEASE_ID, f.io, f.trust);
    // Independent literal admissible state: none of the nine negative
    // witnesses is present. Every other tuple must perform zero writes.
    const allow = i === 0;
    const admitted = r.status === "attached-verified" && r.writes === 1;
    fp += Number(admitted && !allow); fn += Number(allow && !admitted);
    assert.equal(r.writes, allow ? 1 : 0);
    assert.equal(f.writes(), r.writes);
    if (options.expired) assert.equal(r.phase, "ADMISSION");
  }
  assert.deepEqual([fp, fn], [0, 0]);
  const controls = [
    [{ already: true }, "already-attached-verified", 0],
    [{ unknownApproval: true }, "hold", 0],
    [{ futureApproval: true }, "hold", 0],
    [{ immutable: true }, "hold", 0],
    [{ partial: true }, "hold", 0],
    [{ wrongDigest: true }, "hold", 0],
    [{ badCi: true }, "hold", 0],
    [{ badAttestation: true }, "hold", 0],
    [{ claimRefused: true }, "hold", 0],
    [{ lostClaim: true }, "hold", 0],
    [{ changedApproval: true }, "hold", 0],
    [{ clockRegression: true }, "hold", 0],
    [{ firstClockZero: true }, "hold", 0],
    [{ negativeIssued: true }, "hold", 0],
    [{ driftIdentity: "ownerId" }, "hold", 0],
    [{ driftIdentity: "writerId" }, "hold", 0],
    [{ driftIdentity: "environmentId" }, "hold", 0],
    [{ driftIdentity: "workflowId" }, "hold", 0],
    [{ claimIdentityDrift: true }, "hold", 0],
    [{ prewriteRegression: true }, "hold", 0],
    [{ prewriteExpired: true }, "hold", 0],
    [{ postwriteRegression: true }, "hold", 1],
    [{ claimExpiryAfter: true }, "hold", 1],
    [{ concurrentBefore: true }, "hold", 0],
    [{ concurrentAfter: true }, "hold", 1],
    [{ transientAfter: true }, "hold", 1],
    [{ rejected422: true }, "hold", 1],
    [{ uncertain502: true }, "hold", 1],
  ];
  for (const [options, status, writes] of controls) await exercise(run, options, status, writes);
  const f = fixture({ uncertain502: true });
  const first = await run(f.input, RELEASE_ID, f.io, f.trust);
  const second = await run(f.input, RELEASE_ID, f.io, f.trust);
  assert.equal(first.writes, 1);
  assert.equal(second.writes, 0);
  assert.equal(f.writes(), 1);
  return controls.length + 1;
}
const controls = await oracle(rehearseDraftUpload);
// Explicit historical V2 coordinated change witness: replacing both the
// frozen-ID comparisons and identity drift fence must fail the literal oracle.
const legacyIdentity = fs.readFileSync(new URL("./policy.mjs", import.meta.url), "utf8")
  .replace("need(Object.entries(identity).every(([key, value]) => trust[key] === value));", "")
  .replace("approval.ownerId === identity.ownerId", "approval.ownerId === trust.ownerId")
  .replace("approval.writerId === identity.writerId", "approval.writerId === trust.writerId")
  .replace("approval.environmentId === identity.environmentId", "approval.environmentId === trust.environmentId")
  .replace("approval.workflowId === identity.workflowId", "approval.workflowId === trust.workflowId")
  .replace('"../release-github-releases/policy.mjs"', JSON.stringify(new URL("../release-github-releases/policy.mjs", import.meta.url).href));
const legacyRun = await import("data:text/javascript;base64," + Buffer.from(legacyIdentity).toString("base64"));
await assert.rejects(exercise(legacyRun.rehearseDraftUpload, { driftIdentity: "ownerId" }, "hold", 0), assert.AssertionError);

const policySource = fs.readFileSync(new URL("./policy.mjs", import.meta.url), "utf8");
const mutants = [
  ['approval.ownerId === identity.ownerId', 'true'],
  ['approval.writerId === identity.writerId', 'true'],
  ['sameBinding(approval.binding, bound) &&', 'true &&'],
  ['approval.risk === "per-release-residual-writer-risk-accepted"', 'true'],
  ['approval.writerScope === "exact-draft-upload-only"', 'true'],
  ['approval.expiresAt > now', 'true'],
  ['positive(now) && now >= lastObservedAt', 'positive(now)'],
  ['positive(now) && now >= lastObservedAt', 'Number.isSafeInteger(now) && now >= lastObservedAt'],
  ['positive(approval.issuedAt) && positive(approval.expiresAt)', 'Number.isSafeInteger(approval.issuedAt) && positive(approval.expiresAt)'],
  ['need(Object.entries(identity).every(([key, value]) => trust[key] === value));', ''],
  ['need(now < approved.expiresAt);', ''],

  ['row.tag.objectSha === expected.sourceSha', 'true'],
  ['row?.complete === true', 'true'],
  ['draft?.id === draftId', 'true'],
  ['need((await observe()) === null);', 'await observe();'],
  ['need((await observe()) === asset.id);', 'await observe();'],
];
let killed = 0;
for (const [old, replacement] of mutants) {
  assert.ok(policySource.includes(old));
  // Mutate actual source, import through data URL with fixed local policy
  // import resolved to file URL; no network, no live writer module.
  const source = policySource.replace(old, replacement)
    .replace('"../release-github-releases/policy.mjs"', JSON.stringify(new URL("../release-github-releases/policy.mjs", import.meta.url).href));
  const mutant = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  try { await oracle(mutant.rehearseDraftUpload); }
  catch (err) { assert.ok(err instanceof assert.AssertionError); killed++; }
}
console.log(JSON.stringify({ worlds: 512, admitted: 1, controls, FP: 0, FN: 0,
  mutants: mutants.length, killed, surviving: mutants.length - killed }));
assert.equal(killed, mutants.length, "material mutation coverage regressed");

const context={ownerId:901,writerId:902,environmentId:903,workflowId:904,runId:801,attempt:1,jobId:802};
const servedSha="d".repeat(64);
const manifest={
  schema:1,riskDecision:"per-release-residual-writer-risk-accepted",ownerId:901,writerId:902,environmentId:903,
  repositoryId:REPO,draftId:RELEASE_ID,tag:TAG,sourceSha:SOURCE_SHA,sourceTree:SOURCE_TREE,
  subjectSha:SUBJECT_SHA,subjectSize:SUBJECT_BYTES.length,transportSha:TRANSPORT_SHA,
  originalWorkflowId:401,originalRun:RUN_ID,originalAttempt:1,artifactId:ARTIFACT_ID,servedReceiptSha:servedSha,
  ubuntuRun:101,ubuntuAttempt:1,ubuntuJob:201,windowsRun:102,windowsAttempt:1,windowsJob:202,
  workflowPath:".github/workflows/release-github-release.yml",workflowId:904,runId:801,attempt:1,jobId:802,
  issuedAt:NOW-1000,expiresAt:NOW+300000,operations:["uploadAsset"],nonce:"c".repeat(64)
};
const encode=row=>Buffer.from(JSON.stringify(row)+"\n");
const parsed=parseUploadManifest(encode(manifest),makeInput(),servedSha,context,NOW);
assert.equal(parsed.manifestSha,sha(encode(manifest)));
for(const [key,value] of [
  ["draftId",0],["ownerId",999],["writerId",999],["environmentId",999],["jobId",999],
  ["sourceSha","8".repeat(40)],["subjectSha","f".repeat(64)],["windowsJob",999],
  ["artifactId",999],["servedReceiptSha","a".repeat(64)],["operations",["uploadAsset","publish"]],
  ["expiresAt",NOW],["issuedAt",NOW+1],["nonce","bad"],["riskDecision","hard-exclusive"],
]) assert.throws(()=>parseUploadManifest(encode({...manifest,[key]:value}),makeInput(),servedSha,context,NOW));
assert.throws(()=>parseUploadManifest(Buffer.from(JSON.stringify(manifest)),makeInput(),servedSha,context,NOW));
assert.throws(()=>parseUploadManifest(Buffer.from(JSON.stringify(manifest).replace('"schema":1','"schema":2,"schema":1')+"\n"),makeInput(),servedSha,context,NOW));
assert.throws(()=>parseUploadManifest(encode({...manifest,extra:1}),makeInput(),servedSha,context,NOW));

function fakeNative({already=false,failStatus=0,badTag=false,badBytes=false,badApproval=false}={}) {
  let assets=already?[assetRecord()]:[], writes=0;
  const calls=[];
  const api="https://api.github.com/repos/altsun/manga-translator";
  const upload="https://uploads.github.com/repos/altsun/manga-translator/releases/"+RELEASE_ID+"/assets?name=manga-static.tar";
  const blob="https://objects.githubusercontent.com/synthetic/"+ASSET_ID;
  const rawAsset=a=>({id:a.id,name:a.name,size:a.size,digest:a.digest,state:a.state});
  const rawRelease=()=>({id:RELEASE_ID,tag_name:TAG,target_commitish:SOURCE_SHA,name:expectedMetadata().name,
    body:expectedBody(),draft:true,immutable:false,prerelease:false,assets:assets.map(rawAsset)});
  function response(url,status,body,headers={}) {
    const bytes=body===null?null:Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body));
    return {url,status,redirected:false,headers:new Headers(headers),body:bytes===null?null:new ReadableStream({
      start(controller){controller.enqueue(new Uint8Array(bytes));controller.close();}
    })};
  }
  const json=(url,body,status=200)=>response(url,status,body,{"content-type":"application/json"});
  const fetchImpl=async(url,init)=>{
    calls.push({url,method:init.method});
    if(init.method==="POST"){
      assert.equal(url,upload);assert.equal(sha(Buffer.from(init.body)),SUBJECT_SHA);
      assert.equal(new Headers(init.headers).get("content-type"),"application/octet-stream");
      writes++;
      if(failStatus===422)return json(url,{message:"fixture duplicate"},422);
      assets=[assetRecord()];
      if(failStatus===502)return json(url,{message:"fixture unknown"},502);
      return json(url,rawAsset(assets[0]),201);
    }
    assert.equal(init.method,"GET");
    if(url===api+"/git/ref/tags/"+TAG)return json(url,{ref:"refs/tags/"+TAG,object:{type:"commit",sha:badTag?"e".repeat(40):SOURCE_SHA}});
    if(url===api+"/releases/"+RELEASE_ID)return json(url,rawRelease());
    if(url===api+"/releases/"+RELEASE_ID+"/assets?per_page=100")return json(url,assets.map(rawAsset));
    if(url===api+"/releases?per_page=100&page=1")return json(url,[rawRelease()]);
    if(url===api+"/releases/assets/"+ASSET_ID)return response(url,302,null,{location:blob});
    if(url===blob){
      assert.equal(new Headers(init.headers).has("authorization"),false);
      const bytes=Buffer.from(SUBJECT_BYTES);if(badBytes)bytes[0]^=1;
      return response(url,200,bytes,{"content-type":"application/octet-stream"});
    }
    if(url===api+"/actions/runs/801")return json(url,{id:801,workflow_id:904,path:manifest.workflowPath,run_attempt:1,event:"workflow_run",
      status:"in_progress",head_sha:SOURCE_SHA,head_branch:"fork-main",repository:{id:REPO},head_repository:{id:REPO}});
    if(url===api+"/actions/runs/801/attempts/1/jobs?per_page=100")return json(url,{total_count:2,jobs:[
      {name:"prepare",id:800,run_id:801,run_attempt:1,head_sha:SOURCE_SHA,status:"completed",conclusion:"success"},
      {name:"publish",id:802,run_id:801,run_attempt:1,head_sha:SOURCE_SHA,status:"in_progress",conclusion:null}]});
    if(url===api+"/actions/runs/801/approvals")return json(url,[{user:{id:901},state:"approved",
      comment:(badApproval?"manga-release-window-v1":"manga-draft-upload-v1")+" sha256:"+parsed.manifestSha,
      environments:[{id:903,name:"manga-release-github-releases"}]}]);
    throw Error("unexpected fixed endpoint");
  };
  return {fetchImpl,calls,writes:()=>writes};
}
for(const [options,status,writes] of [
  [{}, "attached-verified",1],[{already:true},"already-attached-verified",0],
  [{failStatus:422},"hold",1],[{failStatus:502},"hold",1],
  [{badTag:true},"hold",0],[{already:true,badBytes:true},"hold",0],
]) {
  const f=fakeNative(options), g=fixture();
  const r=await rehearseNativeDraftUpload(g.input,RELEASE_ID,{fetchImpl:f.fetchImpl,trust:g.trust});
  assert.equal(r.status,status);
  assert.equal(r.writes,writes);
  assert.equal(f.writes(),writes);
  assert.ok(f.calls.every(x=>["GET","POST"].includes(x.method)));
  assert.ok(f.calls.filter(x=>x.method==="POST").every(x=>x.url.endsWith("/assets?name=manga-static.tar")));
}
const approvedNative=fakeNative();
const observed=await createGithubReleaseAdapter({token:"synthetic-fixture-token-not-a-secret",fetchImpl:approvedNative.fetchImpl}).observeDraftUploadApproval(parsed);
assert.equal(observed.result,"observed-exact-upload-owner-approval");
assert.equal(observed.writerVerified,false);
assert.equal(observed.durableClaimVerified,false);
const wrongApproval=fakeNative({badApproval:true});
await assert.rejects(createGithubReleaseAdapter({token:"synthetic-fixture-token-not-a-secret",fetchImpl:wrongApproval.fetchImpl}).observeDraftUploadApproval(parsed));
await assert.rejects(runDraftUpload({}),/DRAFT_UPLOAD_DISABLED/);
const workflow=fs.readFileSync(new URL("./upload-only.staged.yml",import.meta.url),"utf8");
assert.match(workflow,/contents: read/);
assert.equal((workflow.match(/contents: write/g)||[]).length,1);
assert.match(workflow,/environment: manga-release-github-releases/);
assert.match(workflow,/MANGA_RELEASE_DRAFT_UPLOAD_ENABLED == 'true'/);
assert.match(workflow,/run: node verification\/release-draft-upload\/entry.mjs/);
assert.doesNotMatch(workflow,/run: node verification\/release-github-releases\/publish-github-release.mjs|id-token: write|CLOUDFLARE_API_TOKEN|workflow_dispatch:/);
const entry=fs.readFileSync(new URL("./entry.mjs",import.meta.url),"utf8");
assert.match(entry,/DRAFT_UPLOAD_WRITER_AND_DURABLE_CLAIM_UNVERIFIED/);
console.log(JSON.stringify({nativeTransportCases:6,manifestNegatives:18,approvalControls:2,hostedDisabled:1,actualProviderCalls:0}));