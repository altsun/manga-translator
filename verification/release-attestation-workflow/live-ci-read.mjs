// Read-only candidate for a future attestation gate. Not a workflow, signer,
// release decision, polling scheduler or publication authority.
import {inspectCiObservation} from './ci-observation.mjs';
export {fixedGithubRead} from './official-github-read.mjs';
const REPO='altsun/manga-translator', REPO_ID=1469579118, BRANCH='fork-main';
const LANES=Object.freeze({'452272213':'.github/workflows/ci.yml','465186990':'.github/workflows/windows-ci.yml'});
const oid=x=>typeof x==='string'&&/^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u.test(x);
const id=x=>Number.isSafeInteger(x)&&x>0;
const require=(yes,message)=>{if(!yes)throw Error(message);};
const repoPath=`/repos/${REPO}`;
const runFields=r=>({id:r.id,run_number:r.run_number,run_attempt:r.run_attempt,repository:{id:r.repository?.id},head_repository:{id:r.head_repository?.id},workflow_id:r.workflow_id,path:r.path,event:r.event,head_branch:r.head_branch,head_sha:r.head_sha,status:r.status,conclusion:r.conclusion});
const jobFields=j=>({id:j.id,run_id:j.run_id,run_attempt:j.run_attempt,head_sha:j.head_sha,name:j.name,status:j.status,conclusion:j.conclusion});
const boundedEnvelope=(result,key)=>{
  const rows=result?.[key];
  require(Array.isArray(rows)&&rows.length<=100&&rows.length===result.total_count,'Incomplete official listing');
  return rows;
};

// Transport is injectable only for verification. The production wrapper below
// constructs URLs from this closed path set and never takes caller endpoints.
export async function observeExactPushCi({sha,tree,subject},get){
  require(oid(sha)&&oid(tree)&&typeof subject==='string'&&subject.length>0&&!/[\r\n]/u.test(subject),'Invalid expected source');
  const identity=await get(`${repoPath}`);
  require(identity?.id===REPO_ID&&identity.full_name===REPO&&identity.private===false,'Wrong official repository');
  const commit=await get(`${repoPath}/git/commits/${sha}`);
  require(commit?.sha===sha&&commit.tree?.sha===tree&&typeof commit.message==='string'&&commit.message.split('\n')[0]===subject,'Wrong official commit');
  const runPath=`${repoPath}/actions/runs?head_sha=${sha}&event=push&per_page=100`;
  async function readWindow(){
    const raw=await get(`${repoPath}/branches/${BRANCH}`);
    require(raw?.name===BRANCH&&raw.protected===true&&raw.commit?.sha===sha&&raw.commit?.commit?.tree?.sha===tree,'Branch moved or not protected');
    const envelope=await get(runPath), rows=boundedEnvelope(envelope,'workflow_runs').map(runFields);
    require(rows.length>0,'CI_PENDING: no exact push CI observations');
    const ids=new Set();
    for(const row of rows){
      require(id(row.id)&&id(row.workflow_id)&&id(row.run_number)&&id(row.run_attempt)&&!ids.has(row.id)&&row.repository.id===REPO_ID&&row.head_repository.id===REPO_ID&&row.head_sha===sha&&row.head_branch===BRANCH&&row.event==='push','Wrong run scope');
      ids.add(row.id);
      if(Object.hasOwn(LANES,row.workflow_id))require(row.path===LANES[row.workflow_id],'Wrong workflow path');
      else require(!Object.values(LANES).includes(row.path),'Wrong workflow ID');
    }
    return {branch:{name:BRANCH,protected:true,commit:{sha,tree}},runs:{total_count:rows.length,workflow_runs:rows}};
  }
  const before=await readWindow(), jobs={};
  for(const lane of Object.keys(LANES)){
    const rows=before.runs.workflow_runs.filter(row=>row.workflow_id===Number(lane));
    require(rows.length>0,'CI_PENDING: missing required lane');
    require(new Set(rows.map(r=>r.run_number)).size===rows.length,'Duplicate lane run');
    // Existing independent receipt readers verify the latest attempt, exact job
    // count/name and success. Do not query any run outside the pinned lane.
    const latest=rows.toSorted((a,b)=>b.run_number-a.run_number)[0];
    if(['queued','in_progress','requested','waiting','pending'].includes(latest.status)&&latest.conclusion===null)throw Error('CI_PENDING: latest exact push run not complete');
    require(latest.status==='completed'&&latest.conclusion==='success','CI not successfully completed');
    const path=`${repoPath}/actions/runs/${latest.id}/attempts/${latest.run_attempt}/jobs?per_page=100`;
    const list=boundedEnvelope(await get(path),'jobs').map(jobFields);
    jobs[lane]={total_count:list.length,jobs:list};
  }
  const after=await readWindow();
  // Recheck numeric repository identity after observations as well. No caller
  // or persisted payload is interpreted as an official provider response.
  const finalIdentity=await get(`${repoPath}`);
  require(finalIdentity?.id===REPO_ID&&finalIdentity.full_name===REPO&&finalIdentity.private===false,'Official repository changed');
  const receipt={repoId:REPO_ID,source:{sha,tree,subject},before,after,jobs};
  return {receipt,result:inspectCiObservation(receipt)};
}
