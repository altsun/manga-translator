// Fixed Pages protocol, shared by offline controls and the reviewed hosted transport.
// No credential acquisition or process spawn here.
import { servedDigest } from './controller.mjs';
import { fixedError } from './diagnostics.mjs';
const need=(x,m)=>{if(!x) throw Error(m);};
const uuid=x=>typeof x==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(x);
const sha=x=>typeof x==='string'&&/^[0-9a-f]{40}$/u.test(x);
const account='ec172c1b004ae8ef507d8b0c3c46afda';
const projectName='manga-translator-altsun';
const projectId='39a6934f-4459-4c33-a403-28e2c0c6f926';
const origin='https://manga-translator-altsun.pages.dev';
const api='https://api.cloudflare.com/client/v4/accounts/'+account+'/pages/projects/'+projectName;
export const pagesTarget=Object.freeze({accountId:account,projectId,projectName,origin,productionBranch:'fork-main'});
export function pagesProtocol(transport) {
  need(['offline-pages-transport-fixture','reviewed-live-pages-transport'].includes(transport?.kind), 'Unexpected Pages transport');
  async function call(method,url,maxBytes) {
    const r=await transport.request({method,url,maxBytes,redirect:'error',timeoutMs:15000,
      // Never forward provider credentials to public asset origin.
      credentialClass:url.startsWith(api)?'pages-account-edit':'none'});
    need(r?.url===url&&r.status===200&&Buffer.isBuffer(r.bytes)&&r.bytes.length<=maxBytes,'Unverified response');
    return r;
  }
  async function json(method,url) {
    const r=await call(method,url,2*1024*1024);
    let o;try{o=JSON.parse(r.bytes.toString('utf8'));}catch{throw fixedError('MALFORMED_RESPONSE');}
    if(o?.success===false)throw fixedError('PROVIDER_REJECTED');
    if(o?.success!==true||!Array.isArray(o.errors)||o.errors.length!==0)throw fixedError('MALFORMED_RESPONSE');
    return o;
  }
  function deployment(d) {
    need(uuid(d?.id)&&d.environment==='production'&&d.latest_stage?.name==='deploy'&&d.latest_stage.status==='success'&&
      d.deployment_trigger?.metadata?.branch==='fork-main'&&sha(d.deployment_trigger.metadata.commit_hash)&&d.uses_functions===false,'Unknown deployment identity');
    const u=new URL(d.url);
    const suffix='.'+new URL(origin).hostname;
    need(u.origin===d.url&&u.protocol==='https:'&&u.hostname.endsWith(suffix)&&/^[a-f0-9]+$/u.test(u.hostname.slice(0,-suffix.length)),'Wrong immutable deployment origin');
    return {id:d.id,sha:d.deployment_trigger.metadata.commit_hash,url:d.url,status:'success',environment:'production'};
  }
  async function current() {
    const {result:p}=await json('GET',api);
    need(p?.id===projectId&&p.name===projectName&&p.subdomain===new URL(origin).hostname&&
      p.production_branch==='fork-main'&&p.source?.type==='github'&&
      String(p.source.config?.repo_id)==='1469579118'&&p.source.config.owner==='altsun'&&
      p.source.config.repo_name==='manga-translator'&&p.source.config.production_deployments_enabled===false&&p.uses_functions===false,
      'Provider project identity or exclusive writer mismatch');
    return {project:{...pagesTarget,gitAutoDeployOff:true},canonical:deployment(p.canonical_deployment)};
  }
  async function getDeployment(id) {
    need(uuid(id),'Invalid deployment ID');
    const {result}=await json('GET',api+'/deployments/'+id);
    const d=deployment(result);need(d.id===id,'Deployment ID mismatch');return d;
  }
  // Complete unfiltered provider census. Keep failed/queued/skipped rows:
  // absence must never be inferred from only successful deploys or page 1.
  async function census() {
    const perPage=20,maxPages=100,seen=new Set(),rows=[];
    let total, pages;
    for(let page=1;page<=maxPages;page++) {
      const envelope=await json('GET',api+'/deployments?page='+page+'&per_page='+perPage);
      const info=envelope.result_info,list=envelope.result;
      need(Array.isArray(list)&&Number.isSafeInteger(info?.total_count)&&info.total_count>=0&&
        Number.isSafeInteger(info.total_pages)&&info.total_pages>=0&&info.total_pages<=maxPages&&
        info.page===page&&info.per_page===perPage&&info.count===list.length&&list.length<=perPage&&
        info.total_pages===Math.ceil(info.total_count/perPage),'Incomplete provider page');
      if(page===1){total=info.total_count;pages=info.total_pages;}
      need(total===info.total_count&&pages===info.total_pages&&
        list.length===Math.max(0,Math.min(perPage,total-(page-1)*perPage)),'Changing provider denominator');
      for(const item of list) {
        const metadata=item?.deployment_trigger?.metadata;
        need(uuid(item?.id)&&!seen.has(item.id)&&item.project_id===projectId&&item.project_name===projectName&&
          ['preview','production'].includes(item.environment)&&typeof metadata?.branch==='string'&&sha(metadata?.commit_hash)&&
          typeof metadata.commit_dirty==='boolean'&&typeof item.is_skipped==='boolean'&&
          ['queued','initialize','clone_repo','build','deploy'].includes(item.latest_stage?.name)&&
          ['success','idle','active','failure','canceled','skipped'].includes(item.latest_stage?.status)&&
          ['github:push','ad_hoc','deploy_hook'].includes(item.deployment_trigger.type),
          'Unknown or duplicate provider deployment row');
        seen.add(item.id);
        rows.push({id:item.id,environment:item.environment,sha:metadata.commit_hash,branch:metadata.branch,
          dirty:metadata.commit_dirty,stage:item.latest_stage.name,status:item.latest_stage.status,
          skipped:item.is_skipped,skipReason:item.skip_reason??null,trigger:item.deployment_trigger.type,
          allStagesIdle:Array.isArray(item.stages)&&item.stages.length===5&&
            new Set(item.stages.map(s=>s.name)).size===5&&
            item.stages.every(s=>['queued','initialize','clone_repo','build','deploy'].includes(s.name)&&s.status==='idle')});
      }
      if(page>=pages)break;
    }
    need(rows.length===total,'Incomplete provider census');
    return rows.toSorted((a,b)=>a.id.localeCompare(b.id));
  }
  async function stableCensus(candidateSha) {
    need(sha(candidateSha),'Invalid candidate source');
    const first=await census(),second=await census();
    need(JSON.stringify(first)===JSON.stringify(second),'Provider census changed');
    // Only an unequivocal Git skip due to disabled production auto-deploy
    // is not a deployment attempt. Failures and unknown skips remain holds.
    const harmlessSkip=row=>row.skipped===true&&row.trigger==='github:push'&&
      row.stage==='queued'&&row.status==='idle'&&row.allStagesIdle===true&&row.skipReason==='production_deployments_disabled'&&
      row.branch==='fork-main'&&row.dirty===false;
    return {rows:second,priorCandidateDeployment:second.some(r=>r.environment==='production'&&
      r.sha===candidateSha&&!harmlessSkip(r))};
  }
  async function served(base, entries) {
    need(base===origin||new URL(base).hostname.endsWith('.'+new URL(origin).hostname)&&new URL(base).origin===base&&new URL(base).protocol==='https:','Unknown asset origin');
    need(Array.isArray(entries)&&entries.length<=128&&entries.some(e=>e.path==='index.html')&&new Set(entries.map(e=>e.path)).size===entries.length,'Invalid asset inventory');
    let total=0,headersVerified=true;const actual=[];
    for(const e of entries) {
      if(e.path==='_headers')continue;
      need(e.path==='index.html'||/^(src|vendor)\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}$/u.test(e.path),'Invalid asset path');
      const r=await call('GET',base+(e.path==='index.html'?'/':'/'+e.path),8*1024*1024);total+=r.bytes.length;
      need(total<=32*1024*1024,'Asset limit');
      if(e.path==='index.html')headersVerified=r.headers?.['cross-origin-opener-policy']==='same-origin'&&r.headers?.['cross-origin-embedder-policy']==='require-corp';
      actual.push({path:e.path,bytes:r.bytes});
    }
    return {servedDigest:servedDigest(actual),headersVerified};
  }
  async function rollback({currentId,baselineId}) {
    const c=await current();
    need(c.canonical.id===currentId&&currentId!==baselineId,'Canonical changed before rollback');
    await getDeployment(baselineId);
    const {result}=await json('POST',api+'/deployments/'+baselineId+'/rollback');
    const d=deployment(result);need(d.id===baselineId,'Rollback identity mismatch');
    return {outcome:'confirmed',deploymentId:d.id,project:pagesTarget};
  }
  return {current,getDeployment,served,rollback,census,stableCensus};
}
