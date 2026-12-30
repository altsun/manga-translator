// Read-only owner acceptance evidence. No writer, signer or publication
// authority; exact separate hosted context and original-run receipts only.
import { appendFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixedGithubRead } from '../release-attestation-workflow/live-ci-read.mjs';
import { validateHostedContext, sourceFromCheckout, prepareObservation } from './hosted-lib.mjs';
import { selectReceipt, resolveReceipt, localReceiptVerifier } from './receipt-adapter.mjs';
import { exactDownloadFile, runSubjectBridge, buildReleaseInput } from './publish-github-release.mjs';
import { validateReleaseInput } from './policy.mjs';
const need=ok=>{if(!ok)throw Error('OWNER_OBSERVATION_HOLD');};
const sha=b=>createHash('sha256').update(b).digest('hex');
const positive=n=>Number.isSafeInteger(n)&&n>0;
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/u.test(s);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function selected(meta) {
  need(positive(meta?.original?.id)&&positive(meta?.receipt?.id)&&meta.original.id!==meta.receipt.id&&
    digest(meta.original.transportSha)&&digest(meta.receipt.transportSha)&&positive(meta.original.size)&&positive(meta.receipt.size));
  return {originalId:meta.original.id,originalSha:meta.original.transportSha,originalSize:meta.original.size,
    receiptId:meta.receipt.id,receiptSha:meta.receipt.transportSha,receiptSize:meta.receipt.size};
}
const defaults = Object.freeze({
  source:sourceFromCheckout,reader:fixedGithubRead,select:selectReceipt,resolve:resolveReceipt,
  receiptVerifier:localReceiptVerifier,prepare:prepareObservation,readTransport:dir=>{
    const bytes=exactDownloadFile(dir);
    return {bytes,path:join(dir,readdirSync(dir)[0])};
  },verifySubject:runSubjectBridge,
});
export async function runOwnerObservation(env=process.env, mode='verify', deps=defaults) {
  validateHostedContext(env,'owner-observe'); // before every source/provider/file access
  need(mode==='select'||mode==='verify');
  const source=deps.source(env),get=deps.reader(env.GITHUB_TOKEN);
  const initialMeta=await deps.select(env,source,get);
  const initial=selected(initialMeta);
  if(mode==='select')return {result:'selected-original-artifacts-only',...initial,publicationApproved:false};
  need(env.RECEIPT_ARTIFACT_ID===String(initial.receiptId)&&env.OWNER_ORIGINAL_ARTIFACT_ID===String(initial.originalId)&&
       env.OWNER_ORIGINAL_TRANSPORT_SHA===initial.originalSha&&env.OWNER_RECEIPT_TRANSPORT_SHA===initial.receiptSha);
  const served=await deps.resolve(env,source,get,deps.receiptVerifier(env));
  need(served?.receiptId===initial.receiptId&&served.receiptTransportSha===initial.receiptSha&&digest(served.receiptSha)&&
       digest(served.originalSubjectSha));
  const observation=await deps.prepare({env,source,get,role:'owner-observe',
    publicBaseline:served.baseline,observeRun:served.observeRun,expectedArtifactId:initial.originalId,
    expectedTransportSha:initial.originalSha});
  need(observation.observed.artifactSize===initial.originalSize);
  const downloaded=deps.readTransport(join(env.RUNNER_TEMP,'release-github-release-download'));
  need(Buffer.isBuffer(downloaded.bytes)&&downloaded.bytes.length===initial.originalSize&&sha(downloaded.bytes)===initial.originalSha);
  const {receipt,subjectBytes}=deps.verifySubject(env,process.cwd(),observation,downloaded.path);
  need(receipt.subjectSha===served.originalSubjectSha);
  // Reuse exact actual policy, not a second release-admission oracle.
  const input=buildReleaseInput(observation,receipt,subjectBytes);
  const expected=validateReleaseInput(input);
  need(same(initialMeta,await deps.select(env,source,get)));
  const {subjectBytes:_privateBytes,...metadata}=expected;
  const record={result:'verified-original-for-owner-observation-only',...metadata,
    originalAttempt:1,originalWorkflowId:observation.observed.workflowId,
    buildJobId:observation.observed.buildJobId,signerJobId:observation.observed.signerJobId,publishJobId:observation.observed.publishJobId,
    receiptArtifactId:served.receiptId,receiptTransportSha:served.receiptTransportSha,receiptSha:served.receiptSha,
    signingApproved:false,publicationApproved:false,hardExclusive:false};
  return Object.freeze({...record,ownerObservationSha:sha(Buffer.from(JSON.stringify(record)+'\n'))});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{
    const mode=process.argv[2]??'verify';
    need(process.argv.length===(mode==='verify'?2:3));
    const result=await runOwnerObservation(process.env,mode);
    if(mode==='select'){
      need(typeof process.env.GITHUB_OUTPUT==='string'&&process.env.GITHUB_OUTPUT.length>0);
      appendFileSync(process.env.GITHUB_OUTPUT,
        'original_id='+result.originalId+'\noriginal_sha='+result.originalSha+'\nreceipt_id='+result.receiptId+'\nreceipt_sha='+result.receiptSha+'\n');
    }else console.log(JSON.stringify(result));
  }catch{console.error('OWNER_OBSERVATION_HOLD');process.exitCode=1;}
}
