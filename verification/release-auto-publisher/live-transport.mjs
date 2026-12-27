// Bounded exact provider transport; no credential acquisition, no arbitrary URL.
// Only the reviewed final job constructs this with its environment secret.
import {pagesTarget} from './pages-adapter.mjs';
import {fixedError,httpError,isFixedError} from './diagnostics.mjs';
const need=(ok,category)=>{if(!ok)throw fixedError(category);};
const base=`https://api.cloudflare.com/client/v4/accounts/${pagesTarget.accountId}/pages/projects/${pagesTarget.projectName}`;
const uuid='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
export function requestClass(method,url) {
  if(typeof url!=='string')return null;
  if(method==='GET'&&(url===base||new RegExp('^'+base.replaceAll('.','\\.')+'/deployments/(?:'+uuid+')$','u').test(url)||new RegExp('^'+base.replaceAll('.','\\.')+'/deployments\\?page=(?:[1-9]|[1-9][0-9]|100)&per_page=20$','u').test(url)))return 'pages-account-edit';
  if(method==='POST'&&new RegExp('^'+base.replaceAll('.','\\.')+'/deployments/'+uuid+'/rollback$','u').test(url))return 'pages-account-edit';
  if(method==='GET'&&/^https:\/\/(?:[0-9a-f]+\.)?manga-translator-altsun\.pages\.dev\/(?:(?:src|vendor)\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,126})?$/u.test(url)&&!url.endsWith('.'))return 'none';
  return null;
}
export function makePagesTransport(token,fetcher=fetch) {
  need(typeof token==='string'&&token.length>=20&&token.length<=4096&&!/[\s\u0000-\u001f\u007f]/u.test(token),'IDENTITY');
  return {kind:'reviewed-live-pages-transport',async request({method,url,maxBytes,redirect,timeoutMs,credentialClass}) {
    const kind=requestClass(method,url);
    need(kind!==null&&kind===credentialClass&&redirect==='error'&&timeoutMs===15000&&Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=(kind==='none'?8:2)*1024*1024,'IDENTITY');
    const headers=kind==='none'?{Accept:'*/*','User-Agent':'MangaTranslator-ReleaseVerifier/1.0'}:{Accept:'application/json',Authorization:'Bearer '+token};
    try {
      const signal=AbortSignal.timeout(timeoutMs),r=await fetcher(url,{method,headers,redirect:'error',cache:'no-store',credentials:'omit',signal});
      need(r&&Number.isInteger(r.status),'MALFORMED_RESPONSE');
      if(r.status!==200)throw httpError(r.status);
      need(r.url===url&&!r.redirected&&r.body,'IDENTITY');
      need(typeof r.headers?.get==='function'&&typeof r.body?.getReader==='function','MALFORMED_RESPONSE');
      if(kind!=='none')need(/^application\/json(?:;|$)/iu.test(r.headers.get('content-type')??''),'MALFORMED_RESPONSE');
      const length=r.headers.get('content-length');need(length===null||(/^\d{1,10}$/u.test(length)&&Number(length)<=maxBytes),'ASSET_TRANSPORT');
      const chunks=[];let total=0;const reader=r.body.getReader();
      try { for (;;) {const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;need(value instanceof Uint8Array&&value.length<=maxBytes-total&&chunks.length<4096,'ASSET_TRANSPORT');total+=value.length;chunks.push(Buffer.from(value));} }
      finally {void reader.cancel().catch(()=>{});reader.releaseLock();}
      return {status:r.status,url,bytes:Buffer.concat(chunks,total),headers:{'cross-origin-opener-policy':r.headers.get('cross-origin-opener-policy'),'cross-origin-embedder-policy':r.headers.get('cross-origin-embedder-policy')}};
    } catch(error) {throw isFixedError(error)?error:fixedError('REQUEST');}
  }};
}
