import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {HANDOFF_ENV_KEYS} from './hosted-lib.mjs';
import {observeReceiptRun,produceReceipt} from './receipt-run.mjs';
import {resolveReceipt} from './receipt-adapter.mjs';
const sha=c=>c.repeat(40),dig=c=>c.repeat(64),hash=b=>createHash('sha256').update(b).digest('hex');
const p='/repos/altsun/manga-translator',runPath=p+'/actions/runs/301';
const workflow='.github/workflows/release-attestation.yml',source={sha:sha('1'),tree:sha('2'),subject:'chore(release): bump version to 1.2.5',workflowPath:workflow};
const expect={sourceSha:source.sha,sourceTree:source.tree,runId:301};
const env={GITHUB_REPOSITORY:'altsun/manga-translator',GITHUB_REPOSITORY_ID:'1469579118',GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/fork-main',
 GITHUB_REF_PROTECTED:'true',GITHUB_RUN_ATTEMPT:'1',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_JOB:'publish',MANGA_RELEASE_RECEIPT_ENABLED:'true',
 GITHUB_WORKFLOW_REF:'altsun/manga-translator/'+workflow+'@refs/heads/fork-main',GITHUB_SHA:source.sha,SOURCE_SHA:source.sha,SOURCE_TREE:source.tree,
 GITHUB_RUN_ID:'301',ORIGINAL_RUN_ID:'301',BUILD_RUN_ID:'301',BUILD_ATTEMPT:'1',ARTIFACT_ID:'601',TRANSPORT_SHA:dig('3'),SUBJECT_SHA:dig('4'),
 BASELINE_SHA:sha('5'),BASELINE_VERSION:'1.2.2',RELEASE_VERSION:'1.2.5',RECEIPT_ARTIFACT_ID:'602'};
const exactRow={schema:1,repository:'altsun/manga-translator',sourceSha:source.sha,sourceTree:source.tree,sourceVersion:'1.2.5',runId:301,attempt:1,
 buildJobId:501,publishJobId:503,artifactId:601,transportSha:dig('3'),subjectSha:dig('4'),baselineSha:sha('5'),baselineVersion:'1.2.2',
 origin:'https://manga-translator-altsun.pages.dev'};
const literal=Buffer.from(JSON.stringify(exactRow)+'\n');
const authority=b=>({result:'verified-exact-served-baseline-attestation',repository:'altsun/manga-translator',workflow,
 signerWorkflowDigest:source.sha,sourceSha:source.sha,sourceRef:'refs/heads/fork-main',runId:301,attempt:1,
 runnerEnvironment:'github-hosted',subjectName:'served-baseline-receipt.json',subjectSha:hash(b)});
function fixture(phase='read',mutate=()=>{}){
 const success={status:'completed',conclusion:'success'},live={status:'in_progress',conclusion:null};
 const stepNames=['Verify exact prior and current subjects, publish once, observe or fail closed','Create exact served baseline receipt after verified publish','Attest served baseline receipt only','Retain immutable served baseline receipt'];
 const job=(id,name,state)=>({id,name,run_id:301,run_attempt:1,head_sha:source.sha,...state});
 const art=(id,name,sha,size)=>({id,name,expired:false,size_in_bytes:size,digest:'sha256:'+sha,workflow_run:{id:301,repository_id:1469579118,head_repository_id:1469579118,head_branch:'fork-main',head_sha:source.sha}});
 const original=art(601,'release-attestation-subject',dig('3'),120),receipt=art(602,'release-served-baseline-receipt',dig('6'),170);
 const jobs=[job(501,'build',success),job(502,'attest',success),{...job(503,'publish',phase==='read'?success:live),steps:stepNames.slice(0,phase==='read'?4:1).map(name=>({name,...success}))}];
 const v={repo:{id:1469579118,full_name:'altsun/manga-translator',private:false},branch:{name:'fork-main',protected:true,commit:{sha:source.sha,commit:{tree:{sha:source.tree}}}},
  workflow:{id:401,path:workflow,state:'active'},run:{id:301,run_attempt:1,workflow_id:401,path:workflow,repository:{id:1469579118},head_repository:{id:1469579118},
  head_sha:source.sha,head_branch:'fork-main',event:'push',...(phase==='read'?success:live)},jobs:{jobs,total_count:3},
  list:{artifacts:phase==='read'?[original,receipt]:[original],total_count:phase==='read'?2:1},original:structuredClone(original),receipt:structuredClone(receipt)};
 mutate(v);const get=async key=>{
  const map={[p]:v.repo,[p+'/branches/fork-main']:v.branch,[p+'/actions/workflows/release-attestation.yml']:v.workflow,[runPath]:v.run,
   [runPath+'/attempts/1/jobs?per_page=100']:v.jobs,[runPath+'/artifacts?per_page=100']:v.list,[p+'/actions/artifacts/601']:v.original,[p+'/actions/artifacts/602']:v.receipt};
  assert.ok(map[key],'fixed mock REST route');return structuredClone(map[key]);
 };return {get,v};
}
let produced=[];
await produceReceipt(env,fixture('produce').get,async b=>produced.push(b));
assert.equal(produced.length,1);assert.deepEqual(produced[0],literal);
let invoked=0;
const read=await resolveReceipt(env,source,fixture().get,async e=>{
 assert.deepEqual(e,{sourceSha:source.sha,runId:301,receiptTransportSha:dig('6'),receiptSize:170});
 invoked++;return {receiptBytes:literal,authority:authority(literal)};
});

