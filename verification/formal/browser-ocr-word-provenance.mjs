import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
const mount = new URL("../../", import.meta.url);

const zipAsset=await readFile(new URL("node_modules/jszip/dist/jszip.min.js",mount));
const fixture = `<body><output id="verdict">WAIT</output><script src="/fixture-jszip.js"></script><script type="module">
import * as E from "/src/ocr-evidence.js";
import {makeProject,makeChapter} from "/src/workspace-model.js";
import {persistProject,loadProjectById,exportWorkspaceProject,importWorkspaceProject} from "/src/workspace.js";
import {createState,persist,restore} from "/src/project.js";
const check=(x,msg)=>{if(!x)throw Error(msg)};
try{
 const png=async color=>{const c=document.createElement("canvas");c.width=100;c.height=100;
   const ctx=c.getContext("2d");ctx.fillStyle=color;ctx.fillRect(0,0,100,100);return new Promise(r=>c.toBlob(r));};
 const cfg={ocrMode:"region",ocrLang:"eng"};
 const page={id:"synthetic-page",name:"Synthetic.png",width:100,height:100,imageBlob:await png("#123456"),
   cleanBlob:await png("#ffffff"),regions:[{id:"r1",x:20,y:20,w:20,h:20,shape:"rect",rot:0,source:"old",text:"target",style:{}}]};
 const region=page.regions[0];
 const map={kind:"region",x:12,y:12,w:36,h:36,cw:144,ch:144,padding:8,rotation:0};
 const ctx=E.captureOcrContext(page,region,cfg),ev=await E.prepareOcrEvidence(ctx,"ABC",
   {wordStatus:"valid",map,words:[{text:"ABC",conf:.9,x:40,y:40,w:12,h:12}]});
 check(E.publishOcrSource(page,region,cfg,ctx,"ABC",ev),"actual browser publication");
 const c=makeChapter({id:"synthetic-chapter"});c.pages=[page];c.activePageId=page.id;
 const p=makeProject({name:"Synthetic",chapters:[c]});Object.assign(p.settings,cfg);p.activeId=page.id;p.activeChapterId=c.id;
 const valid=q=>E.currentOcrEvidence(q.pages[0],q.pages[0].regions[0],q.settings);
 const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await b.arrayBuffer()))).join(",");
 await persistProject(p);
 let q=await loadProjectById(p.id);
 check(valid(q)?.sourceSha256===ev.sourceSha256,"workspace actual IDB readback");
 check(await hash(q.pages[0].imageBlob)===await hash(page.imageBlob)&&await hash(q.pages[0].cleanBlob)===await hash(page.cleanBlob),"exact PNG bytes");
 q.pages[0].regions[0].text="edited translation";await persistProject(q);
 q=await loadProjectById(p.id);
 check(valid(q)&&q.pages[0].regions[0].text==="edited translation","translation-only persistence");
 const archive=await exportWorkspaceProject(q),round=await importWorkspaceProject(archive);
 check(valid(round)&&round.pages[0].regions[0].source==="ABC","actual ZIP native canvas decode");
 q.pages[0].regions[0].source="manual source";await persistProject(q);q=await loadProjectById(p.id);
 check(!valid(q)&&!q.pages[0].regions[0].ocrEvidence&&q.pages[0].regions[0].source==="manual source","source edit strips evidence");
 await restore();const legacy=createState();Object.assign(legacy.settings,cfg);legacy.pages=[page];
 await persist(legacy);const saved=await restore();
 check(valid(saved)&&saved.pages[0].regions[0].source==="ABC","actual legacy IDB");
 saved.pages[0].imageBlob=await png("#abcdef");await persist(saved);
 const changed=await restore();
 check(!valid(changed)&&!changed.pages[0].regions[0].ocrEvidence,"replacement PNG strips old evidence");
 document.querySelector("#verdict").textContent="PASS";
}catch(e){document.querySelector("#verdict").textContent="FAIL "+e.stack}
</script></body>`;
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,"http://localhost").pathname;
  res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'");
  if(path==="/fixture-jszip.js")return res.writeHead(200,{"Content-Type":"text/javascript"}).end(zipAsset);
  if(path==="/fixture")return res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(fixture);
  if(!/^\/(?:index\.html|src\/[\w.-]+\.(?:js|css))$/.test(path))return res.writeHead(404).end();
  try {
    const rel=path.slice(1);
    const content=await readFile(new URL(rel,mount));
    res.writeHead(200,{"Content-Type":path.endsWith(".js")?"text/javascript":path.endsWith(".css")?"text/css":"text/html; charset=utf-8"}).end(content);
  }catch{res.writeHead(404).end();}
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const profile = await mkdtemp(join(tmpdir(), "mt-guides-"));
const browser = spawn(process.env.CHROME_BIN || "chromium", [
  "--headless", "--disable-dev-shm-usage", "--disable-background-networking",
  "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ...(process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
  `--user-data-dir=${profile}`, "--remote-debugging-pipe", "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });

let id = 0, incoming = "", transportError;
const pending = new Map();
function failPending(err) {
  transportError ??= err;
  for (const request of pending.values()) request.reject(transportError);
}
browser.on("error", failPending);
browser.on("exit", () => failPending(new Error("Chromium exited")));
browser.stdio[3].on("error", failPending);
browser.stdio[4].on("error", failPending);
browser.stdio[4].setEncoding("utf8");
browser.stdio[4].on("data", chunk => {
  incoming += chunk;
  for (let end; (end = incoming.indexOf("\0")) !== -1;) {
    const raw = incoming.slice(0, end);
    incoming = incoming.slice(end + 1);
    try {
      const {id, error, result} = JSON.parse(raw);
      const request = pending.get(id);
      if (error) request?.reject(new Error(error.message));
      else request?.resolve(result);
    } catch (err) { failPending(err); }
  }
});
function cdp(method, params = {}, sessionId) {
  if (transportError) return Promise.reject(transportError);
  const requestId = ++id;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => settle(reject, new Error(method + " timed out")), 5000);
    function settle(callback, value) {
      clearTimeout(timer);
      pending.delete(requestId);
      callback(value);
    }
    pending.set(requestId, {
      resolve: value => settle(resolve, value),
      reject: error => settle(reject, error),
    });
    browser.stdio[3].write(JSON.stringify({id: requestId, method, params, sessionId}) + "\0");
  });
}
try {
  const {targetInfos} = await cdp("Target.getTargets");
  const {targetId} = targetInfos.find(x => x.type === "page");
  const {sessionId} = await cdp("Target.attachToTarget", {targetId, flatten: true});
  await cdp("Emulation.setDeviceMetricsOverride",{width:1280,height:820,deviceScaleFactor:1,mobile:false},sessionId);
  await cdp("Page.navigate",{url:`http://127.0.0.1:${server.address().port}/fixture`},sessionId);
  let verdict;
  for(let i=0;i<240;i++){
    const r=await cdp("Runtime.evaluate",{expression:'document.querySelector("#verdict")?.textContent',returnByValue:true},sessionId);
    verdict=r.result.value;
    if(verdict&&verdict!=="WAIT")break;
    await wait(50);
  }
  assert.equal(verdict,"PASS");
  console.log("Native Chromium synthetic OCR provenance IndexedDB/ZIP PASS (8 controls, no model calls)");
}finally{
 browser.kill();
 server.closeAllConnections();
 await new Promise(r=>server.close(r));
 await wait(150);
 await rm(profile,{recursive:true,force:true,maxRetries:3});
}