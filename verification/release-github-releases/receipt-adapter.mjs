// Staged read adapter. Local ZIP is obtained only by exact-ID pinned Actions
// download. No application rebuild, signed URL handling or release writes.
import {appendFileSync,lstatSync,realpathSync,readdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {fixedGithubRead} from '../release-attestation-workflow/official-github-read.mjs';
import {sourceFromCheckout,validateHostedContext,allowedBridgeEnvironment} from './hosted-lib.mjs';
import {observeReceiptRun,ORIGINAL_ARTIFACT,RECEIPT_ARTIFACT} from './receipt-run.mjs';
import {verifyServedBaselineReceipt} from './served-baseline-receipt.mjs';
import {observeOriginalReleaseRun} from './source-run.mjs';
const need=x=>{if(!x)throw Error('SERVED_BASELINE_RECEIPT_HOLD')};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const runPath=id=>'/repos/altsun/manga-translator/actions/runs/'+id+'/artifacts?per_page=100';
function expectedSource(env,source){
 need(env.MANGA_RELEASE_RECEIPT_ENABLED==='true'&&source.sha===env.SOURCE_SHA&&/^[1-9][0-9]{0,15}$/.test(env.ORIGINAL_RUN_ID));
 return {sourceSha:source.sha,sourceTree:source.tree,runId:Number(env.ORIGINAL_RUN_ID)};
}
export async function selectReceipt(env,source,get) {
 const meta=await observeReceiptRun(expectedSource(env,source),get,'read');
 need(meta.receipt&&meta.original.id!==meta.receipt.id);
 return meta;
}
export async function resolveReceipt(env,source,get,verifyTransport) {
 const expected=expectedSource(env,source);
 const meta=await selectReceipt(env,source,get);
 need(env.RECEIPT_ARTIFACT_ID===String(meta.receipt.id));
 const {receiptBytes,authority}=await verifyTransport({sourceSha:source.sha,runId:meta.runId,
  receiptTransportSha:meta.receipt.transportSha,receiptSize:meta.receipt.size});
 // The separately verified signed JSON states the original inner subject
 // digest. The actual original TAR verifier must independently compare it
 // before the writer is constructed. No self-claim treated as attestation.
 let row;
 try{row=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(receiptBytes))}catch{need(false)}
 const version=source.subject.match(/^chore\(release\): bump version to ((?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))$/u)?.[1];
 need(version);
 const baseline=verifyServedBaselineReceipt(receiptBytes,{
   sourceSha:source.sha,sourceTree:source.tree,sourceVersion:version,runId:meta.runId,
   buildJobId:meta.buildJobId,publishJobId:meta.publishJobId,artifactId:meta.original.id,
   transportSha:meta.original.transportSha,subjectSha:row.subjectSha,signerWorkflowDigest:source.sha
 },authority);
 need(same(meta,await selectReceipt(env,source,get)));
 const observeRun=async (input,reader)=>{
   need(input.runId===meta.runId&&input.sourceSha===expected.sourceSha&&input.sourceTree===expected.sourceTree);
   // Reuse the existing one-original-artifact verifier. Only project away the
   // separately authenticated receipt after exact complete census validation.
   const projected=async p=>{
     const x=await reader(p);
     if(p!==runPath(meta.runId))return x;
     need(x.total_count===2&&Array.isArray(x.artifacts)&&x.artifacts.length===2);
     const exact= (name,ref) => {
       const rows=x.artifacts.filter(a=>a.name===name&&a.id===ref.id&&a.expired===false&&a.size_in_bytes===ref.size&&a.digest==='sha256:'+ref.transportSha);
       need(rows.length===1);return rows[0];
     };
     const original=exact(ORIGINAL_ARTIFACT,meta.original);
     exact(RECEIPT_ARTIFACT,meta.receipt);
     return {total_count:1,artifacts:[original]};
   };
   const observed=await observeOriginalReleaseRun(input,projected);
   need(observed.artifactId===meta.original.id&&observed.transportSha===meta.original.transportSha&&
        observed.buildJobId===meta.buildJobId&&observed.signerJobId===meta.signerJobId&&observed.publishJobId===meta.publishJobId&&
        same(meta,await selectReceipt(env,source,get)));
   return observed;
 };
 return Object.freeze({baseline,receiptId:meta.receipt.id,receiptTransportSha:meta.receipt.transportSha,
   receiptSha:baseline.receiptSha,originalSubjectSha:row.subjectSha,observeRun});
}
export function localReceiptVerifier(env,root=process.cwd()){
 return expected=>{
   const dir=join(resolve(env.RUNNER_TEMP),'release-served-receipt-download');
   need(realpathSync(dir)===dir&&lstatSync(dir).isDirectory());
   const names=readdirSync(dir);need(names.length===1);
   const file=join(dir,names[0]),info=lstatSync(file);
   need(realpathSync(file)===file&&info.isFile()&&info.nlink===1&&info.size===expected.receiptSize&&info.size<=64*1024);
   const scratch=mkdtempSync(join(resolve(env.RUNNER_TEMP),'receipt-verification-'));
   const home=mkdtempSync(join(tmpdir(),'receipt-verifier-home-'));
   try{
     const request=join(scratch,'request.json');
     writeFileSync(request,JSON.stringify({...expected,transportPath:file}),{flag:'wx',mode:0o600});
     const child={...allowedBridgeEnvironment(env,home),GITHUB_EVENT_NAME:env.GITHUB_EVENT_NAME,GITHUB_JOB:env.GITHUB_JOB,GITHUB_WORKFLOW_REF:env.GITHUB_WORKFLOW_REF};
     const stdout=execFileSync('python3',['-B',join(root,'verification/release-github-releases/verify-receipt-transport.py'),request],
       {cwd:root,env:child,encoding:'utf8',timeout:120000,maxBuffer:16384,stdio:['ignore','pipe','pipe']});
     const parsed=JSON.parse(stdout);need(typeof parsed.receipt==='string'&&parsed.receipt.length<=5500);
     const bytes=Buffer.from(parsed.receipt,'base64');need(bytes.toString('base64')===parsed.receipt&&bytes.length<=4096);
     return {receiptBytes:bytes,authority:parsed.authority};
   } finally {rmSync(scratch,{recursive:true,force:true});rmSync(home,{recursive:true,force:true});}
 };
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
   const env=process.env;validateHostedContext(env,env.GITHUB_JOB);
   const source=sourceFromCheckout(env);
   const meta=await selectReceipt(env,source,fixedGithubRead(env.GITHUB_TOKEN));
   need(typeof env.GITHUB_OUTPUT==='string'&&env.GITHUB_OUTPUT.length>0);
   appendFileSync(env.GITHUB_OUTPUT,'receipt_artifact_id='+meta.receipt.id+'\n',{encoding:'utf8'});
 }catch{console.error('SERVED_BASELINE_RECEIPT_HOLD');process.exitCode=1}
}
