// INACTIVE, synthetic-only executor. Hosted publisher remains hard HOLD.
// Trust adapters must independently establish exact protected-environment owner approval,
// actor identity, current authority and durable atomic one-use claim.
// None is configured here; a receipt does not prove a release-object lock.
import { createHash } from 'node:crypto';
import {
  validateReleaseInput, classifyReleaseState, validateCreatedDraft,
  validateUploadedAsset, validateDraftSnapshot, validatePublishedResponse,
  validatePublishedFinalState,
} from './policy.mjs';
const digest = b => createHash('sha256').update(b).digest('hex');
const id = n => Number.isSafeInteger(n) && n > 0;
const hash = s => typeof s === 'string' && s.length===64 && /^[a-f0-9]{64}$/u.test(s);
const exact = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const OPS = ['createDraft','uploadAsset','publish'];
const WORKFLOW = '.github/workflows/release-github-release.yml';
const FIELDS = ['schema','riskDecision','ownerId','writerId','repositoryId','repository',
  'sourceSha','sourceTree','version','tag','originalWorkflowId','originalRunId','originalAttempt',
  'artifactId','transportSha','subjectSha','servedReceiptSha',
  'publisherWorkflow','publisherWorkflowId','publisherRunId','publisherAttempt','publisherJobId','environmentId','issuedAt','expiresAt','operations','nonce'];
