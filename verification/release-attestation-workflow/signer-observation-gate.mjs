// The hosted signer statically embeds these exact reviewed functions. It
// imports no candidate checkout, downloads no code, and grants no authority.
import {recheckSignerCi} from './signer-ci-binding.mjs';
import {observeBuildArtifact} from './live-artifact-binding.mjs';
const need=(ok,reason)=>{if(!ok)throw Error(reason);};
const oid=s=>typeof s==='string'&&/^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u.test(s);
function number(s){
  need(typeof s==='string'&&/^[1-9][0-9]*(?![\s\S])/u.test(s)&&Number.isSafeInteger(Number(s)),'Invalid handoff ID');
  return Number(s);
}
export async function runSignerObservation(env,get,version){
  need(env.GITHUB_REPOSITORY==='altsun/manga-translator'&&env.GITHUB_REPOSITORY_ID==='1469579118'&&env.GITHUB_EVENT_NAME==='push'&&env.GITHUB_REF==='refs/heads/fork-main'&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_RUN_ATTEMPT==='1'&&env.BUILD_ATTEMPT==='1'&&env.BUILD_RUN_ID===env.GITHUB_RUN_ID&&env.SOURCE_SHA===env.GITHUB_SHA&&oid(env.SOURCE_SHA)&&oid(env.SOURCE_TREE),'Wrong signer context');
  need(/^\d+\.\d+\.\d+$/u.test(version)&&/^[a-f0-9]{64}(?![\s\S])/u.test(env.TRANSPORT_SHA??''),'Invalid version or digest');
  const sourceSha=env.SOURCE_SHA,sourceTree=env.SOURCE_TREE;
  const receipt=lane=>({runId:number(env[lane+'_RUN']),attempt:number(env[lane+'_ATTEMPT']),jobId:number(env[lane+'_JOB'])});
  const ci={sourceSha,sourceTree,subject:'chore(release): bump version to '+version,ubuntu:receipt('UBUNTU'),windows:receipt('WINDOWS')};
  const artifact={sourceSha,sourceTree,runId:number(env.BUILD_RUN_ID),artifactId:number(env.ARTIFACT_ID),transportSha:env.TRANSPORT_SHA};
  await recheckSignerCi(ci,get);
  await observeBuildArtifact(artifact,get);
  await recheckSignerCi(ci,get);
  return {result:'signer-live-observation-only',signingApproved:false,publicationApproved:false};
}