assert.equal(invoked,1);assert.equal(read.baseline.sha,sha('5'));assert.equal(read.baseline.version,'1.2.2');
assert.equal(read.receiptSha,hash(literal));assert.equal(read.originalSubjectSha,dig('4'));
const obs=await read.observeRun({...expect,ubuntu:{runId:101,attempt:1,jobId:201},windows:{runId:102,attempt:1,jobId:202}},fixture().get);
assert.equal(obs.artifactId,601);assert.equal(obs.transportSha,dig('3'));assert.equal(obs.publishJobId,503);assert.equal(obs.publicationApproved,false);
let negatives=0;
for(const mutate of [
 v=>v.run.conclusion='failure',v=>v.run.run_attempt=2,v=>v.jobs.jobs[2].steps[0].conclusion='skipped',
 v=>v.jobs.jobs[2].steps[2].conclusion='failure',v=>v.list.artifacts.pop(),v=>v.list.artifacts.push({...v.receipt,id:603}),
 v=>v.list.artifacts[1].expired=true,v=>v.receipt.digest='sha256:'+dig('7'),v=>v.original.digest='sha256:'+dig('7'),
 v=>v.jobs.jobs[2].id=501,v=>v.branch.commit.sha=sha('9'),v=>v.receipt.workflow_run.id=302
]){
 await assert.rejects(resolveReceipt(env,source,fixture('read',mutate).get,async()=>{throw Error('must not verify when census invalid')}),/HOLD/);negatives++;
}
for(const key of ['baselineSha','artifactId','transportSha','publishJobId']){
 const forged=Buffer.from(JSON.stringify({...exactRow,[key]:key==='baselineSha'?source.sha:key==='transportSha'?dig('9'):999})+'\n');
 await assert.rejects(resolveReceipt(env,source,fixture().get,async()=>({receiptBytes:forged,authority:authority(forged)})));negatives++;
}
let writes=0;
await assert.rejects(produceReceipt(env,fixture('produce',v=>v.jobs.jobs[2].steps[0].conclusion='failure').get,async()=>writes++));
await assert.rejects(produceReceipt({...env,MANGA_RELEASE_RECEIPT_ENABLED:'false'},fixture('produce').get,async()=>writes++));
assert.equal(writes,0);negatives+=2;
// Verify the inactive original candidate is identical to the active workflow
// except exact job-level permission widening and receipt-only appended steps.
// This static comparison is for checkout text, not transport/archive byte
// integrity. Normalize CRLF only (retain lone CR, spaces and all semantics).
const checkoutText=text=>text.replaceAll('\r\n','\n');
const activeRaw=readFileSync(new URL('../../.github/workflows/release-attestation.yml',import.meta.url),'utf8');
const stagedRaw=readFileSync(new URL('./original-release-with-receipt.staged.yml',import.meta.url),'utf8');
function installedReceipt(activeInput,stagedInput) {
 const active=checkoutText(activeInput),staged=checkoutText(stagedInput);
 const start=staged.indexOf('      - name: Create exact served baseline');
 assert.ok(start>=0,'exact receipt suffix anchor');
 const suffix=staged.slice(start);
 const stripped=staged.slice(0,start).replace('      attestations: write # includes read; separately approved only\n      id-token: write # job-wide; separate owner approval required','      attestations: read');
 // Exact prior active bytes at 3a9adf4 (CRLF normalization only).
 assert.equal(hash(Buffer.from(stripped)),'5c1a71f77cd52f140c9a4f7558b21235f51125b8261a5a374344b99c1109130e');
 assert.equal(active,staged,'installed active receipt workflow must equal the reviewed staged source');
 assert.equal((suffix.match(/subject-path:/g)||[]).length,1);
 assert.match(suffix,/subject-path:.*served-baseline-receipt.json/);
 assert.doesNotMatch(suffix,/manga-static.tar|CLOUDFLARE_API_TOKEN|deploy|npm ci/);
 assert.equal((suffix.match(/if: success\(\) && vars\.MANGA_RELEASE_RECEIPT_ENABLED == 'true'/g)||[]).length,3);
}
installedReceipt(activeRaw,stagedRaw);
const crlf=text=>checkoutText(text).replaceAll('\n','\r\n');
installedReceipt(crlf(activeRaw),crlf(stagedRaw));
installedReceipt(activeRaw,crlf(stagedRaw));
installedReceipt(crlf(activeRaw),stagedRaw);
assert.throws(()=>installedReceipt(crlf(activeRaw),crlf(stagedRaw.replace('contents: read','contents: write'))));
assert.throws(()=>installedReceipt(activeRaw,stagedRaw.replace('contents: read','contents: read ')));
assert.throws(()=>installedReceipt(activeRaw.replace('MANGA_RELEASE_RECEIPT_ENABLED','MANGA_RELEASE_RECEIPT_ALWAYS'),stagedRaw));
assert.throws(()=>installedReceipt(stagedRaw.replace("vars.MANGA_RELEASE_RECEIPT_ENABLED == 'true'","true"),stagedRaw.replace("vars.MANGA_RELEASE_RECEIPT_ENABLED == 'true'","true")));
assert.equal(checkoutText('a\rb'),'a\rb');
const downstream=checkoutText(readFileSync(new URL('./release-github-release-with-receipt.staged.yml',import.meta.url),'utf8'));
assert.equal((downstream.match(/github\.run_attempt == 1/g)||[]).length,2,'both staged jobs refuse rerun attempts');
for(const key of HANDOFF_ENV_KEYS) {
 const alias=key.replaceAll('-','_');
 const expected=key.includes('-')?"steps.prepare.outputs['"+key+"']":"steps.prepare.outputs."+key;
 assert.ok(downstream.includes('      '+alias+': ${{ '+expected+' }}'),'exact handoff producer key');
 assert.ok(downstream.includes('needs.prepare.outputs.'+alias),'exact handoff consumer key');
}
for(const key of ['receipt_id','receipt_transport_sha','receipt_sha','original_subject_sha']){
 assert.ok(downstream.includes(key+': ${{ steps.prepare.outputs.'+key+' }}'));
 assert.ok(downstream.includes('needs.prepare.outputs.'+key));
}
assert.equal((downstream.match(/artifact-ids: \$\{\{ steps.select-receipt.outputs.receipt_artifact_id \}\}/g)||[]).length,2);
assert.equal((downstream.match(/digest-mismatch: error/g)||[]).length,3);
let mutants=0;
const sourceText=checkoutText(readFileSync(new URL('./receipt-run.mjs',import.meta.url),'utf8'));
for (const [before,after,phase,mutation] of [
 ['stepOk(publish,PUBLISH_STEP)','true','produce',v=>v.jobs.jobs[2].steps[0].conclusion='failure'],
 ['row.expired===false','true','read',v=>{v.list.artifacts[1].expired=true;v.receipt.expired=true}],
]){
 assert.equal(sourceText.split(before).length,2);
 const url=new URL('./.receipt-run-mutant-'+mutants+'.mjs',import.meta.url);
 writeFileSync(url,sourceText.replace(before,after),{flag:'wx'});
 try{
   const m=await import(url.href);
   await assert.rejects(observeReceiptRun(expect,fixture(phase,mutation).get,phase));
   assert.equal((await m.observeReceiptRun(expect,fixture(phase,mutation).get,phase)).runId,301);mutants++;
 }finally{unlinkSync(url)}
}
console.log(JSON.stringify({producerPositive:1,readerPositive:1,projectedOriginalPositive:1,negative:negatives,mutants,checkoutCrlfControls:5,exactInstalledReceiptDiff:true,providerCalls:0,realAttestation:'NOT RUN'}));
