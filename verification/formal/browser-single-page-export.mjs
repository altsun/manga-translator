import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
const mount = new URL("../../", import.meta.url);
const before=process.env.MT_BEFORE === "1";
const zipAsset=await readFile(new URL("node_modules/jszip/dist/jszip.min.js",mount));
const fixture = `<body style="margin:0"><output id="verdict" hidden>WAIT</output><script src="/fixture-jszip.js"></script><script type="module">
import {makeProject, makeChapter} from "/src/workspace-model.js";
import {persistProject,restoreWorkspace,importWorkspaceProject} from "/src/workspace.js";
import {makeRegion} from "/src/regions.js";
const check=(x,msg)=>{if(!x)throw Error(msg)};
const until=async f=>{for(let i=0;i<160;i++){if(await f())return;await new Promise(r=>setTimeout(r,50));}throw Error("timeout")};
try{
 const png=async color=>{const c=document.createElement("canvas");c.width=320;c.height=400;const ctx=c.getContext("2d");ctx.fillStyle=color;ctx.fillRect(0,0,320,400);return new Promise(r=>c.toBlob(r));};
 const a=makeChapter({id:"a",title:"Chapter 1",number:1});
 const b=makeChapter({id:"b",title:"Chapter 2",number:2});
 const region=makeRegion({cls:"manual",box:{x:20,y:20,w:100,h:50},source:"OCR",text:"Translation"});
 a.pages=[{id:"other",name:"OTHER.png",width:320,height:400,imageBlob:await png("#ff0000"),regions:[]}];
 b.pages=[{id:"selected",name:"Selected.png",width:320,height:400,imageBlob:await png("#ffffff"),cleanBlob:await png("#eeeeee"),regions:[region],brushMask:{strokes:[{size:5,pts:[[15,15]]}]},cleanupReviewRecoveryOmitted:true}];
 b.activePageId="selected";
 const p=makeProject({name:"Synthetic",chapters:[a,b]});p.activeChapterId="b";p.activeId="selected";p.tm=[{source:"OTHER_PRIVATE"}];
 await persistProject(p);
 const frame=document.createElement("iframe");frame.style="width:100vw;height:98vh;border:0";frame.src="/index.html";document.body.append(frame);
 const get=q=>frame.contentDocument?.querySelector(q);
 await until(()=>get("#resultCanvas")?.width===320 && get("#resultRegions .box"));
 get("#btnMenu").click();await until(()=>!get("#topMenu").classList.contains("hidden"));
 if(!${before}){
   const win=frame.contentWindow;let captured;
   const urls=new Map(); const create=win.URL.createObjectURL.bind(win.URL); win.URL.createObjectURL=blob=>{const url=create(blob);urls.set(url,blob);return url;}; win.HTMLAnchorElement.prototype.click=function(){if(this.download?.endsWith(".mtproj"))captured=urls.get(this.href);};
   const beforeStored=await restoreWorkspace();
   get("#btnExportPageProject").click();
   await until(()=>captured);
   const restored=await importWorkspaceProject(await captured,undefined,{forLocalStorage:true});
   check(restored.id!==p.id,"new workspace identity");
   check(restored.chapters.length===1&&restored.chapters[0].id==="b"&&restored.pages.length===1&&restored.pages[0].id==="selected","exact selected identity");
   const q=restored.pages[0];
   check(q.regions[0].source==="OCR"&&q.regions[0].text==="Translation"&&q.brushMask.strokes.length===1&&q.cleanupReviewRecoveryOmitted===true,"selected payload");
   const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))).join(",");
   check(await hash(q.imageBlob)===await hash(b.pages[0].imageBlob)&&await hash(q.cleanBlob)===await hash(b.pages[0].cleanBlob),"exact raster bytes");
   check(restored.tm.length===0,"no unrelated TM");
   const afterStored=await restoreWorkspace();
   check(afterStored.id===beforeStored.id&&afterStored.chapters.length===2&&afterStored.activeId===beforeStored.activeId,"no storage mutation");
   // Reopen menu after export click; screenshot shows the new affordance.
   if(get("#topMenu").classList.contains("hidden"))get("#btnMenu").click();
 }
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
    let content=before&&["index.html","src/main.js","src/save-indicator.js"].includes(rel)
      ?execFileSync("git",["show",(process.env.MT_BEFORE_SHA || "2d2583e968f1d56c25520955a4064668c1d431e8")+":"+rel],{cwd:new URL(".",mount)}) : await readFile(new URL(rel,mount));
    if(rel==="index.html")content=String(content).replace("</head>",'<script src="/fixture-jszip.js"></script></head>');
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
  if(process.env.MT_SCREENSHOT){
    const shot=await cdp("Page.captureScreenshot",{format:"png"},sessionId);
    await writeFile(process.env.MT_SCREENSHOT,Buffer.from(shot.data,"base64"));
  }
  console.log("Native Chromium synthetic workspace single-page export PASS ("+(before?"before menu":"after archive/reimport/no storage mutation")+")");
}finally{
 browser.kill();
 server.closeAllConnections();
 await new Promise(r=>server.close(r));
 await wait(150);
 await rm(profile,{recursive:true,force:true,maxRetries:3});
}