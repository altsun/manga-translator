// Independently observe the latest exact-source CI identities at signer time.
// No checkout, candidate code, publication, or signing authority.
const repo='/repos/altsun/manga-translator',repoId=1469579118;
const lanes=Object.freeze({
  ubuntu:{id:452272213,path:'.github/workflows/ci.yml',job:'Unit, verification, and static build'},
  windows:{id:465186990,path:'.github/workflows/windows-ci.yml',job:'Windows unit, verification, and static build'},
});
const id=n=>Number.isSafeInteger(n)&&n>0;
const oid=s=>typeof s==='string'&&/^(?!0{40}$)[a-f0-9]{40}(?![\s\S])/u.test(s);
const need=(ok,reason)=>{if(!ok)throw Error(reason);};
const success=r=>r?.status==='completed'&&r.conclusion==='success';
function rows(body,key){
  const list=body?.[key];need(Array.isArray(list)&&list.length>0&&list.length<=100&&body.total_count===list.length,'Incomplete CI listing');return list;
}
export async function recheckSignerCi({sourceSha,sourceTree,subject,ubuntu,windows},get){
  need(oid(sourceSha)&&oid(sourceTree)&&typeof subject==='string'&&/^chore\(release\): bump version to [0-9]+\.[0-9]+\.[0-9]+$/u.test(subject),'Invalid signer source');
  for(const receipt of [ubuntu,windows])need(id(receipt?.runId)&&id(receipt?.attempt)&&id(receipt?.jobId),'Invalid CI handoff');
  need(ubuntu.runId!==windows.runId&&ubuntu.jobId!==windows.jobId,'CI identity collision');
  const identity=await get(repo);
  need(identity?.id===repoId&&identity.full_name==='altsun/manga-translator'&&identity.private===false,'Wrong repository');
  const commit=await get(repo+'/git/commits/'+sourceSha);
  need(commit?.sha===sourceSha&&commit.tree?.sha===sourceTree&&commit.message?.split('\n')[0]===subject,'Wrong commit');
  const path=repo+'/actions/runs?head_sha='+sourceSha+'&event=push&per_page=100';
  async function window(){
    const branch=await get(repo+'/branches/fork-main');
    need(branch?.name==='fork-main'&&branch.protected===true&&branch.commit?.sha===sourceSha&&branch.commit?.commit?.tree?.sha===sourceTree,'Protected source moved');
    const all=rows(await get(path),'workflow_runs'),ids=new Set(),selected={};
    for(const r of all){
      need(id(r.id)&&id(r.workflow_id)&&id(r.run_number)&&id(r.run_attempt)&&!ids.has(r.id)&&r.repository?.id===repoId&&r.head_repository?.id===repoId&&r.event==='push'&&r.head_branch==='fork-main'&&r.head_sha===sourceSha,'Wrong CI run scope');ids.add(r.id);
      const lane=Object.values(lanes).find(x=>x.id===r.workflow_id);
      need(lane?r.path===lane.path:!Object.values(lanes).some(x=>x.path===r.path),'Wrong CI workflow identity');
    }
    for(const [name,lane] of Object.entries(lanes)){
      const list=all.filter(r=>r.workflow_id===lane.id);
      need(list.length>0&&new Set(list.map(r=>r.run_number)).size===list.length,'Missing or duplicate CI lane');
      const latest=list.reduce((a,b)=>a.run_number>b.run_number?a:b);
      const receipt=name==='ubuntu'?ubuntu:windows;
      need(success(latest)&&latest.id===receipt.runId&&latest.run_attempt===receipt.attempt,'Latest CI differs from approved build observation');
      selected[name]=latest.run_number;
    }
    return selected;
  }
  const before=await window();
  for(const [name,lane] of Object.entries(lanes)){
    const receipt=name==='ubuntu'?ubuntu:windows;
    const list=rows(await get(repo+'/actions/runs/'+receipt.runId+'/attempts/'+receipt.attempt+'/jobs?per_page=100'),'jobs');
    const [job]=list;need(list.length===1&&job.id===receipt.jobId&&job.run_id===receipt.runId&&job.run_attempt===receipt.attempt&&job.head_sha===sourceSha&&job.name===lane.job&&success(job),'Wrong exact CI job');
  }
  const after=await window();
  need(before.ubuntu===after.ubuntu&&before.windows===after.windows,'CI changed during observation');
  return {result:'signer-ci-observation-only',signingApproved:false,publicationApproved:false};
}
