// Standalone reviewed function embedded into automatic signer.
// GitHub may not create a dependent publisher job until the signer finishes.
// Reuse the exact two-job gate only after validating the complete observed
// signer census: build+attest, optionally one still-inactive publisher.
export function projectSignerJobs(get,env) {
  return async path=>{
    const r=await get(path);
    if(path!=='/repos/altsun/manga-translator/actions/runs/'+env.BUILD_RUN_ID+'/attempts/1/jobs?per_page=100')return r;
    const rows=r?.jobs;
    if(!Array.isArray(rows)||![2,3].includes(rows.length)||r.total_count!==rows.length||new Set(rows.map(j=>j.id)).size!==rows.length||
       !rows.every(j=>Number.isSafeInteger(j.id)&&j.id>0&&String(j.run_id)===env.BUILD_RUN_ID&&j.run_attempt===1&&j.head_sha===env.SOURCE_SHA)||
       rows.filter(j=>j.name==='build').length!==1||rows.filter(j=>j.name==='attest').length!==1)
      throw Error('Wrong automatic signer job census');
    const p=rows.find(j=>j.name==='publish');
    if(rows.length===3&&(!p||!['queued','waiting','pending','requested'].includes(p.status)||p.conclusion!==null))
      throw Error('Publisher is not inactive');
    return {total_count:2,jobs:rows.filter(j=>j.name!=='publish')};
  };
}
