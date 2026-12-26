// Offline rehearsal for the standard Pages asset handshake. No provider
// client, credential, upload token acquisition, deployment or rollback
// authority. The automatic publisher continues to use pinned Wrangler.
import {createHash} from 'node:crypto';
import {createDiagnostic,fixedError,isFixedError} from './diagnostics.mjs';
const key=x=>typeof x==='string'&&/^[a-f0-9]{32}$/u.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/u.test(x);
const need=(x,c)=>{if(!x)throw fixedError(c);};
const seen=new WeakSet();
function envelope(x) {
  if(x?.success===false)throw fixedError('PROVIDER_REJECTED');
  need(x?.success===true&&Array.isArray(x.errors)&&x.errors.length===0,'MALFORMED_RESPONSE');
  return x.result;
}
function missing(x,keys) {
  const rows=envelope(x);
  need(Array.isArray(rows)&&new Set(rows).size===rows.length&&rows.every(k=>key(k)&&keys.includes(k)),'MALFORMED_RESPONSE');
  return rows;
}
function exactAssets(assets) {
  need(Array.isArray(assets)&&assets.length>0&&assets.length<=127,'IDENTITY');
  const used=new Set();let total=0;
  return assets.map(a=>{
    need(a&&key(a.key)&&!used.has(a.key)&&sha(a.sha256)&&Number.isSafeInteger(a.bytes)&&a.bytes>=0&&
      a.bytes<=8*1024*1024&&typeof a.value==='string'&&a.value.length===4*Math.ceil(a.bytes/3)&&
      ['text/html','text/css','text/javascript','text/plain'].includes(a.contentType),'ASSET_TRANSPORT');
    const bytes=Buffer.from(a.value,'base64');
    need(bytes.length===a.bytes&&bytes.toString('base64')===a.value&&
      createHash('sha256').update(bytes).digest('hex')===a.sha256,'ASSET_TRANSPORT');
    total+=bytes.length;need(total<=32*1024*1024,'ASSET_TRANSPORT');
    used.add(a.key);
    return {key:a.key,value:a.value,metadata:{contentType:a.contentType},base64:true};
  });
}
async function request(call) {
  try{return await call();}catch(error){throw isFixedError(error)?error:fixedError('REQUEST');}
}
export async function rehearseAssetConfirmation(assets,io) {
  const d=createDiagnostic();
  d.mark('ASSET_INITIAL_CHECK','IDENTITY');
  try{
    need(io?.kind==='offline-asset-rehearsal'&&!seen.has(io),'IDENTITY');
    const payload=exactAssets(assets),keys=payload.map(a=>a.key);
    seen.add(io); // One attempt, even if the first read fails.
    const absent=missing(await request(()=>io.checkMissing(keys.slice())),keys);
    if(absent.length){
      d.mark('ASSET_UPLOAD','ASSET_TRANSPORT');
      envelope(await request(()=>io.upload(payload.filter(a=>absent.includes(a.key)))));
    }
    // Official Wrangler order is initial check -> upload -> upsert.
    // The additional fail-closed acceptance read must follow registration.
    // Wrangler's best-effort upsert is not treated as an acceptance receipt.
    d.mark('ASSET_REGISTER','REQUEST');
    envelope(await request(()=>io.upsertHashes(keys.slice())));
    d.mark('ASSET_FINAL_CHECK','MISSING_SET_NONEMPTY');
    const final=missing(await request(()=>io.checkMissing(keys.slice())),keys);
    need(final.length===0,'MISSING_SET_NONEMPTY');
    return {result:'asset-confirmation-rehearsal-only',confirmed:keys.length,uploaded:absent.length,
      publicationApproved:false};
  }catch(error){return {...d.hold(error),publicationApproved:false};}
}
