import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {makePagesTransport} from '../verification/release-auto-publisher/live-transport.mjs';
import {readProposedBaseline} from '../verification/release-auto-publisher/run-automatic-build-gate.mjs';

const identity='MangaTranslator-ReleaseVerifier/1.0',token='fixture-token-not-real-123456789';
const canon='https://manga-translator-altsun.pages.dev',imm='https://573d8a62.manga-translator-altsun.pages.dev';
const source='a'.repeat(40);
const response=(url,body,status=200)=>{const r=new Response(body,{status});Object.defineProperty(r,'url',{value:url});return r;};
async function candidateOracle(make){
  const calls=[];
  const t=make(token,async(url,options)=>{
    calls.push(url);
    assert.deepEqual(options.headers,{Accept:'*/*','User-Agent':identity});
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    assert.equal(options.method,'GET');
    return response(url,'OK');
  });
  for(const base of [canon,imm])for(const path of ['/','/src/version.js','/vendor/fixture.js']){
    const url=base+path;
    assert.equal((await t.request({method:'GET',url,maxBytes:10,redirect:'error',timeoutMs:15000,credentialClass:'none'})).bytes.toString(),'OK');
  }
  assert.equal(calls.length,6);
}
async function stampOracle(read){
  let calls=0;
  const result=await read(async(url,options)=>{
    calls++;
    assert.deepEqual(options.headers,{'User-Agent':identity});
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    assert.equal(url,canon+(calls%2?'/src/build-info.js':'/src/version.js'));
    return response(url,calls%2?`export const BUILD_COMMIT = "${source}";\n`:'export const APP_VERSION = "0.14.110";\n');
  });
  assert.deepEqual(result,{origin:canon,sha:source,version:'0.14.110'});
  assert.equal(calls,4);
}
test('public candidate, prior recheck and build stamps identify the application without credentials or alternate requests',async()=>{
  await candidateOracle(makePagesTransport);
  await stampOracle(readProposedBaseline);
  for(const status of [403,404]){
    let calls=0;
    const t=makePagesTransport(token,async(url,options)=>{
      calls++;assert.deepEqual(options.headers,{Accept:'*/*','User-Agent':identity});
      return response(url,'fixture refusal',status);
    });
    await assert.rejects(t.request({method:'GET',url:canon+'/',maxBytes:10,redirect:'error',timeoutMs:15000,credentialClass:'none'}));
    assert.equal(calls,1);
    calls=0;
    await assert.rejects(readProposedBaseline(async(url,options)=>{
      calls++;assert.deepEqual(options.headers,{'User-Agent':identity});return response(url,'fixture refusal',status);
    }));
    assert.equal(calls,1);
  }
});
test('actual Python public reader identity normal/-O and refusal controls',
  {skip:process.platform!=='linux'?'Linux hosted Python bridge':false,timeout:30000},()=>{
  const p=fileURLToPath(new URL('../verification/release-auto-publisher/check-public-reader-identity.py',import.meta.url));
  const env={PATH:process.env.PATH??'',PYTHONDONTWRITEBYTECODE:'1'};
  const first=execFileSync('python3',['-B',p],{env,encoding:'utf8',timeout:15000});
  const second=execFileSync('python3',['-B','-O',p],{env,encoding:'utf8',timeout:15000});
  assert.equal(first,second);
  assert.deepEqual(JSON.parse(first),{positive:6,httpHolds:2,destinationNegatives:10,redirectNegative:1,mutantsKilled:3,networkCalls:0});
});
test('actual JS public identity mutations are nonvacuous in LF/CRLF',async()=>{
  const rel='../verification/release-auto-publisher/';
  const mutants=[
    ['live-transport.mjs',",'User-Agent':'MangaTranslator-ReleaseVerifier/1.0'",'',candidateOracle,'makePagesTransport'],
    ['live-transport.mjs',"'User-Agent':'MangaTranslator-ReleaseVerifier/1.0'","'User-Agent':'MangaTranslator-ReleaseVerifier/1.0',Authorization:'fixture-secret'",candidateOracle,'makePagesTransport'],
    ['run-automatic-build-gate.mjs',",headers:{'User-Agent':'MangaTranslator-ReleaseVerifier/1.0'}",'',stampOracle,'readProposedBaseline'],
  ];
  let killed=0;
  for(const [file,from,to,oracle,fn] of mutants){
    const url=new URL(rel+file,import.meta.url);
    const original=readFileSync(url,'utf8').replaceAll('\r\n','\n');
    assert.equal(original.split(from).length,2);
    // For data imports, rewrite only relative module specifiers; never invoke
    // the actual main entrypoint. Every transport is supplied by the oracle.
    const changed=original.replace(from,to).replace(/from (['"])(\.\.?\/[^'"]+)\1/g,(_,q,spec)=>`from ${q}${new URL(spec,url)}${q}`);
    for(const crlf of [false,true]){
      const prev=process.argv[1];
      let mod;
      try{
        process.argv[1]=undefined;
        mod=await import('data:text/javascript;base64,'+Buffer.from(crlf?changed.replaceAll('\n','\r\n'):changed).toString('base64'));
      }finally{process.argv[1]=prev;}
      await assert.rejects(oracle(mod[fn]));killed++;
    }
  }
  assert.equal(killed,6);
});
