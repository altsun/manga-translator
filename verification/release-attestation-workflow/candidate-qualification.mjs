// Offline-reviewable release candidate qualification. This module combines
// existing version-only verification and independently collected read-only CI
// evidence. It cannot authenticate an operator's Pages baseline assertion,
// authorize signing, consume approval, publish, or modify a Git ref.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,realpathSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {observeExactPushCi} from './live-ci-read.mjs';
const oid=x=>typeof x==='string'&&/^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u.test(x);
const version=x=>typeof x==='string'&&/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?![\s\S])/u.test(x);
const need=(ok,reason)=>{if(!ok)throw Error(reason);};
const planner=fileURLToPath(new URL('../../scripts/prepare-release.mjs',import.meta.url));
function samePhysicalRoot(expected,observed){
  // Git for Windows may print a short path or different drive-letter case.
  // Resolve both paths through the filesystem, never case-fold an arbitrary
  // path. On Windows only, require identical nonzero physical directory IDs
  // if native canonical spelling still differs.
  const a=realpathSync.native(expected),b=realpathSync.native(observed);
  if(a===b)return statSync(a).isDirectory();
  if(process.platform!=='win32')return false;
  const sa=statSync(a,{bigint:true}),sb=statSync(b,{bigint:true});
  return sa.isDirectory()&&sb.isDirectory()&&sa.dev!==0n&&sa.ino!==0n&&sa.dev===sb.dev&&sa.ino===sb.ino;
}
// Git and the nested version planner must never inherit GitHub/Pages tokens,
// executable injection variables, or arbitrary caller secrets. Keep only OS
// process-discovery essentials and use a fresh isolated home/config.
export function qualificationChildEnvironment(parent,dir,empty){
  const env=Object.fromEntries(Object.entries(parent).filter(([key])=>/^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TMPDIR|TEMP|TMP)$/iu.test(key)));
  return Object.assign(env,{HOME:dir,USERPROFILE:dir,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:empty,GIT_OPTIONAL_LOCKS:'0',GIT_NO_REPLACE_OBJECTS:'1'});
}
function withGit(root,task){
  const dir=mkdtempSync(join(tmpdir(),'manga-release-git-'));const empty=join(dir,'empty');writeFileSync(empty,'',{flag:'wx'});
  const env=qualificationChildEnvironment(process.env,dir,empty);
  const options={cwd:root,env,encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']};
  const git=(...args)=>execFileSync('git',['--no-replace-objects','-c','core.fsmonitor=false',...args],options);
  try{return task(git,options);}finally{rmSync(dir,{recursive:true,force:true});}
}
export async function qualifyCandidate({root,source,baseline,expectedVersion},get){
  need(typeof root==='string'&&oid(source?.sha)&&oid(source?.tree)&&version(expectedVersion)&&
    oid(baseline?.sha)&&version(baseline?.version),'Invalid exact release inputs');
  // Baseline is a separately verified operator assertion, NOT a provider read.
  // Release and signing authority remain false regardless of all inputs.
  need(source.subject===`chore(release): bump version to ${expectedVersion}`,'Wrong exact release subject');
  const path=realpathSync.native(root);
  const check=()=>withGit(path,(git,options)=>{
    need(samePhysicalRoot(path,git('rev-parse','--show-toplevel').replace(/\r?\n$/u,'')),'Not exact repository root');
    need(git('rev-parse','--verify','HEAD^{commit}').trim()===source.sha&&git('rev-parse','HEAD^{tree}').trim()===source.tree&&
      git('show','-s','--format=%s','HEAD').replace(/\r?\n$/u,'')===source.subject,'Checkout source changed');
    need(!git('status','--porcelain=v1','--untracked-files=all').trim(),'Release candidate checkout dirty');
    const served=JSON.parse(git('show',`${baseline.sha}:package.json`));need(served.version===baseline.version,'Served version differs from baseline source');
    const args=[planner,baseline.sha,source.sha,'--verify'];
    if(baseline.cutover!==undefined){need(oid(baseline.cutover),'Invalid cutover anchor');args.push('--cutover',baseline.cutover);}
    const plan=JSON.parse(execFileSync(process.execPath,args,options));
    need(plan.candidate===source.sha&&plan.released===baseline.sha&&plan.next===expectedVersion,'Version allocation mismatch');
    return plan;
  });
  const before=check(), observation=await observeExactPushCi(source,get), after=check();
  need(JSON.stringify(before)===JSON.stringify(after),'Release candidate changed while reading CI');
  need(observation.result.releaseSubjectShape&&!observation.result.releaseApproved&&!observation.result.signingApproved&&!observation.result.publicationApproved,'Observation must not grant release authority');
  return {result:'qualified-version-and-ci-observation-only',sourceSha:source.sha,sourceTree:source.tree,version:expectedVersion,baselineSha:baseline.sha,ubuntu:observation.result.ubuntu,windows:observation.result.windows,signingApproved:false,publicationApproved:false};
}
