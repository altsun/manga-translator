// Proposed automatic build gate. No Pages credential. Public stamp is a
// qualification proposal; final publisher must independently reconstruct and
// verify the full prior attested deployment.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { qualifyAutomaticBuild } from './controller.mjs';
import { fixedGithubRead } from '../release-attestation-workflow/live-ci-read.mjs';
import { validateHostedContext,awaitExactQualification,handoffOutputs } from '../release-attestation-workflow/run-live-build-gate.mjs';
const origin='https://manga-translator-altsun.pages.dev';
const need=(x,m)=>{if(!x)throw Error(m);};
async function stamp(path,transport) {
  const url=origin+'/'+path,signal=AbortSignal.timeout(8000);
  const r=await transport(url,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',headers:{'User-Agent':'MangaTranslator-ReleaseVerifier/1.0'},signal});
  need(r?.status===200&&r.url===url&&!r.redirected&&r.body,'Public stamp unavailable');
  const reader=r.body.getReader(),chunks=[];let n=0;
  try{
    while(true){const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;
      need(value instanceof Uint8Array&&value.length<=512-n&&chunks.length<32,'Public stamp bound');
      chunks.push(Buffer.from(value));n+=value.length;}
  }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
  return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
}
export async function readProposedBaseline(transport=fetch) {
  const read=async()=>{
    const sha=/^export const BUILD_COMMIT = "([a-f0-9]{40})";\n$/u.exec(await stamp('src/build-info.js',transport));
    const version=/^export const APP_VERSION = "((?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))";\n$/u.exec(await stamp('src/version.js',transport));
    need(sha&&version,'Public stamp is not exact full identity');
    return {origin,sha:sha[1],version:version[1]};
  };
  const first=await read(),second=await read();
  need(JSON.stringify(first)===JSON.stringify(second),'Proposed baseline changed');
  return first;
}
function sourceFromCheckout(env) {
  const gitEnv=Object.fromEntries(Object.entries(env).filter(([key])=>!/^GIT_/iu.test(key)));
  const git=(...args)=>execFileSync('git',['--no-replace-objects','-c','core.fsmonitor=false',...args],
    {encoding:'utf8',env:gitEnv,timeout:10000,stdio:['ignore','pipe','pipe']}).replace(/\r?\n$/u,'');
  const sha=git('rev-parse','--verify','HEAD^{commit}');
  need(sha===env.GITHUB_SHA,'Wrong exact checkout');
  return {sha,tree:git('rev-parse','HEAD^{tree}'),subject:git('show','-s','--format=%s','HEAD')};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  try{
    const env=process.env;validateHostedContext(env);
    need(env.MANGA_RELEASE_AUTOMATION_ENABLED==='true'&&process.argv.length===2,'Automatic build disabled');
    const source=sourceFromCheckout(env),get=fixedGithubRead(env.GITHUB_TOKEN);
    const publicBaseline=await readProposedBaseline();
    const result=await awaitExactQualification(()=>qualifyAutomaticBuild({root:process.cwd(),source,publicBaseline,origin},get));
    need(env.GITHUB_OUTPUT,'Missing handoff');
    appendFileSync(env.GITHUB_OUTPUT,handoffOutputs(result)+'release_version='+result.version+'\nbaseline_sha='+result.baselineSha+
      '\nbaseline_version='+result.baselineVersion+'\n',{encoding:'utf8'});
    console.log('Exact version/CI observation and proposed served baseline; no publication authority.');
  }catch{console.error('Automatic build admission refused.');process.exitCode=1;}
}
