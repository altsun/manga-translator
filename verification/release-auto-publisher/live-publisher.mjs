// Hosted final job only. This file is not a workflow or credential authority.
// Offline tests use the pure transaction boundary; never execute a live upload.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,readdirSync,lstatSync,realpathSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {pagesProtocol,pagesTarget} from './pages-adapter.mjs';
import {makePagesTransport} from './live-transport.mjs';
import {observePublisherRun,qualifyAutomaticBuild,servedDigest} from './controller.mjs';
import {fixedGithubRead} from '../release-attestation-workflow/live-ci-read.mjs';
import {validateHostedContext} from '../release-attestation-workflow/run-live-build-gate.mjs';
import {lockedUploader,uploadPlan} from './uploader/plan.mjs';
import {createDiagnostic,diagnosticFor,fixedError,childDiagnostic} from './diagnostics.mjs';
const need=(ok,m)=>{if(!ok)throw Error(m);};
const oid=x=>typeof x==='string'&&/^(?!0{40}$)[a-f0-9]{40}$/u.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/u.test(x);
const numeric=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/u.test(x)&&Number.isSafeInteger(Number(x));
const validVersion=x=>typeof x==='string'&&/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(x);
const sameDeployment=(a,b)=>uuid(a?.id)&&a.id===b?.id&&a.sha===b?.sha&&a.url===b?.url&&a.status==='success'&&b.status==='success'&&a.environment==='production'&&b.environment==='production';
const safeSkip=r=>r.skipped===true&&r.trigger==='github:push'&&r.stage==='queued'&&r.status==='idle'&&r.allStagesIdle===true&&r.skipReason==='production_deployments_disabled'&&r.branch==='fork-main'&&r.dirty===false;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sameCi=(a,b)=>['runId','attempt','jobId'].every(k=>a[k]===b[k]);
const runOnce=new WeakSet();
function matches(o,digest){return o?.servedDigest===digest&&o.headersVerified===true;}
function known(o){return hex(o?.servedDigest)&&typeof o.headersVerified==='boolean';}
// One-shot boundary. The adapter establishes actual independent evidence;
// this function only compares the literal exact deployment/digest receipts.
export async function executeOnePublication({sourceSha,candidateDigest,baseline,baselineDigest,initialRows},io) {
  need(oid(sourceSha)&&hex(candidateDigest)&&hex(baselineDigest)&&uuid(baseline?.id)&&baseline.sha!==sourceSha&&!runOnce.has(io),'Invalid or used release attempt');
  const pre=await io.preflight();
  need(sameDeployment(pre.canonical,baseline)&&pre.candidateAbsent===true&&pre.uncertainPredecessor===false&&equal(pre.rows,initialRows),'Release precondition changed');
  need(!runOnce.has(io),'Release attempt already consumed');
  runOnce.add(io);
  try{await io.upload();}catch(error){return {result:'upload-unconfirmed-hold',attempts:1,rollbacks:0,diagnostic:diagnosticFor('UPLOAD',error,'ASSET_TRANSPORT')};}
  let post;
  try{post=await io.afterUpload();}catch(error){return {result:'postdeploy-identity-unknown-hold',attempts:1,rollbacks:0,diagnostic:diagnosticFor('POST_UPLOAD',error,'IDENTITY')};}
  if(!uuid(post?.candidate?.id)||post.candidate.id===baseline.id||post.candidate.sha!==sourceSha||!sameDeployment(post.canonical,post.candidate)||post.uniqueNewCandidate!==true)return {result:'postdeploy-identity-unknown-hold',attempts:1,rollbacks:0};
  const candidate=post.candidate;
  if(matches(post.public,candidateDigest)&&matches(post.immutable,candidateDigest))return {result:'published-verified',attempts:1,rollbacks:0,deploymentId:candidate.id};
  if(!known(post.public)||!known(post.immutable))return {result:'postdeploy-content-unknown-hold',attempts:1,rollbacks:0};
  let preRollback;
  try{preRollback=await io.beforeRollback(candidate);}catch(error){return {result:'rollback-identity-unknown-hold',attempts:1,rollbacks:0,diagnostic:diagnosticFor('BEFORE_ROLLBACK',error,'IDENTITY')};}
  if(!sameDeployment(preRollback?.canonical,candidate)||!sameDeployment(preRollback?.baseline,baseline)||!matches(preRollback?.immutable,baselineDigest))return {result:'rollback-identity-unknown-hold',attempts:1,rollbacks:0};
  try{const result=await io.rollback(candidate,baseline);if(result?.outcome!=='confirmed'||result.deploymentId!==baseline.id)return {result:'rollback-unconfirmed-hold',attempts:1,rollbacks:1};}catch(error){return {result:'rollback-unconfirmed-hold',attempts:1,rollbacks:1,diagnostic:diagnosticFor('ROLLBACK',error,'REQUEST')};}
  let restored;
  try{restored=await io.afterRollback();}catch(error){return {result:'rollback-unconfirmed-hold',attempts:1,rollbacks:1,diagnostic:diagnosticFor('AFTER_ROLLBACK',error,'IDENTITY')};}
  return {result:sameDeployment(restored?.canonical,baseline)&&matches(restored?.public,baselineDigest)&&matches(restored?.immutable,baselineDigest)?'rollback-verified':'rollback-unconfirmed-hold',attempts:1,rollbacks:1};
}
function parsed(env) {
  validateHostedContext(env);
  need(env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_JOB==='publish'&&env.MANGA_RELEASE_AUTOMATION_ENABLED==='true'&&env.MANGA_RELEASE_PRODUCTION_ENABLED==='true'&&env.GITHUB_WORKFLOW_REF==='altsun/manga-translator/.github/workflows/release-attestation.yml@refs/heads/fork-main'&&env.GITHUB_WORKFLOW_SHA===env.GITHUB_SHA,'Wrong authorized release job');
  for(const k of ['ARTIFACT_ID','BUILD_RUN_ID','BUILD_ATTEMPT','UBUNTU_RUN','UBUNTU_ATTEMPT','UBUNTU_JOB','WINDOWS_RUN','WINDOWS_ATTEMPT','WINDOWS_JOB'])need(numeric(env[k]),'Invalid numeric handoff');
  need(env.BUILD_RUN_ID===env.GITHUB_RUN_ID&&env.BUILD_ATTEMPT==='1'&&env.SOURCE_SHA===env.GITHUB_SHA&&oid(env.SOURCE_TREE)&&oid(env.BASELINE_SHA)&&env.BASELINE_SHA!==env.GITHUB_SHA&&validVersion(env.RELEASE_VERSION)&&validVersion(env.BASELINE_VERSION)&&hex(env.TRANSPORT_SHA)&&hex(env.SUBJECT_SHA),'Wrong exact source handoff');
  const ci=prefix=>({runId:Number(env[prefix+'_RUN']),attempt:Number(env[prefix+'_ATTEMPT']),jobId:Number(env[prefix+'_JOB'])});
  return {sha:env.GITHUB_SHA,tree:env.SOURCE_TREE,version:env.RELEASE_VERSION,subject:`chore(release): bump version to ${env.RELEASE_VERSION}`,runId:Number(env.GITHUB_RUN_ID),ubuntu:ci('UBUNTU'),windows:ci('WINDOWS'),artifactId:Number(env.ARTIFACT_ID)};
}
function paths(manifest) {need(manifest&&Object.keys(manifest).length>=4&&Object.keys(manifest).length<=128&&['index.html','_headers','src/version.js','src/build-info.js'].every(p=>Object.hasOwn(manifest,p))&&Object.keys(manifest).every(p=>['index.html','_headers'].includes(p)||/^(src|vendor)\/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,126}$/u.test(p)&&!p.endsWith('.'))&&Object.values(manifest).every(hex),'Invalid inspected manifest');return Object.keys(manifest).map(path=>({path}));}
function oneDownloadedFile(dir){need(lstatSync(dir).isDirectory()&&realpathSync(dir)===dir,'Wrong download directory');const names=readdirSync(dir);need(names.length===1,'Expected single retained ZIP');const p=join(dir,names[0]);need(realpathSync(p)===p&&lstatSync(p).isFile()&&lstatSync(p).size<=34*1024*1024,'Invalid transport');return p;}
async function main(env,diagnostic) {
  diagnostic.mark('HOSTED_CONTEXT','IDENTITY');
  const source=parsed(env);
  diagnostic.mark('LOCAL_SOURCE','IDENTITY');
  const root=realpathSync(process.cwd()),tmp=realpathSync(env.RUNNER_TEMP);
  need(root===realpathSync(env.GITHUB_WORKSPACE)&&root!==tmp,'Wrong checked-out source');
  const runHome=mkdtempSync(join(tmp,'manga-release-home-')),uploadHome=mkdtempSync(join(tmp,'manga-release-uploader-home-')),scratch=mkdtempSync(join(tmp,'manga-release-publish-')),stage=join(scratch,'checked-static');
  const token=env.CLOUDFLARE_API_TOKEN;
  diagnostic.mark('HOSTED_CONTEXT','IDENTITY');
  const officialGet=fixedGithubRead(env.GITHUB_TOKEN),protocol=pagesProtocol(makePagesTransport(token));
  const get=async path=>{try{return await officialGet(path);}catch{throw fixedError('REQUEST');}};
  diagnostic.mark('LOCAL_SOURCE','IDENTITY');
  const gitEnv={PATH:'/usr/bin:/bin',HOME:runHome,GIT_CONFIG_NOSYSTEM:'1',LC_ALL:'C'};
  const git=(...args)=>execFileSync('/usr/bin/git',['--no-replace-objects','-c','core.fsmonitor=false','-C',root,...args],{env:gitEnv,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:10000}).trim();
  need(git('rev-parse','HEAD^{commit}')===source.sha&&git('rev-parse','HEAD^{tree}')===source.tree&&git('show','-s','--format=%s','HEAD')===source.subject,'Checkout not exact protected release');
  const intervening=new Set(git('rev-list','--first-parent',env.BASELINE_SHA+'..'+source.sha).split('\n'));need(intervening.size<=128&&intervening.has(source.sha),'Invalid release ledger');
  diagnostic.mark('WORKFLOW_JOB_CENSUS','IDENTITY');
  const repo='/repos/altsun/manga-translator',workflow=await get(repo+'/actions/workflows/release-attestation.yml');
  const jobs=await get(repo+'/actions/runs/'+source.runId+'/attempts/1/jobs?per_page=100');
  const publish=jobs.jobs?.filter(j=>j.name==='publish'&&j.status==='in_progress');need(jobs.total_count===3&&publish?.length===1&&Number.isSafeInteger(publish[0].id)&&Number.isSafeInteger(workflow.id),'Wrong publisher job identity');
  diagnostic.mark('VERSION_CI_RECHECK','IDENTITY');
  const qualification=await qualifyAutomaticBuild({root,source,publicBaseline:{origin:pagesTarget.origin,sha:env.BASELINE_SHA,version:env.BASELINE_VERSION},origin:pagesTarget.origin},get);
  need(sameCi(qualification.ubuntu,source.ubuntu)&&sameCi(qualification.windows,source.windows),'CI changed since build');
  const expected={source,qualification,runId:source.runId,workflowId:workflow.id,publishJobId:publish[0].id,artifactId:source.artifactId,transportSha:env.TRANSPORT_SHA};
  diagnostic.mark('PUBLISHER_RUN_OBSERVATION','IDENTITY');
  await observePublisherRun(expected,get);
  const py=join(root,'verification/release-auto-publisher/prepare-runtime.py'),bridgeEnv={PATH:'/usr/bin:/bin',HOME:runHome,GH_TOKEN:env.GITHUB_TOKEN,LC_ALL:'C',PYTHONDONTWRITEBYTECODE:'1'};
  for(const key of ['GITHUB_REPOSITORY','GITHUB_REPOSITORY_ID','GITHUB_EVENT_NAME','GITHUB_REF','GITHUB_REF_PROTECTED','GITHUB_RUN_ATTEMPT','GITHUB_RUN_ID','GITHUB_SHA','GITHUB_WORKSPACE','RUNNER_ENVIRONMENT','RUNNER_TEMP','MANGA_RELEASE_AUTOMATION_ENABLED'])bridgeEnv[key]=env[key];
  function bridge(mode,request){
    const file=join(runHome,mode+'.json');writeFileSync(file,JSON.stringify(request),{flag:'wx',mode:0o600});
    let raw;
    try{raw=execFileSync('/usr/bin/python3',['-B',py,'--mode',mode,'--request',file,'--binary-sha','2b97bfda7384af0f6015b4dbe90e5179e85d875e0f074d83b29a38c62ac11bba'],{env:bridgeEnv,stdio:['ignore','pipe','pipe'],timeout:300000,maxBuffer:2*1024*1024,encoding:'utf8'});}
    catch(error){throw childDiagnostic(error?.stderr)??fixedError('ASSET_TRANSPORT');}
    try{return JSON.parse(raw);}catch{throw fixedError('MALFORMED_RESPONSE');}
  }
  diagnostic.mark('PAGES_CANONICAL_BASELINE','IDENTITY');
  const canonical=(await protocol.current()).canonical;need(canonical.sha===env.BASELINE_SHA,'Provider baseline changed');
  const immutable=await protocol.getDeployment(canonical.id);need(sameDeployment(canonical,immutable),'Unknown previous immutable deployment');
  diagnostic.mark('PRIOR_BRIDGE','ATTESTATION');
  const baseline=bridge('prior',{sourceTree:source.tree,runId:source.runId,baselineSha:env.BASELINE_SHA,baselineVersion:env.BASELINE_VERSION,canonical,immutable});
  need(baseline.baselineEvidence==='reconstructed-subject-verifier-boundary'&&baseline.providerRecheckRequired===true&&baseline.publicationApproved===false&&baseline.id===canonical.id&&baseline.sha===canonical.sha&&baseline.version===env.BASELINE_VERSION&&oid(baseline.tree)&&hex(baseline.servedDigest)&&hex(baseline.subjectSha)&&sameDeployment((await protocol.current()).canonical,canonical),'Prior attestation evidence mismatch');
  diagnostic.mark('CANDIDATE_BRIDGE','ASSET_TRANSPORT');
  const candidate=bridge('candidate',{sourceTree:source.tree,runId:source.runId,version:source.version,transportPath:oneDownloadedFile(join(tmp,'release-auto-download')),transportSha:env.TRANSPORT_SHA,subjectSha:env.SUBJECT_SHA,stage});
  need(candidate.result==='exact-current-subject-verifier-boundary'&&candidate.sourceSha===source.sha&&candidate.sourceTree===source.tree&&candidate.version===source.version&&candidate.runId===source.runId&&candidate.attempt===1&&candidate.subjectSha===env.SUBJECT_SHA&&candidate.transportSha===env.TRANSPORT_SHA&&candidate.publicationApproved===false,'Candidate attestation evidence mismatch');
  diagnostic.mark('CANDIDATE_MANIFEST','ASSET_TRANSPORT');
  const candidatePaths=paths(candidate.manifest),baselinePaths=paths(baseline.manifest);
  // Stage bytes are checked again by uploadPlan immediately before the only invocation.
  const digest=servedDigest(candidatePaths.map(({path})=>({path,bytes:readFileSync(join(stage,path))})));
  diagnostic.mark('PROVIDER_CENSUS','IDENTITY');
  const initial=await protocol.stableCensus(source.sha);
  const uncertainty=rows=>rows.some(r=>r.environment==='production'&&intervening.has(r.sha)&&!safeSkip(r));
  need(!initial.priorCandidateDeployment&&!uncertainty(initial.rows),'Existing or unreconciled release attempt');
  diagnostic.mark('UPLOADER_TOOLCHAIN','TOOLCHAIN');
  const uploader=join(root,'verification/release-auto-publisher/uploader'),json=p=>JSON.parse(readFileSync(p,'utf8'));
  lockedUploader(json(join(uploader,'package.json')),json(join(uploader,'package-lock.json')));
  const cli=join(uploader,'node_modules/wrangler/bin/wrangler.js');need(json(join(uploader,'node_modules/wrangler/package.json')).version==='4.176.1','Wrong installed uploader');
  const observe=async (d,inventory)=>await protocol.served(d.url,inventory);
  const io={
    async preflight(){const census=await protocol.stableCensus(source.sha);const now=(await protocol.current()).canonical;need(sameDeployment(now,canonical)&&matches(await protocol.served(pagesTarget.origin,baselinePaths),baseline.servedDigest)&&matches(await observe(await protocol.getDeployment(canonical.id),baselinePaths),baseline.servedDigest),'Prior bytes changed before upload');await observePublisherRun(expected,get);need(sameDeployment((await protocol.current()).canonical,now),'Canonical changed before upload');return {canonical:now,rows:census.rows,candidateAbsent:!census.priorCandidateDeployment,uncertainPredecessor:uncertainty(census.rows)};},
    async upload(){const plan=uploadPlan({scratch,stage,cli,node:realpathSync(process.execPath),sourceSha:source.sha,releaseVersion:source.version,manifest:candidate.manifest});
      need(plan.account===pagesTarget.accountId&&plan.publicationApproved===false,'Wrong fixed upload plan');
      execFileSync(plan.command,plan.args,{cwd:plan.cwd,timeout:plan.timeoutMs,maxBuffer:1024*1024,stdio:['ignore','pipe','pipe'],env:{HOME:uploadHome,PATH:dirname(plan.command)+':/usr/bin:/bin',CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_ACCOUNT_ID:plan.account,CLOUDFLARE_API_TOKEN:token}});
    },
    async afterUpload(){const post=await protocol.stableCensus(source.sha),now=(await protocol.current()).canonical;
      const oldIds=new Set(initial.rows.map(r=>r.id)),oldProduction=initial.rows.filter(r=>r.environment==='production'&&!safeSkip(r));need(oldProduction.every(r=>post.rows.some(p=>equal(p,r))),'Prior production census changed');const fresh=post.rows.filter(r=>!oldIds.has(r.id)&&r.environment==='production'&&!safeSkip(r));
      need(fresh.length===1&&fresh[0].id===now.id&&fresh[0].sha===source.sha&&fresh[0].status==='success'&&fresh[0].stage==='deploy'&&fresh[0].trigger==='ad_hoc'&&!fresh[0].skipped&&!fresh[0].dirty&&fresh[0].branch==='fork-main','Unknown new provider identity');
      const deployed=await protocol.getDeployment(now.id);need(sameDeployment(now,deployed),'Unknown immutable deployment identity');
      const pub=await protocol.served(pagesTarget.origin,candidatePaths),imm=await observe(deployed,candidatePaths);need(sameDeployment((await protocol.current()).canonical,now),'Canonical changed after upload');return {candidate:deployed,canonical:now,uniqueNewCandidate:true,public:pub,immutable:imm};},
    async beforeRollback(d){const now=(await protocol.current()).canonical,old=await protocol.getDeployment(canonical.id),imm=await observe(old,baselinePaths);need(sameDeployment(now,d)&&sameDeployment((await protocol.current()).canonical,now),'Canonical changed before rollback');return {canonical:now,baseline:old,immutable:imm};},
    async rollback(d,b){return protocol.rollback({currentId:d.id,baselineId:b.id});},
    async afterRollback(){const now=(await protocol.current()).canonical,old=await protocol.getDeployment(canonical.id),imm=await observe(old,baselinePaths),pub=await protocol.served(pagesTarget.origin,baselinePaths);need(sameDeployment((await protocol.current()).canonical,now),'Canonical changed after rollback');return {canonical:now,public:pub,immutable:imm};}
  };
  diagnostic.mark('FINAL_PREFLIGHT','IDENTITY');
  const result=await executeOnePublication({sourceSha:source.sha,candidateDigest:digest,baseline:canonical,baselineDigest:baseline.servedDigest,initialRows:initial.rows},io);
  console.log(JSON.stringify(result));if(result.result!=='published-verified')process.exitCode=1;
}
// The CLI always invokes the fixed hosted main. The injectable runner/sink
// is an offline single-entrypoint verification seam, not a workflow input.
export async function runPublisherEntry(env,{run=main,emit=s=>console.error(s)}={}) {
  const diagnostic=createDiagnostic();
  try{await run(env,diagnostic);return true;}
  catch(error){emit(JSON.stringify(diagnostic.hold(error)));return false;}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))if(!await runPublisherEntry(process.env))process.exitCode=1;