const need = ok => { if (!ok) throw Error('MAINTENANCE_WINDOW_HOLD'); };
const isRecord = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function sameReceipt(raw, trust, expected, input, served, publisher) {
  need(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= 4096);
  const row = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  need(isRecord(row) && Object.keys(row).length === FIELDS.length && FIELDS.every(k => Object.hasOwn(row,k)) &&
    Buffer.from(JSON.stringify(Object.fromEntries(FIELDS.map(k=>[k,row[k]])))+'\n','utf8').equals(raw));
  need(row.schema === 1 && row.riskDecision === 'owner-window-not-exclusive-lock' &&
    id(trust.ownerId) && row.ownerId === trust.ownerId && id(publisher.writerId) &&
    row.writerId === publisher.writerId && row.repositoryId === expected.repositoryId &&
    row.repository === expected.repositoryFullName && row.sourceSha === expected.sourceSha &&
    row.sourceTree === expected.sourceTree && row.version === expected.version && row.tag === expected.tag &&
    row.originalWorkflowId === input.originalRun.workflowId && row.originalRunId === expected.runId &&
    row.originalAttempt === 1 && row.artifactId === expected.artifactId && row.transportSha === expected.transportSha &&
    row.subjectSha === expected.subjectSha && hash(served.receiptSha) && row.servedReceiptSha === served.receiptSha &&
    row.publisherWorkflow === WORKFLOW && publisher.workflow === WORKFLOW &&
    id(publisher.workflowId) && row.publisherWorkflowId === publisher.workflowId &&
    id(publisher.jobId) && row.publisherJobId === publisher.jobId &&
    id(trust.environmentId) && row.environmentId === trust.environmentId &&
    id(publisher.runId) && row.publisherRunId === publisher.runId &&
    row.publisherAttempt === 1 && publisher.attempt === 1 &&
    id(row.issuedAt) && id(row.expiresAt) && row.expiresAt > row.issuedAt &&
    row.expiresAt - row.issuedAt <= 15*60*1000 &&
    exact(row.operations, OPS) && hash(row.nonce));
  return Object.freeze(row);
}
function timeValid(row, now) {
  const n=now();
  need(id(n) && n >= row.issuedAt && n < row.expiresAt);
}
function authorityMatches(o, row) {
  need(isRecord(o) && o.repositoryId === row.repositoryId &&
    o.defaultRef === 'refs/heads/fork-main' && o.defaultSha === row.sourceSha &&
    o.protectedSource === true && o.immutableReleases === true &&
    o.draftVisibility === true && o.writerInventoryComplete === true &&
    o.noObservedCompetitor === true && o.approvalCurrent === true &&
    o.writerId === row.writerId && o.sourceTree === row.sourceTree && o.version === row.version && o.tag === row.tag &&
    o.originalWorkflowId === row.originalWorkflowId && o.originalRunId === row.originalRunId &&
    o.originalAttempt === row.originalAttempt && o.artifactId === row.artifactId &&
    o.transportSha === row.transportSha && o.subjectSha === row.subjectSha &&
    o.publisherWorkflow === row.publisherWorkflow && o.publisherWorkflowId === row.publisherWorkflowId &&
    o.publisherJobId === row.publisherJobId && o.environmentId === row.environmentId && o.publisherRunId === row.publisherRunId &&
    o.publisherAttempt === row.publisherAttempt && o.servedReceiptSha === row.servedReceiptSha);
}
function validClaim(c, scope, receiptSha, expiresAt, claimId) {
  need(isRecord(c) && c.status === 'reserved' && c.scope === scope &&
    c.receiptSha === receiptSha && c.expiresAt === expiresAt && hash(c.claimId) &&
    (claimId === undefined || c.claimId === claimId));
}
function draftCensus(s, e, draftId) {
  need(isRecord(s) && s.complete === true && s.tagExists === false &&
    Array.isArray(s.matchingReleases) && s.matchingReleases.length === 1 &&
    s.matchingReleases[0].id === draftId && s.matchingReleases[0].tagName === e.tag &&
    s.matchingReleases[0].draft === true && s.release?.id === draftId &&
    s.release.immutable === false);
}
function exactPublished(s,e) {
  const state=classifyReleaseState(s,e);
  need(state.kind === 'already-published' && s.release.immutable === true);
  return state;
}
// Trusted provider seams below have *no live implementation*. They are not
// request-supplied authority or an exclusive lock. Approval history is service-observed, not a signature.
// A future separately reviewed bridge must pin owner/environment identities and verify
// real hosted observations; claim must reserve scope once and never recycle a used/uncertain scope.
// The synthetic Map proves only process-local/concurrent behavior; a future
// single approved run/attempt and single invocation contract needs actual platform
// evidence and separate risk approval. No durable cross-run CAS is claimed.
export async function executeMaintenanceWindow(input, authorization, served, publisher, io, trust) {
  const writes=[]; let phase='AUTHORIZATION';
  const result=(status, extra={})=>Object.freeze({status,phase,writes:Object.freeze([...writes]),hardExclusive:false,...extra});
  try {
    const e=validateReleaseInput(input);
    need(isRecord(trust) && typeof trust.now === 'function' && typeof trust.observeAuthority === 'function' && typeof trust.observeApproval === 'function' &&
      typeof trust.reserve === 'function' && typeof trust.readClaim === 'function' &&
      isRecord(io) && ['observe','observeDraftExact','createDraft','uploadAsset','publish'].every(k=>typeof io[k]==='function'));
    need(isRecord(authorization) && Buffer.isBuffer(authorization.raw) && authorization.raw.length>0 &&
      authorization.raw.length<=4096);
    const raw=Buffer.from(authorization.raw);
    const row=sameReceipt(raw,trust,e,input,served,publisher);
    const receiptSha=digest(raw);
    // One claim per repository/tag release slot; source/run are bound by
    // receipt digest. Never admit another signed source/run for the same tag.
    const scope=digest(Buffer.from(JSON.stringify([row.repositoryId,row.tag])));
    const fresh=async()=>{
      timeValid(row,trust.now);
      authorityMatches(await trust.observeAuthority(),row);
      const approval=await trust.observeApproval({repositoryId:row.repositoryId,ownerId:row.ownerId,
        environmentId:row.environmentId,sourceSha:row.sourceSha,workflowId:row.publisherWorkflowId,
        runId:row.publisherRunId,attempt:row.publisherAttempt,jobId:row.publisherJobId,receiptSha});
      need(approval?.result==='observed-exact-owner-approval' && approval.receiptSha===receiptSha &&
        approval.ownerId===row.ownerId && approval.environmentId===row.environmentId &&
        approval.runId===row.publisherRunId && approval.attempt===1 && approval.jobId===row.publisherJobId);
      timeValid(row,trust.now);
    };
    await fresh();
    phase='OBSERVE_INITIAL';
    const initial=await io.observe(e);
    const start=classifyReleaseState(initial,e);
    if (start.kind === 'already-published') {
      exactPublished(initial,e);
      await fresh();
      const second=await io.observe(e);
      const again=exactPublished(second,e);
      need(again.releaseId===start.releaseId && second.release.assets[0].id===initial.release.assets[0].id);
      await fresh();
      return result('already-published-verified',{releaseId:start.releaseId});
    }
    phase='RESERVE';
    const claim=await trust.reserve({scope,receiptSha,expiresAt:row.expiresAt});
    validClaim(claim,scope,receiptSha,row.expiresAt);
    const claimId=claim.claimId;
    const current=async()=>{
      await fresh();
      validClaim(await trust.readClaim(scope),scope,receiptSha,row.expiresAt,claimId);
      timeValid(row,trust.now);
    };
    phase='CREATE_DRAFT';
    await current();
    need(classifyReleaseState(await io.observe(e),e).kind==='absent');
    await current();
    timeValid(row,trust.now);
    // Never retry an attempted mutation: failures are terminal HOLD.
    writes.push('createDraft');
    const draft=await io.createDraft(e);
    const draftId=validateCreatedDraft(draft,e);
    phase='UPLOAD_ASSET';
    await current();
    const empty=await io.observeDraftExact(draftId,e);
    draftCensus(empty,e,draftId);
    need(validateCreatedDraft(empty.release,e)===draftId);
    await current();
    timeValid(row,trust.now);
    writes.push('uploadAsset');
    const asset=validateUploadedAsset(await io.uploadAsset(draftId,e),e);
    phase='PUBLISH';
    await current();
    const full=await io.observeDraftExact(draftId,e);
    draftCensus(full,e,draftId);
    validateDraftSnapshot(full,e,draftId,asset);
    const observed=full.release.assets[0];
    need(observed.bytesVerified===true && observed.bytesSha256===e.subjectSha &&
      observed.bytesSize===e.subjectSize);
    // Recheck immediately before the irreversible write. This is not CAS.
    await current();
    timeValid(row,trust.now);
    writes.push('publish');
    validatePublishedResponse(await io.publish(draftId),e,draftId,asset);
    phase='VERIFY_FINAL';
    await current();
    const first=await io.observe(e);
    validatePublishedFinalState(first,e,draftId);exactPublished(first,e);
    need(first.release.assets[0].id===asset.id);
    await current();
    const final=await io.observe(e);
    validatePublishedFinalState(final,e,draftId);exactPublished(final,e);
    need(final.release.assets[0].id===asset.id);
    await current();
    return result('published-verified',{releaseId:draftId});
  } catch {
    return result('hold');
  }
}
