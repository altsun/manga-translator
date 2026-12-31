// Synthetic-only controller for an existing exact draft. Live authority,
// writer authorization and durable claim are not implemented.
import { createHash } from "node:crypto";
import { validateReleaseInput, validateUploadedAsset, validateUploadInput } from "../release-github-releases/policy.mjs";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const need = condition => { if (!condition) throw new Error("HOLD"); };
const attempts = new WeakSet();
const positive = id => Number.isSafeInteger(id) && id > 0;
const exactKeys = (row, keys) => row && typeof row === "object" &&
  !Array.isArray(row) && Object.keys(row).sort().join(",") === [...keys].sort().join(",");

function binding(input, expected, draftId) {
  return { repositoryId: expected.repositoryId, draftId, tag: expected.tag,
    sourceSha: expected.sourceSha, sourceTree: expected.sourceTree,
    subjectSha: expected.subjectSha, subjectSize: expected.subjectSize,
    originalRun: input.originalRun.id, originalAttempt: input.originalRun.attempt,
    artifactId: input.artifact.artifactId, transportSha: input.artifact.transportSha,
    ubuntuRun: input.qualification.ubuntu.runId, ubuntuAttempt: input.qualification.ubuntu.attempt,
    ubuntuJob: input.qualification.ubuntu.jobId, windowsRun: input.qualification.windows.runId,
    windowsAttempt: input.qualification.windows.attempt, windowsJob: input.qualification.windows.jobId,
    operation: "upload-only" };
}

function sameBinding(observed, expected) {
  return exactKeys(observed, Object.keys(expected)) &&
    Object.entries(expected).every(([key, value]) => observed[key] === value);
}

function snapshot(row, expected, draftId) {
  need(row?.complete === true && Array.isArray(row.matchingReleases) &&
    row.matchingReleases.length === 1 && row.matchingReleases[0].id === draftId &&
    row.matchingReleases[0].tagName === expected.tag && row.matchingReleases[0].draft === true);
  need(row.tag?.exists === true && row.tag.ref === "refs/tags/" + expected.tag &&
    row.tag.objectType === "commit" && row.tag.objectSha === expected.sourceSha);
  const draft = row.release;
  need(draft?.id === draftId && draft.tagName === expected.tag && draft.targetCommitish === expected.sourceSha &&
    draft.name === expected.name && draft.body === expected.body && draft.draft === true &&
    draft.immutable === false && draft.prerelease === false && Array.isArray(draft.assets) && draft.assets.length <= 1);
  if (!draft.assets.length) return null;
  const asset = validateUploadedAsset(draft.assets[0], expected);
  need(asset.bytesVerified === true && asset.bytesSha256 === expected.subjectSha &&
    asset.bytesSize === expected.subjectSize);
  return asset.id;
}

// This function accepts only injected synthetic observations. In particular,
// an exact owner approval and one-use reservation are independent fixture seams.
// Neither a caller's flag nor the real repo-wide Contents permission proves
// exclusive release-object control. No durable cross-run CAS is implemented.
export async function rehearseDraftUpload(input, draftId, io, trust) {
  let writes = 0;
  const result = (status, phase) => ({ status, phase, writes, publicationApproved: false,
    hardExclusive: false, syntheticOnly: true });
  let phase = "ADMISSION";
  try {
    need(positive(draftId) && io?.kind === "synthetic-draft-upload" &&
      trust?.kind === "synthetic-authority" && !attempts.has(io));
    attempts.add(io);
    const validated = validateReleaseInput(input);
    const expected = Object.freeze({ ...validated, subjectBytes: Buffer.from(validated.subjectBytes) });
    validateUploadInput(draftId, expected, expected.subjectBytes);
    need(digest(expected.subjectBytes) === expected.subjectSha);
    const bound = binding(input, expected, draftId);
    const identity = Object.freeze({ ownerId: trust.ownerId, writerId: trust.writerId,
      environmentId: trust.environmentId, workflowId: trust.workflowId });
    need(Object.values(identity).every(positive));
    let lastObservedAt = 0;
    const fence = () => {
      const now = trust.now();
      need(positive(now) && now >= lastObservedAt);
      need(Object.entries(identity).every(([key, value]) => trust[key] === value));
      lastObservedAt = now;
      return now;
    };
    fence();
    const fresh = async () => {
      const approval = await trust.observeApproval();
      const now = fence();
      need(approval?.result === "observed-exact-owner-approval" &&
        approval.ownerId === identity.ownerId && approval.writerId === identity.writerId &&
        approval.environmentId === identity.environmentId && approval.workflowId === identity.workflowId &&
        sameBinding(approval.binding, bound) && approval.risk === "per-release-residual-writer-risk-accepted" &&
        approval.writerScope === "exact-draft-upload-only" && approval.runAttempt === 1 &&
        positive(approval.runId) && positive(approval.jobId) &&
        positive(approval.issuedAt) && positive(approval.expiresAt) &&
        approval.issuedAt <= now && approval.expiresAt > now &&
        approval.expiresAt - approval.issuedAt <= 15 * 60_000);
      return Object.freeze({ ...approval, binding: Object.freeze({ ...approval.binding }) });
    };
    const approved = await fresh();
    const scope = digest(Buffer.from(JSON.stringify([bound.repositoryId, bound.draftId, bound.tag])));
    phase = "OBSERVE";
    const observe = async () => {
      const row = await io.observe(draftId);
      fence();
      return snapshot(row, expected, draftId);
    };
    const first = await observe();
    const second = await observe();
    need(first === second);
    const claim = await trust.reserve(scope, approved);
    fence();
    need(claim?.scope === scope && claim.reserved === true && positive(claim.id));
    const claimId = claim.id;
    const current = async () => {
      const next = await fresh();
      need(next.runId === approved.runId && next.jobId === approved.jobId &&
        next.expiresAt === approved.expiresAt && next.issuedAt === approved.issuedAt);
      const observed = await trust.readClaim(scope);
      const now = fence();
      need(now < approved.expiresAt);
      need(observed?.scope === scope && observed.id === claimId && observed.reserved === true);
    };
    await current();
    // Already-exact draft asset is a read-only success, not a publish grant.
    if (first !== null) {
      need((await observe()) === first);
      await current();
      return result("already-attached-verified", "VERIFY");
    }
    phase = "UPLOAD";
    need((await observe()) === null);
    await current();
    // Exactly one attempted upload; never retry or delete uncertain asset.
    need(digest(expected.subjectBytes) === expected.subjectSha);
    need(fence() < approved.expiresAt);
    writes++;
    const asset = validateUploadedAsset(await io.upload(draftId, expected), expected);
    fence();
    phase = "VERIFY";
    need((await observe()) === asset.id);
    await current();
    need((await observe()) === asset.id);
    await current();
    return result("attached-verified", phase);
  } catch {
    return result("hold", phase);
  }
}
