// Staged public-repository hosted build gate. This code is not wired to any
// active workflow. It creates no release/signing/publication approval.
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fixedGithubRead} from './live-ci-read.mjs';
import {qualifyCandidate} from './candidate-qualification.mjs';
const id=x=>Number.isSafeInteger(x)&&x>0;
const oid=x=>typeof x==='string'&&/^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u.test(x);
const required=(ok,reason)=>{if(!ok)throw Error(reason);};
export function validateHostedContext(env){
  required(env.GITHUB_REPOSITORY==='altsun/manga-translator'&&env.GITHUB_REPOSITORY_ID==='1469579118'&&
    env.GITHUB_EVENT_NAME==='push'&&env.GITHUB_REF==='refs/heads/fork-main'&&env.GITHUB_REF_PROTECTED==='true'&&
    env.GITHUB_RUN_ATTEMPT==='1'&&oid(env.GITHUB_SHA)&&/^[1-9][0-9]*(?![\s\S])/u.test(env.GITHUB_RUN_ID??''),'Wrong hosted build context');
}
// Only explicit in-progress/missing exact CI observations may poll, never a
// known failed check, wrong identity, stale branch or arbitrary fetch error.
export async function awaitExactQualification(qualify,{attempts=18,wait=()=>new Promise(done=>setTimeout(done,20000))}={}){
  required(Number.isInteger(attempts)&&attempts>0&&attempts<=18,'Invalid finite observation budget');
  for(let i=0;i<attempts;i++){
    try{return await qualify();}catch(error){
      if(!String(error?.message).startsWith('CI_PENDING:')||i===attempts-1)throw error;
      await wait();
    }
  }
  throw Error('Exact push CI not complete');
}
function sourceFromCheckout(env){
  const sanitized=Object.fromEntries(Object.entries(env).filter(([key])=>!/^GIT_/iu.test(key)));
  const git=(...args)=>execFileSync('git',['--no-replace-objects','-c','core.fsmonitor=false',...args],{encoding:'utf8',env:sanitized,timeout:10000,stdio:['ignore','pipe','pipe']}).replace(/\r?\n$/u,'');
  const sha=git('rev-parse','--verify','HEAD^{commit}');required(sha===env.GITHUB_SHA,'Checkout is not the hosted source');
  return {sha,tree:git('rev-parse','HEAD^{tree}'),subject:git('show','-s','--format=%s','HEAD')};
}
export function handoffOutputs(result){
  required(result?.result==='qualified-version-and-ci-observation-only'&&oid(result.sourceSha)&&oid(result.sourceTree)&&result.signingApproved===false&&result.publicationApproved===false,'Invalid observation result');
  const output={source_sha:result.sourceSha,source_tree:result.sourceTree};
  for(const [lane,receipt] of [['ubuntu',result.ubuntu],['windows',result.windows]]){
    required(id(receipt?.runId)&&id(receipt?.attempt)&&id(receipt?.jobId),'Invalid observed CI identity');
    output[`${lane}_run`]=receipt.runId;output[`${lane}_attempt`]=receipt.attempt;output[`${lane}_job`]=receipt.jobId;
  }
  return Object.entries(output).map(([key,value])=>`${key}=${value}\n`).join('');
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{
    const env=process.env;validateHostedContext(env);
    // This exact baseline must be independently verified and specifically
    // approved as part of a later single-release workflow activation. It is
    // not inferred from fork-main or accepted from a dispatch/PR parameter.
    const [served,servedVersion,expectedVersion,...extra]=process.argv.slice(2);required(!extra.length,'Wrong baseline arguments');
    const source=sourceFromCheckout(env),get=fixedGithubRead(env.GITHUB_TOKEN);
    const result=await awaitExactQualification(()=>qualifyCandidate({root:process.cwd(),source,baseline:{sha:served,version:servedVersion},expectedVersion},get));
    required(env.GITHUB_OUTPUT,'Missing hosted step handoff');appendFileSync(env.GITHUB_OUTPUT,handoffOutputs(result),{encoding:'utf8'});
    console.log('Exact version-only candidate and both push CI observations qualified; no signing or publication authority.');
  }catch{console.error('Release build admission refused. No signing or publication authority.');process.exitCode=1;}
}
