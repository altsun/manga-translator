import { createHash } from "node:crypto";
import { validateReleaseInput } from "../release-github-releases/policy.mjs";

const path = ".github/workflows/release-github-release.yml";
const positive = x => Number.isSafeInteger(x) && x > 0;
const hash = x => typeof x === "string" && /^[a-f0-9]{64}$/u.test(x);
const need = x => { if (!x) throw Error("DRAFT_UPLOAD_MANIFEST_HOLD"); };
const keys = ["schema","riskDecision","ownerId","writerId","environmentId","repositoryId",
  "draftId","tag","sourceSha","sourceTree","subjectSha","subjectSize","transportSha",
  "originalWorkflowId","originalRun","originalAttempt","artifactId","servedReceiptSha",
  "ubuntuRun","ubuntuAttempt","ubuntuJob","windowsRun","windowsAttempt","windowsJob",
  "workflowPath","workflowId","runId","attempt","jobId","issuedAt","expiresAt","operations","nonce"];

export function parseUploadManifest(raw, input, servedReceiptSha, context, now) {
  need(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= 4096);
  const row = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));
  need(row && typeof row === "object" && !Array.isArray(row) &&
    Object.keys(row).length === keys.length && keys.every(k=>Object.hasOwn(row,k)) &&
    Buffer.from(JSON.stringify(Object.fromEntries(keys.map(k=>[k,row[k]])))+"\n").equals(raw));
  const expected = validateReleaseInput(input);
  need(row.schema===1 && row.riskDecision==="per-release-residual-writer-risk-accepted" &&
    [context.ownerId,context.writerId,context.environmentId,context.workflowId,context.runId,context.jobId,row.draftId].every(positive) &&
    row.ownerId===context.ownerId && row.writerId===context.writerId && row.environmentId===context.environmentId &&
    row.repositoryId===expected.repositoryId && row.tag===expected.tag && row.sourceSha===expected.sourceSha &&
    row.sourceTree===expected.sourceTree && row.subjectSha===expected.subjectSha && row.subjectSize===expected.subjectSize &&
    row.transportSha===expected.transportSha && row.originalWorkflowId===input.originalRun.workflowId &&
    row.originalRun===input.originalRun.id && row.originalAttempt===1 && row.artifactId===expected.artifactId &&
    hash(servedReceiptSha) && row.servedReceiptSha===servedReceiptSha &&
    row.ubuntuRun===input.qualification.ubuntu.runId && row.ubuntuAttempt===input.qualification.ubuntu.attempt &&
    row.ubuntuJob===input.qualification.ubuntu.jobId && row.windowsRun===input.qualification.windows.runId &&
    row.windowsAttempt===input.qualification.windows.attempt && row.windowsJob===input.qualification.windows.jobId &&
    row.workflowPath===path && row.workflowId===context.workflowId && row.runId===context.runId &&
    row.attempt===1 && context.attempt===1 && row.jobId===context.jobId &&
    positive(now) && positive(row.issuedAt) && positive(row.expiresAt) && row.issuedAt<=now && now<row.expiresAt &&
    row.expiresAt-row.issuedAt<=900000 && Array.isArray(row.operations) &&
    row.operations.length===1 && row.operations[0]==="uploadAsset" && hash(row.nonce));
  return Object.freeze({...row,manifestSha:createHash("sha256").update(raw).digest("hex")});
}
