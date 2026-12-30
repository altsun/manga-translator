// Staged contract only. The separate trusted verifier is never enabled until
// approved hosted integration. Never call this with a boolean supplied by an HTTP/user payload.
import {createHash} from 'node:crypto';
const sha1=/^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u;
const sha256=/^[a-f0-9]{64}(?![\s\S])/u;
const version=/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?![\s\S])/u;
const oidEquivalent=(a,b)=>typeof a==='string'&&sha1.test(a)&&a===b;
const id=v=>Number.isSafeInteger(v)&&v>0;
const need=(yes)=>{if(!yes)throw Error('SERVED_BASELINE_RECEIPT_UNVERIFIED')};
const repo='altsun/manga-translator', workflow='.github/workflows/release-attestation.yml';
const fields=['schema','repository','sourceSha','sourceTree','sourceVersion','runId','attempt','buildJobId','publishJobId','artifactId','transportSha','subjectSha','baselineSha','baselineVersion','origin'];
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
// Build/publish job IDs are independently observed REST correlation.
// The signed receipt bytes bind the stated IDs, not the actual executing job.
// "authority" must be the result of independently pinned exact receipt
// attestation verification, not parsed from the receipt or its manifest.
export function verifyServedBaselineReceipt(bytes, expected, authority) {
  need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=4096);
  need(expected&&sha1.test(expected.sourceSha)&&sha1.test(expected.sourceTree)&&version.test(expected.sourceVersion)&&
    id(expected.runId)&&id(expected.buildJobId)&&id(expected.publishJobId)&&expected.buildJobId!==expected.publishJobId&&
    id(expected.artifactId)&&sha256.test(expected.transportSha)&&sha256.test(expected.subjectSha)&&
    oidEquivalent(expected.signerWorkflowDigest,expected.sourceSha));
  need(authority?.result==='verified-exact-served-baseline-attestation'&&authority.repository===repo&&
    authority.workflow===workflow&&authority.signerWorkflowDigest===expected.signerWorkflowDigest&&
    authority.sourceSha===expected.sourceSha&&authority.sourceRef==='refs/heads/fork-main'&&
    authority.runId===expected.runId&&authority.attempt===1&&!Object.hasOwn(authority,'signerJobId')&&
    authority.runnerEnvironment==='github-hosted'&&authority.subjectName==='served-baseline-receipt.json'&&
    authority.subjectSha===digest(bytes));
  let row;
  try{row=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{need(false)}
  need(row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).length===fields.length&&
    fields.every(k=>Object.hasOwn(row,k)));
  // Require canonical exact serialization; duplicate keys and alternate forms
  // fail even when JSON.parse would collapse them.
  const canonical=Buffer.from(JSON.stringify(Object.fromEntries(fields.map(k=>[k,row[k]])))+'\n','utf8');
  need(canonical.equals(bytes));
  need(row.schema===1&&row.repository===repo&&row.attempt===1&&row.origin==='https://manga-translator-altsun.pages.dev'&&
    ['sourceSha','sourceTree','sourceVersion','runId','buildJobId','publishJobId','artifactId','transportSha','subjectSha'].every(k=>row[k]===expected[k])&&
    sha1.test(row.baselineSha)&&row.baselineSha!==row.sourceSha&&version.test(row.baselineVersion)&&row.baselineVersion!==row.sourceVersion);
  return Object.freeze({origin:row.origin,sha:row.baselineSha,version:row.baselineVersion,receiptSha:digest(bytes),
    servedBaselineVerified:true,publicationApproved:false});
}
