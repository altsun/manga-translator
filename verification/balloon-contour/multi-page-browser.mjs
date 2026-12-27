// Native synthetic multi-page Canvas/DOM regression, no driver/download,
// user workspace or real manga. Existing Chrome only, disposable profile.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {dirname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readReceipt} from './multi-page-receipt-reader.mjs';
import {validateMultiPageReceipt} from './multi-page-oracle.mjs';
import {pages as partialPages} from './multi-page-partial-fixtures.mjs';
const chrome=process.env.CHROME_BINARY;
if(!chrome)throw Error('Set CHROME_BINARY to an already available Chrome executable');
const fixtureDir=dirname(fileURLToPath(import.meta.url)),repo=resolve(fixtureDir,'../..');
const sourceFiles=new Map([['/fixture.mjs',join(fixtureDir,'multi-page-fixture-browser.mjs')],
  ['/multi-page-fixtures.mjs',join(fixtureDir,'multi-page-fixtures.mjs')],
  ['/multi-page-partial-fixtures.mjs',join(fixtureDir,'multi-page-partial-fixtures.mjs')]]);
let resolveReceipt,delivered=false;
const received=new Promise(resolve=>{resolveReceipt=resolve;});
const server=createServer(async(req,res)=>{
  try{
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    if(path==='/receipt'&&req.method==='POST'&&!delivered){
      const parsed=await readReceipt(req);
      if(parsed.status!==204)return res.writeHead(parsed.status).end();
      delivered=true;resolveReceipt(parsed.receipt);return res.writeHead(204).end();
    }
    if(req.method!=='GET')return res.writeHead(405).end();
    if(path==='/')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      .end('<!doctype html><meta charset=utf-8><body><script type="module" src="/fixture.mjs"></script></body>');
    const file=sourceFiles.get(path)??resolve(repo,decodeURIComponent(path.slice(1)));
    if(!sourceFiles.has(path)&&(!file.startsWith(resolve(repo,'src')+sep)||!file.endsWith('.js')))return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(await readFile(file));
  }catch{res.writeHead(404).end();}
});
const profile=await mkdtemp(join(tmpdir(),'mt-multi-page-'));let browser;
try{
  server.listen(0,'127.0.0.1');await once(server,'listening');
  browser=spawn(chrome,['--headless=new','--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',`--user-data-dir=${profile}`,`http://127.0.0.1:${server.address().port}/`],
    {stdio:['ignore','pipe','pipe'],windowsHide:true});
  browser.stdout.resume();browser.stderr.resume();
  let timer;
  const receipt=await Promise.race([received,once(browser,'exit').then(([code])=>{throw Error('Chrome exited before explicit receipt: '+code);}),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Native multi-page receipt timeout')),60000);})]).finally(()=>clearTimeout(timer));
  assert.equal(receipt.ok,true,JSON.stringify(receipt));
  const counts=validateMultiPageReceipt(receipt,partialPages);
  console.log(JSON.stringify({result:'native-synthetic-multi-page',counts,receipt}));
}finally{
  if(browser&&browser.exitCode===null){browser.kill();await Promise.race([once(browser,'exit'),new Promise(resolve=>setTimeout(resolve,2000))]);}
  server.closeAllConnections();server.close();
  await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});
}
