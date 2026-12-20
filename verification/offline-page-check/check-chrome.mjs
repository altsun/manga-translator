
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {readFile,stat} from "node:fs/promises";
import {createServer} from "node:http";
import {fileURLToPath} from "node:url";
const local = name => new URL("./"+name,import.meta.url);
const sampleNames=["synthetic-known-safe.mtproj","synthetic-duplicate.mtproj","synthetic-selector-budget.mtproj","synthetic-native-export.mtproj","synthetic-legacy-auxiliary.mtproj","synthetic-shorter-legacy.mtproj","synthetic-partial-invalid.mtproj","synthetic-invalid-manifest.mtproj"];
const stamps=()=>Promise.all(sampleNames.map(async name=>{
 const f=local(name), content=await readFile(f);
 return [name,(await stat(f)).mtimeMs,createHash("sha256").update(content).digest("hex")];
}));
const before=await stamps();
const deny=createServer((_req,res)=>res.writeHead(403).end());
let denied=0;
deny.on("request",()=>denied++);
deny.on("connect",(_req,socket)=>{denied++;socket.destroy();});
deny.listen(0,"127.0.0.1");
await once(deny,"listening");
const driver=spawn(process.env.CHROMEDRIVER||"chromedriver",["--port=0","--allowed-ips=127.0.0.1"],{stdio:["ignore","pipe","pipe"]});
let log="", port, session;
const driverPort=()=>{
 return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error("ChromeDriver did not start")),10000);
    const finish=(err,value)=>{clearTimeout(timeout);err?reject(err):resolve(value);};
    const consume=data=>{
      log=(log+data.toString()).slice(-16000);
      const match=/ChromeDriver was started successfully on port (\d+)/i.exec(log);
      if(match&&Number(match[1])>0)finish(null,Number(match[1]));
    };
    driver.stdout.on("data",consume);
    driver.stderr.on("data",consume);
    driver.once("error",err=>finish(err));
    driver.once("exit",code=>finish(Error("ChromeDriver exited: "+code)));
 });
};
async function command(method,path,body,time=15000){
 const res=await fetch("http://127.0.0.1:"+port+path,{method,redirect:"error",signal:AbortSignal.timeout(time),
  headers:{"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const {value}=await res.json();
 if(!res.ok||value?.error)throw Error("WebDriver "+method+" "+path+": "+(value?.message??res.status));
 return value;
}
try{
 port=await driverPort();
 const chrome=process.env.CHROME_BINARY||process.env.GOOGLE_CHROME_BIN;
 const result=await command("POST","/session",{capabilities:{alwaysMatch:{browserName:"chrome",
   "goog:chromeOptions":{...(chrome?{binary:chrome}:{}),args:[
    "--headless=new","--disable-background-networking","--disable-component-update","--disable-sync","--no-first-run",
    "--disable-dev-shm-usage","--proxy-server=http://127.0.0.1:"+deny.address().port,
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"
   ]}}}},30000);
 session=result.sessionId;
 assert.match(session,/^[A-Za-z0-9_-]+$/);
 const prefix="/session/"+session,path=(suffix)=>prefix+suffix;
 const nav=local("manga-origins-local-check.html").href;
 await command("POST",path("/timeouts"),{script:25000,pageLoad:15000});
 // Register in every new document before navigation or page script execution.
 const preload=await command("POST",path("/goog/cdp/execute"),{
  cmd:"Page.addScriptToEvaluateOnNewDocument",params:{source:`
   globalThis.offlineProbeViolations=[];
   document.addEventListener("securitypolicyviolation",e=>offlineProbeViolations.push(e.violatedDirective));
   globalThis.offlineProbeStorage=async scope=>{
    const read=f=>{try{const count=f();return Number.isInteger(count)&&count>=0?count:null;}catch{return null;}};
    let db=null;
    try{const entries=await scope.indexedDB?.databases?.();if(Array.isArray(entries))db=entries.length;}catch{}
    return [read(()=>scope.localStorage.length),read(()=>scope.sessionStorage.length),db];
   };
   globalThis.offlineProbePreload=true;
  `}
 });
 assert.ok(typeof preload?.identifier==="string"&&preload.identifier.length>0,"CDP preload was not registered");
 await command("POST",path("/url"),{url:nav});
 assert.equal(await command("GET",path("/url")),nav);
 const execute=(script,args=[])=>command("POST",path("/execute/sync"),{script,args});
 const wait=(predicate)=>command("POST",path("/execute/async"),{script:[
  "const [predicate,done]=arguments; const start=performance.now();",
  "const checker=predicate==='good'?s=>s.startsWith('['):s=>s.startsWith('Không đo được:');",
  "const tick=()=>{ const t=document.getElementById('result').textContent.trim();",
  "if(checker(t)) return done({t}); if(performance.now()-start > 12000) return done({failure:t});",
  "setTimeout(tick,100); }; tick();"
 ].join("\n"),args:[predicate]});
 assert.equal(await execute("return globalThis.offlineProbePreload;"),true,"missing preload before page load");
 const field=await command("POST",path("/element"),{using:"css selector",value:"#project"});
 const fieldId=field["element-6066-11e4-a52e-4f735466cecf"];
 assert.match(fieldId,/^[A-Za-z0-9_.-]+$/);
 const input=async name=>command("POST",path("/element/"+fieldId+"/value"),{text:fileURLToPath(local(name))});
 await input(sampleNames[0]);
 const good=await wait("good");
 assert.ok(good.t,good.failure);
 assert.ok(!/secret|images\//.test(good.t),"private sentinel escaped");
 const rows=JSON.parse(good.t);
 assert.deepEqual(rows.map(r=>r.page),[13,14]);
 for(const row of rows){
  assert.equal(row.status,"diagnostic-only");
  assert.equal(row.comparedFlat,1);assert.equal(row.selectorAccepted,1);assert.equal(row.selectorBudgetAbstained,0);
  assert.ok(row.candidateMaskPixels>0&&row.candidateMaskPixels<=row.baselineMaskPixels);
 }
 assert.equal(await execute("return document.getElementById('project').value;"),"");
 await input(sampleNames[1]);
 const bad=await wait("bad");
 assert.ok(bad.t,bad.failure);
 assert.ok(bad.t.includes("(archive-unsupported: zip-name-alias)"));
 assert.ok(!/secret|images\//.test(bad.t));
 assert.equal(await execute("return document.getElementById('project').value;"),"");
 await input(sampleNames[2]);
 const limited=await wait("good");
 assert.ok(limited.t,limited.failure);
 const stress=JSON.parse(limited.t);
 assert.deepEqual(stress.map(row=>row.page),[13,14]);
 assert.equal(stress[0].status,"diagnostic-only");
 assert.equal(stress[0].detected,2000);
 assert.equal(stress[0].selectorAccepted,0);
 assert.equal(stress[0].selectorAbstained,4);
 assert.equal(stress[0].selectorBudgetAbstained,1996);
 assert.equal(stress[0].comparedFlat,0);
 assert.equal(stress[1].comparedFlat,1,"budget must reset before the second page");
 assert.equal(stress[1].selectorBudgetAbstained,0);
 assert.equal(await execute("return document.getElementById('project').value;"),"");
 await input(sampleNames[3]);
 const nativeArchive=await wait("good");
 assert.ok(nativeArchive.t,nativeArchive.failure);
 const nativeRows=JSON.parse(nativeArchive.t);
 assert.deepEqual(nativeRows,rows,"native filename variations must retain the original synthetic comparison");
 assert.equal(await execute("return document.getElementById('project').value;"),"");
 await input(sampleNames[4]);
 const legacyArchive=await wait("good");
 assert.ok(legacyArchive.t,legacyArchive.failure);
 const legacyRows=JSON.parse(legacyArchive.t);
 assert.deepEqual(legacyRows,rows,"only exact manifest-selected images are read; damaged auxiliary is inert");
 assert.equal(await execute("return document.getElementById('project').value;"),"");
 await input(sampleNames[5]);
 const shortArchive=await wait("good");assert.ok(shortArchive.t,shortArchive.failure);
 const shortRows=JSON.parse(shortArchive.t);assert.deepEqual(shortRows.map(r=>r.page),[13,14]);
 assert.deepEqual(shortRows[0],{...rows[0],cachedDimensionsDiffer:true},"intrinsic crop geometry ignores stale or absent caches");
 assert.equal(shortRows[1].detail,"page-out-of-range");
 await input(sampleNames[6]);
 const partialArchive=await wait("good");assert.ok(partialArchive.t,partialArchive.failure);
 const partialRows=JSON.parse(partialArchive.t);assert.deepEqual(partialRows.map(r=>r.page),[13,14]);
 assert.equal(partialRows[0].detail,"page-regions-format");assert.deepEqual(partialRows[1],rows[1]);
 await input(sampleNames[7]);
 const manifestFailure=await wait("bad");assert.ok(manifestFailure.t,manifestFailure.failure);
 assert.ok(manifestFailure.t.includes("(page-format: manifest-json)"));
 assert.ok(!manifestFailure.t.includes("private-sentinel"));
 const safety=await command("POST",path("/execute/async"),{script:[
   "const done=arguments[0];",
   "offlineProbeStorage(globalThis).then(persistence=>done({persistence,",
   "requests:performance.getEntriesByType('resource').map(r=>r.name).filter(n=>!n.startsWith('blob:')&&!n.startsWith('file:')),violations:offlineProbeViolations}));"
 ].join("\n"),args:[]});
 assert.deepEqual(safety,{persistence:[0,0,0],requests:[],violations:[]});
 const deniedStorage=await command("POST",path("/execute/async"),{script:`
  const done=arguments[0];
  offlineProbeStorage({get localStorage(){throw Error("denied");},sessionStorage:{length:0},
    indexedDB:{databases:async()=>{throw Error("denied");}}}).then(done);
 `,args:[]});
 assert.deepEqual(deniedStorage,[null,0,null]);
 assert.throws(()=>assert.deepEqual(deniedStorage,[0,0,0]),{code:"ERR_ASSERTION"});
 // The negative document violates img-src during initial parsing, before
 // any WebDriver execute command or any selector can attach a listener.
 await command("POST",path("/url"),{url:local("synthetic-csp-negative.html").href});
 const early=await command("POST",path("/execute/async"),{script:`
  const done=arguments[0], start=performance.now();
  const tick=()=>{if(offlineProbeViolations.includes("img-src")||performance.now()-start>2000)
    return done({preloaded:offlineProbePreload,violations:offlineProbeViolations});
   setTimeout(tick,30);};tick();
 `,args:[]});
 assert.equal(early.preloaded,true);
 assert.ok(early.violations.includes("img-src"),"load-phase CSP violation was not observed");
 assert.deepEqual(await stamps(),before);
 assert.equal((await command("GET",path("/window/handles"))).length,1);
 // Chrome may try its own startup services; deny proxy blocked all non-loopback HTTP.
 console.log(JSON.stringify({rows,stress,nativeRows,legacyRows,shortRows,partialRows,safety,deniedStorage,early,unchangedInputs:true,blockedProxyAttemptsIncludingChromeStartup:denied}));
} catch(error){ if(log) console.error(log);throw error; }
finally{
 if(session)try{await command("DELETE","/session/"+session,undefined,4000);}catch{/* child termination below */}
 driver.kill();
 deny.closeAllConnections();
 deny.close();
}
