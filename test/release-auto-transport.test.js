import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makePagesTransport, requestClass} from '../verification/release-auto-publisher/live-transport.mjs';
const api='https://api.cloudflare.com/client/v4/accounts/ec172c1b004ae8ef507d8b0c3c46afda/pages/projects/manga-translator-altsun';
const publicUrl='https://573d8a62.manga-translator-altsun.pages.dev/';
const uuid='573d8a62-54d0-43c6-984d-2fd0ff0b9734';
const expected=[[api,'GET','pages-account-edit'],[api+'/deployments?page=1&per_page=20','GET','pages-account-edit'],[api+'/deployments/'+uuid,'GET','pages-account-edit'],[api+'/deployments/'+uuid+'/rollback','POST','pages-account-edit'],[publicUrl,'GET','none']];
test('allowlist fixed endpoint, method, and credential separation with independent literal controls',async()=>{
  for(const [url,method,kind] of expected)assert.equal(requestClass(method,url),kind);
  const reject=[[api+'/deployments?page=101&per_page=20','GET'],[api+'/deployments?page=1&per_page=100','GET'],[api+'/deployments/'+uuid+'/rollback','GET'],[api,'POST'],[api.replace('manga-translator-altsun','other'),'GET'],[publicUrl.replace('https:','http:'),'GET'],[publicUrl+'?anything=1','GET'],[publicUrl+'../index.html','GET'],[publicUrl.replace('pages.dev','pages.dev.evil.invalid'),'GET'],[publicUrl.replace('573d8a62.','x.'),'GET'],[publicUrl,'POST']];
  for(const [url,method] of reject)assert.equal(requestClass(method,url),null);
  const calls=[],token='fixture-private-token-123456789';
  const transport=makePagesTransport(token,async(url,opts)=>{calls.push({url,opts});const r=new Response('OK',{headers:{'Content-Type':'application/json'}});Object.defineProperty(r,'url',{value:url});return r;});
  for(const [url,method,kind] of expected)await transport.request({method,url,maxBytes:64,redirect:'error',timeoutMs:15000,credentialClass:kind});
  assert.equal(calls.length,5);for(const [i,{opts}] of calls.entries())assert.equal(Object.hasOwn(opts.headers,'Authorization'),expected[i][2]==='pages-account-edit');
  assert.deepEqual(calls[4].opts.headers,{Accept:'*/*','User-Agent':'MangaTranslator-ReleaseVerifier/1.0'});
  for(const {opts} of calls.slice(0,4))assert.deepEqual(opts.headers,{Accept:'application/json',Authorization:'Bearer '+token});
  assert.equal(calls[4].opts.credentials,'omit');
  for(const [url,method] of reject)await assert.rejects(transport.request({method,url,maxBytes:64,redirect:'error',timeoutMs:15000,credentialClass:'none'}));
  assert.equal(calls.length,5);
  assert.equal(calls[4].opts.redirect,'error');
  await assert.rejects(transport.request({method:'GET',url:publicUrl,maxBytes:64,redirect:'error',timeoutMs:15000,credentialClass:'pages-account-edit'}));assert.equal(calls.length,5);
});
test('redirect, response identity, status and byte limit fail closed without retry',async()=>{
  const normal={method:'GET',url:publicUrl,maxBytes:2,redirect:'error',timeoutMs:15000,credentialClass:'none'};
  for(const [body,status,url,redirected] of [['too long',200,publicUrl,false],['OK',302,publicUrl,false],['OK',403,publicUrl,false],['OK',200,publicUrl+'?x',false],['OK',200,publicUrl,true]]){
    let calls=0;const t=makePagesTransport('fixture-private-token-123456789',async()=>{calls++;let r=new Response(body,{status});Object.defineProperty(r,'url',{value:url});Object.defineProperty(r,'redirected',{value:redirected});return r;});await assert.rejects(t.request(normal));assert.equal(calls,1);
  }
});
