import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { prepareVerifiedReleaseInput } from "../release-github-releases/publish-github-release.mjs";
import { createGithubReleaseAdapter } from "../release-github-releases/github-release-adapter.mjs";
import { validateReleaseInput } from "../release-github-releases/policy.mjs";
import { parseUploadManifest } from "./manifest.mjs";
import { rehearseDraftUpload } from "./policy.mjs";

// Inert transport integration of the *real* fixed REST adapter. Explicit
// synthetic-only trust and fetch injection; this is not a live entrypoint.
export async function rehearseNativeDraftUpload(input,draftId,{fetchImpl,trust}) {
  if(typeof fetchImpl!=="function" || trust?.kind!=="synthetic-authority") throw Error("SYNTHETIC_ONLY");
  const adapter=createGithubReleaseAdapter({token:"synthetic-fixture-token-not-a-secret",fetchImpl});
  const expected=validateReleaseInput(input);
  return rehearseDraftUpload(input,draftId,{
    kind:"synthetic-draft-upload",
    observe:id=>adapter.observeExistingDraftExact(id,expected),
    upload:(id,e)=>adapter.uploadAsset(id,e),
  },trust);
}

// Inactive hosted candidate. No code path makes a release mutation here.
// The exact source and original attested subject verifier is reused rather
// than rebuilt or substituted. Until an independently authorized writer
// and durable one-use claim are available, even an exact approval HOLDs.
export async function runDraftUpload(env=process.env) {
  if(env.MANGA_RELEASE_DRAFT_UPLOAD_ENABLED!=="true") throw Error("DRAFT_UPLOAD_DISABLED");
  const {input,servedReceiptSha}=await prepareVerifiedReleaseInput(env);
  const context={ownerId:Number(env.DRAFT_UPLOAD_EXPECTED_OWNER_ID),writerId:Number(env.DRAFT_UPLOAD_EXPECTED_WRITER_ID),
    environmentId:Number(env.DRAFT_UPLOAD_EXPECTED_ENVIRONMENT_ID),workflowId:Number(env.DRAFT_UPLOAD_EXPECTED_WORKFLOW_ID),
    runId:Number(env.GITHUB_RUN_ID),attempt:Number(env.GITHUB_RUN_ATTEMPT),jobId:Number(env.DRAFT_UPLOAD_EXPECTED_JOB_ID)};
  const row=parseUploadManifest(Buffer.from(env.DRAFT_UPLOAD_MANIFEST??"","utf8"),input,servedReceiptSha,context,Date.now());
  const adapter=createGithubReleaseAdapter({token:env.GITHUB_TOKEN});
  await adapter.observeDraftUploadApproval(row);
  throw Error("DRAFT_UPLOAD_WRITER_AND_DURABLE_CLAIM_UNVERIFIED");
}

if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try { await runDraftUpload(); }
  catch(error) {
    // Do not print provider error bodies, manifest, credentials or paths.
    const declared=["DRAFT_UPLOAD_DISABLED","DRAFT_UPLOAD_WRITER_AND_DURABLE_CLAIM_UNVERIFIED"];
    console.error(JSON.stringify({result:"hold",reason:declared.includes(error?.message)?error.message:"DRAFT_UPLOAD_ADMISSION_HOLD"}));
    process.exitCode=1;
  }
}
