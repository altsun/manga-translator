import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rehearse } from './rehearsal.mjs';

// This is a standalone verification process; never inherit a caller's
// repository, object store, index, hook, or Git configuration overrides.
for (const name of Object.keys(process.env)) {
  if (name.toUpperCase().startsWith('GIT_')) delete process.env[name];
}
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';

const [runs,jobs] = JSON.parse(readFileSync(new URL('./receipts.json',import.meta.url)));
function receipt(i, candidate, attempt = 1) {
  const row = {...runs[i], head_sha:candidate, run_attempt:attempt};
  const job = {...jobs[i][0], head_sha:candidate, run_attempt:attempt};
  const runsList = {total_count:1,workflow_runs:[row]};
  return {branch:{name:'fork-main',commit:{sha:candidate}},runsBeforeJobs:runsList,
    runsAfterJobs:runsList,attemptJobs:{total_count:1,jobs:[job]}};
}

const base='0'.repeat(40), next=runs[0].head_sha;
// Independent oracle: only the explicitly enumerated all-valid row is permitted to write.
for (let mask=0;mask<128;mask++) {
  const [push,plan,approval,stableBase,stableAttempt,stableRef,stableFinal] =
    Array.from({length:7},(_,i)=>Boolean(mask & (1<<i)));
  let reads=0, credentials=0, writes=0;
  const io={
    observe(){reads++;const candidate=push?next:runs[1].head_sha;return {
      served:reads>=2&&!stableBase?next:base,
      target:reads>=2&&!stableRef?next:base,
      receipt:receipt(push?0:1,reads>=3&&!stableFinal?base:candidate,reads>=2&&!stableAttempt?2:1)
    };},
    approve:()=>approval,
    async withSandboxCredential(cb){credentials++; await cb(Symbol('synthetic sandbox credential'));},
    compareAndAdvance(){writes++;},
  };
  let outcome=true;
  try { await rehearse({candidate:push?next:runs[1].head_sha, baseline:base,oldRef:base,requireVersionOnly:()=>plan},io); }
  catch {outcome=false;}
  assert.equal(outcome,mask===127);
  assert.equal(writes,mask===127?1:0);
  if (!push || !plan || !approval || !stableBase || !stableAttempt || !stableRef) assert.equal(credentials,0);
}
const path=mkdtempSync(join(tmpdir(),'mt-promo-git-'));
const sandboxEnv={...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(path,'nonexistent')};
const git=(...args)=>execFileSync('git',['-C',path,...args],{env:sandboxEnv,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
try {
  git('init','--bare','--quiet');git('config','user.name','Offline rehearsal');git('config','user.email','rehearsal@example.invalid');
  const tree=execFileSync('git',['-C',path,'mktree'],{input:'',env:sandboxEnv,encoding:'utf8'}).trim();
  const seed=git('commit-tree',tree,'-m','seed'), candidate=git('commit-tree',tree,'-p',seed,'-m','fixture candidate');
  const concurrent=git('commit-tree',tree,'-p',seed,'-m','concurrent candidate');
  const ref='refs/heads/rehearsal-only';
  git('update-ref',ref,seed);
  const advance=({oldRef,candidate})=> {
    // Check ancestry, then require exact old ref atomically in the disposable local repository.
    git('merge-base','--is-ancestor',oldRef,candidate);
    git('update-ref',ref,candidate,oldRef);
  };
  const req={candidate,baseline:seed,oldRef:seed,requireVersionOnly:()=>true};
  let token=0;
  const io={observe:()=>({served:seed,target:seed,receipt:receipt(0,candidate)}),approve:()=>true,
    async withSandboxCredential(cb){token++;await cb(Symbol('sandbox rehearsal only'));},compareAndAdvance:advance};
  await assert.rejects(()=>rehearse(req,{...io,observe:()=>({served:seed,target:seed,receipt:receipt(1,candidate)})}),/scope/);
  assert.equal(git('rev-parse',ref),seed);assert.equal(token,0);
  await assert.rejects(()=>rehearse(req,{...io,compareAndAdvance(a){git('update-ref',ref,concurrent,seed);advance(a);}}));
  assert.equal(git('rev-parse',ref),concurrent);
  assert.throws(()=>advance({oldRef:concurrent,candidate:seed}));
  assert.equal(git('rev-parse',ref),concurrent);
  // Reset the isolated fixture only; not an operation on any connected remote.
  git('update-ref',ref,seed,concurrent);
  await rehearse(req,io);assert.equal(git('rev-parse',ref),candidate);
  console.log('128 admission states; real PR receipt blocked before credential; local Git positive, concurrent-ref and non-fast-forward controls pass.');
} finally {rmSync(path,{recursive:true,force:true});}

const {verifyReleaseCandidate} = await import('../../scripts/prepare-release.mjs');
const {writeFileSync,mkdirSync} = await import('node:fs');
const dir=mkdtempSync(join(tmpdir(),'mt-release-git-'));
const env={...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(dir,'nonexistent')};
const run=(...args)=>execFileSync('git',args,{cwd:dir,env,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
try {
  run('init','-q');run('config','user.name','Offline verification');run('config','user.email','verification@example.invalid');
  mkdirSync(join(dir,'src'));
  const version=v=>{
    writeFileSync(join(dir,'package.json'),JSON.stringify({name:'fixture',version:v})+'\n');
    writeFileSync(join(dir,'package-lock.json'),JSON.stringify({name:'fixture',version:v,packages:{'':{name:'fixture',version:v}}})+'\n');
    writeFileSync(join(dir,'src/version.js'),`export const APP_VERSION = "${v}";\n`);
  };
  const commit=m=>{run('add','.');run('commit','-qm',m);return run('rev-parse','HEAD');};
  version('1.0.0');const seed=commit('Served fixture');
  writeFileSync(join(dir,'src/code.js'),'export const value = 1;\n');
  const code=commit('Synthetic code change');
  version('1.0.1');const valid=commit('chore(release): bump version to 1.0.1');
  // Independently derive the required three-file diff from the committed fixture.
  assert.deepEqual(run('diff','--name-only',code,valid).split('\n').sort(),
    ['package-lock.json','package.json','src/version.js']);
  const ref='refs/heads/rehearsal-only';run('update-ref',ref,seed);
  let tokens=0,writes=0;
  const gate=async (candidate,i)=>{
    const io={observe:()=>({served:seed,target:run('rev-parse',ref),receipt:receipt(i,candidate)}),
      approve:()=>true,
      async withSandboxCredential(cb){tokens++;await cb(Symbol('synthetic effect only'));},
      compareAndAdvance({oldRef,candidate}){run('merge-base','--is-ancestor',oldRef,candidate);
        run('update-ref',ref,candidate,oldRef);writes++;}};
    return rehearse({candidate,baseline:seed,oldRef:seed,
      requireVersionOnly:()=>verifyReleaseCandidate(dir,seed,candidate).candidate===candidate},io);
  };
  await assert.rejects(()=>gate(valid,1),/scope/);
  assert.equal(tokens,0);assert.equal(writes,0);assert.equal(run('rev-parse',ref),seed);
  run('checkout','--detach','-q',code);
  await assert.rejects(()=>gate(code,0),/No releasable|Unexpected release/);
  assert.equal(tokens,0);assert.equal(writes,0);
  run('checkout','--detach','-q',valid);
  writeFileSync(join(dir,'src/code.js'),'export const value = 2;\n');
  run('add','.');run('commit','--amend','-qm','chore(release): bump version to 1.0.1');
  const invalid=run('rev-parse','HEAD');
  await assert.rejects(()=>gate(invalid,0),/exactly the three/);
  assert.equal(tokens,0);assert.equal(writes,0);assert.equal(run('rev-parse',ref),seed);
  run('checkout','--detach','-q',valid);
  await gate(valid,0);
  assert.equal(tokens,1);assert.equal(writes,1);assert.equal(run('rev-parse',ref),valid);
  console.log('Integrated Git version-only admission: 1 positive and 3 negative controls passed.');
} finally {rmSync(dir,{recursive:true,force:true});}
