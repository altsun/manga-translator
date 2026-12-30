// Actual entry point, synthetic injected readers only. No local Git, hosted
// provider calls or real credential. Invalid context must precede all access.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {runPrepare} from './prepare-github-release.mjs';
const sha=c=>c.repeat(40);
const valid={GITHUB_REPOSITORY:'altsun/manga-translator',GITHUB_REPOSITORY_ID:'1469579118',GITHUB_EVENT_NAME:'workflow_run',
 GITHUB_REF:'refs/heads/fork-main',GITHUB_RUN_ATTEMPT:'1',RUNNER_ENVIRONMENT:'github-hosted',
 GITHUB_WORKFLOW_REF:'altsun/manga-translator/.github/workflows/release-github-release.yml@refs/heads/fork-main',GITHUB_JOB:'prepare',
 MANGA_RELEASE_GITHUB_RELEASE_ENABLED:'true',MANGA_RELEASE_RECEIPT_ENABLED:'true',SOURCE_SHA:sha('1'),
 ORIGINAL_RUN_ID:'301',GITHUB_TOKEN:'fictional-test-token-0123456789'};
function fixture(){
 const calls={source:0,factory:0,rest:0,receipt:0,verifier:0,bridge:0};
 return {calls,options:{
  sourceReader:()=>{calls.source++;return {sha:valid.SOURCE_SHA,tree:sha('2'),subject:'chore(release): bump version to 1.2.5',workflowPath:'.github/workflows/release-attestation.yml'};},
  readerFactory:()=>{calls.factory++;return async path=>{calls.rest++;assert.equal(path,'/synthetic-only');return {fictional:true};};},
  receiptVerifierFactory:()=>{calls.verifier++;return async()=>{calls.bridge++;return {};};},
  receiptReader:async(_env,_source,get,verify)=>{calls.receipt++;await get('/synthetic-only');await verify();throw new Error('synthetic boundary reached');}
 }};
}
let negatives=0;
for (const [field,value] of [
 ['GITHUB_REPOSITORY','wrong/repo'],['GITHUB_REPOSITORY_ID','7'],['GITHUB_EVENT_NAME','push'],
 ['GITHUB_REF','refs/heads/main'],['GITHUB_RUN_ATTEMPT','2'],['RUNNER_ENVIRONMENT','self-hosted'],
 ['GITHUB_WORKFLOW_REF','wrong-workflow'],['GITHUB_JOB','publish'],
 ['MANGA_RELEASE_GITHUB_RELEASE_ENABLED','false'],['ORIGINAL_RUN_ID','0'],
 ['SOURCE_SHA','bad-sha'],['GITHUB_TOKEN','invalid']
]){
 const f=fixture();
 await assert.rejects(runPrepare({...valid,[field]:value},f.options),e=>e?.code==='HOSTED_CONTEXT');
 assert.deepEqual(Object.values(f.calls),[0,0,0,0,0,0]);negatives++;
}
// Nonvacuity: valid hosted context reaches all injected boundaries; stop at
// synthetic sentinel before any qualification or output write.
const positive=fixture();
await assert.rejects(runPrepare(valid,positive.options),/synthetic boundary reached/);
assert.deepEqual(Object.values(positive.calls),[1,1,1,1,1,1]);
// Actual omitted-entry-guard mutant reaches fake REST/receipt despite invalid
// repository. Late guard in prepareObservation is not a zero-access defense.
const source=readFileSync(new URL('./prepare-github-release.mjs',import.meta.url),'utf8');
const anchor="  validateHostedContext(env, 'prepare');";
assert.equal(source.split(anchor).length,2);
const file=new URL('./.prepare-entry-mutant.mjs',import.meta.url);
writeFileSync(file,source.replace(anchor,''),{flag:'wx'});
try{
 const mutant=await import(file.href),f=fixture();
 await assert.rejects(mutant.runPrepare({...valid,GITHUB_REPOSITORY:'wrong/repo'},f.options),/synthetic boundary reached/);
 assert.deepEqual(Object.values(f.calls),[1,1,1,1,1,1]);
}finally{unlinkSync(file);}
console.log(JSON.stringify({negative:negatives,validContextNonvacuity:1,actualMutationKilled:1,fp:0,fn:0,realRest:0,realReceipt:0}));
