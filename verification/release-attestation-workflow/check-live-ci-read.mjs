// Synthetic REST transport, no live credentials or requests.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {observeExactPushCi,fixedGithubRead} from './live-ci-read.mjs';
const replay=JSON.parse(readFileSync(new URL('./ci-observation-20261224.json',import.meta.url),'utf8'));
const {source}=replay,id=1469579118,repo='/repos/altsun/manga-translator';
const runPath=`${repo}/actions/runs?head_sha=${source.sha}&event=push&per_page=100`;
// Independently retained exact public run/job receipts from #70. Translate
// their fixed normalized subset to the official raw branch/commit shapes.
const rawBranch=b=>({name:b.name,protected:b.protected,commit:{sha:b.commit.sha,commit:{tree:{sha:b.commit.tree}}}});
const rawRepo={id,full_name:'altsun/manga-translator',private:false};
const ubuntu=51475010945,windows=51475011019;
const paths=[repo,`${repo}/git/commits/${source.sha}`,`${repo}/branches/fork-main`,runPath,
  `${repo}/actions/runs/${ubuntu}/attempts/1/jobs?per_page=100`,`${repo}/actions/runs/${windows}/attempts/1/jobs?per_page=100`,
  `${repo}/branches/fork-main`,runPath,repo];
function fixture(mask){
  const valid=i=>Boolean(mask&(1<<i));
  const before=structuredClone(replay.before),after=structuredClone(replay.after),jobs=structuredClone(replay.jobs);
  const first={...rawRepo};if(!valid(0))first.id=123;
  const commit={sha:source.sha,tree:{sha:source.tree},message:source.subject+'\n\nfixture body'};if(!valid(1))commit.tree.sha='a'.repeat(40);
  if(!valid(2))before.branch.protected=false;
  if(!valid(3))before.runs.total_count++;
  if(!valid(4))before.runs.workflow_runs[0].head_repository.id=123;
  if(!valid(5))jobs['452272213'].jobs[0].name='not the required build job';
  if(!valid(6))after.runs.workflow_runs[1].run_attempt++;
  if(!valid(7))after.branch.commit.sha='b'.repeat(40);
  const bodies=[first,commit,rawBranch(before.branch),before.runs,jobs['452272213'],jobs['465186990'],rawBranch(after.branch),after.runs,rawRepo];
  let offset=0;const trace=[];
  const get=async path=>{trace.push(path);assert.equal(path,paths[offset],'unexpected API path/order');return structuredClone(bodies[offset++]);};
  return {get,trace};
}
let passes=0,refusals=0;
for(let mask=0;mask<256;mask++){
  const {get,trace}=fixture(mask);
  if(mask===255){
    const observed=await observeExactPushCi(source,get);assert.deepEqual(trace,paths);
    assert.equal(observed.result.ubuntu.runId,ubuntu);assert.equal(observed.result.windows.runId,windows);
    assert.equal(observed.result.releaseApproved,false);assert.equal(observed.result.signingApproved,false);assert.equal(observed.result.publicationApproved,false);passes++;
  }else{await assert.rejects(observeExactPushCi(source,get));assert.ok(trace.length>=1&&trace.length<=paths.length);refusals++;}
}
assert.equal(passes,1);assert.equal(refusals,255);
// Intended counterexamples: the read adapter must not replace mismatching
// observations with expected constants. The same mock trace stays valid.
const modulePath=new URL('./live-ci-read.mjs',import.meta.url);
const code=readFileSync(modulePath,'utf8');let killed=0;
for(const [from,to,bit] of [
  ['identity?.id===REPO_ID&&identity.full_name', 'identity.full_name',0],
  ['commit.tree?.sha===tree&&typeof commit.message','typeof commit.message',1],
  ['raw.commit?.sha===sha&&raw.commit?.commit?.tree?.sha===tree','raw.commit?.commit?.tree?.sha===tree',7],
]){
  const mutant=code.replace(from,to).replace('./ci-observation.mjs',new URL('./ci-observation.mjs',modulePath).href).replace('./official-github-read.mjs',new URL('./official-github-read.mjs',modulePath).href);
  assert.notEqual(mutant,code);
  const imported=await import('data:text/javascript;base64,'+Buffer.from(mutant).toString('base64'));
  const f=fixture(255^(1<<bit));const found=await imported.observeExactPushCi(source,f.get);
  assert.equal(found.result.releaseApproved,false);killed++;
}
const token='fixture-only-read-token-123';let calls=0;
const good=async(url,init)=>{
  calls++;assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');
  assert.equal(init.headers.Authorization,`Bearer ${token}`);assert.ok(init.signal instanceof AbortSignal);
  const response=new Response(JSON.stringify({ok:true}),{headers:{'content-type':'application/json'}});Object.defineProperty(response,'url',{value:url});return response;
};
const reader=fixedGithubRead(token,good);assert.deepEqual(await reader(repo),{ok:true});
for(const path of ['/repos/another/project','https://fixture.invalid','/repos/altsun/manga-translator/actions/runs?head_sha=bad','/repos/altsun/manga-translator/branches/main'])await assert.rejects(reader(path),/Unexpected GitHub operation/);
assert.equal(calls,1);
let controls=0;
for(const bad of ['url','redirect','status','mime','length','stream','json','throw']){
  let attempts=0;
  const read=fixedGithubRead(token,async url=>{
    attempts++;
    if(bad==='throw')throw Error('fixture-only-read-token-123');
    const headers={'content-type':bad==='mime'?'text/html':'application/json'};
    if(bad==='length')headers['content-length']='99999999';
    const r=new Response(bad==='stream'?'x'.repeat(2*1024*1024+1):bad==='json'?'bad':JSON.stringify({ok:true}),{status:bad==='status'?403:200,headers});
    Object.defineProperty(r,'url',{value:bad==='url'?'https://fixture.invalid':url});Object.defineProperty(r,'redirected',{value:bad==='redirect'});return r;
  });
  await assert.rejects(read(repo),e=>e.message==='Official GitHub observation unavailable'&&!e.message.includes(token));assert.equal(attempts,1);controls++;
}
// Witness a non-cooperative transport: the application deadline, not its own
// cooperation, ends observation. Keep the test timer alive only for this case.
const origTimeout=AbortSignal.timeout, keep=setTimeout(()=>{},100);
AbortSignal.timeout=ms=>{assert.equal(ms,4500);return origTimeout(1);};
try{await assert.rejects(fixedGithubRead(token,()=>new Promise(()=>{}))(repo),/Official GitHub observation unavailable/);controls++;}
finally{AbortSignal.timeout=origTimeout;clearTimeout(keep);}
// This adapter is still observation-only; no activation, provider data, signer
// permission, workflow dispatch or actual credential use is implied.
console.log(JSON.stringify({worlds:passes+refusals,passes,refusals,transportControls:controls,closedPaths:4,killed,scope:'synthetic REST observation only'}));
