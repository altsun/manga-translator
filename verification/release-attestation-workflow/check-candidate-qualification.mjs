// Disposable Git and synthetic official read-only REST observations. This
// does not approve a real baseline, activate a workflow, sign or publish.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {qualifyCandidate} from './candidate-qualification.mjs';
const dir=mkdtempSync(join(tmpdir(),'manga-candidate-qualified-'));const root=join(dir,'repo');mkdirSync(root);
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/iu.test(key)));const empty=join(dir,'config');writeFileSync(empty,'');Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:empty});
const git=(...args)=>execFileSync('git',args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const write=(path,contents)=>writeFileSync(join(root,path),contents);
const json=x=>JSON.stringify(x,null,2)+'\n';
const versions=v=>{write('package.json',json({name:'fixture',version:v}));write('package-lock.json',json({name:'fixture',version:v,packages:{'':{name:'fixture',version:v},'node_modules/inert':{version:'1.2.3'}}}));write('src/version.js',`export const APP_VERSION = "${v}";\n`);};
const commit=message=>{git('add','.');git('commit','-qm',message);return git('rev-parse','HEAD');};
const repoId=1469579118,repo='/repos/altsun/manga-translator';
function fixture(source,mode='valid'){
 const runPath=`${repo}/actions/runs?head_sha=${source.sha}&event=push&per_page=100`;
 const branch={name:'fork-main',protected:true,commit:{sha:source.sha,commit:{tree:{sha:source.tree}}}};
 const runs={total_count:2,workflow_runs:[452272213,465186990].map((workflow_id,i)=>({workflow_id,path:i?'.github/workflows/windows-ci.yml':'.github/workflows/ci.yml',id:i+100,run_number:i+1000,run_attempt:1,repository:{id:repoId},head_repository:{id:repoId},event:'push',head_branch:'fork-main',head_sha:source.sha,status:'completed',conclusion:'success'}))};
 const job=i=>({total_count:1,jobs:[{id:i+500,run_id:i+100,run_attempt:1,head_sha:source.sha,name:i?'Windows unit, verification, and static build':'Unit, verification, and static build',status:'completed',conclusion:'success'}]});
 if(mode==='failed-ci')runs.workflow_runs[0].conclusion='failure';
 let calls=0;const paths=[repo,`${repo}/git/commits/${source.sha}`,`${repo}/branches/fork-main`,runPath,`${repo}/actions/runs/100/attempts/1/jobs?per_page=100`,`${repo}/actions/runs/101/attempts/1/jobs?per_page=100`,`${repo}/branches/fork-main`,runPath,repo];
 const identity={id:repoId,full_name:'altsun/manga-translator',private:false};const bodies=[identity,{sha:source.sha,tree:{sha:source.tree},message:source.subject},branch,runs,job(0),job(1),branch,runs,identity];
 return {calls:()=>calls,get:async path=>{assert.equal(path,paths[calls]);return structuredClone(bodies[calls++]);}};
}
try{
 git('init','-q','--template=');git('config','user.email','fixture@example.invalid');git('config','user.name','Synthetic fixture');mkdirSync(join(root,'src'));
 versions('1.2.3');write('src/main.js','export {};\n');const baselineSha=commit('synthetic prior release');
 write('src/main.js','export const fixture = true;\n');const parent=commit('synthetic application batch');
 versions('1.2.4');const subject='chore(release): bump version to 1.2.4';const sha=commit(subject);const tree=git('rev-parse','HEAD^{tree}');
 const source={sha,tree,subject},baseline={sha:baselineSha,version:'1.2.3'},expectedVersion='1.2.4';let f=fixture(source);
 const result=await qualifyCandidate({root,source,baseline,expectedVersion},f.get);assert.equal(result.result,'qualified-version-and-ci-observation-only');assert.equal(result.signingApproved,false);assert.equal(result.publicationApproved,false);assert.equal(f.calls(),9);
 let denied=0;
 for(const options of [
  {source:{...source,subject:subject+' (#1)'}}, {source:{...source,tree:'a'.repeat(40)}},
  {baseline:{...baseline,version:'1.2.2'}}, {expectedVersion:'1.2.5'}, {source:{...source,sha:parent}}, {root:join(root,'src')},
 ]){f=fixture(source);await assert.rejects(qualifyCandidate({root,source,baseline,expectedVersion,...options},f.get));assert.equal(f.calls(),0);denied++;}
 write('src/a.txt','uncommitted');f=fixture(source);await assert.rejects(qualifyCandidate({root,source,baseline,expectedVersion},f.get),/dirty/);assert.equal(f.calls(),0);rmSync(join(root,'src/a.txt'));denied++;
 f=fixture(source,'failed-ci');await assert.rejects(qualifyCandidate({root,source,baseline,expectedVersion},f.get));assert.ok(f.calls()>0);denied++;
 // A version-shaped commit that bundles a code change must fail before the API.
 git('checkout','-q','--detach',parent);versions('1.2.4');write('src/main.js','export const fixture = false;\n');const bad={sha:commit(subject),tree:git('rev-parse','HEAD^{tree}'),subject};f=fixture(bad);await assert.rejects(qualifyCandidate({root,source:bad,baseline,expectedVersion},f.get));assert.equal(f.calls(),0);denied++;
 console.log(JSON.stringify({positive:1,denied,scope:'synthetic real Git version-only candidate and mocked official push CI; no signing/publication authority'}));
}finally{rmSync(dir,{recursive:true,force:true});}
