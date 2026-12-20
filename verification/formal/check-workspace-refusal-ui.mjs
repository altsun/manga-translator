// Actual editor entry points with synthetic storage and a transport that never sends.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createReaderProject, assertUniqueWorkspacePageIds } from "../../src/workspace-model.js";
import { parseTransferLaunchHash, redeemTransfer } from "../../src/transfer-client.js";

const main=readFileSync(new URL("../../src/main.js",import.meta.url),"utf8");
function slice(source,begin,end){
 const a=source.indexOf(begin), b=source.indexOf(end,a);
 assert.ok(a>=0&&b>a,begin);return source.slice(a,b);
}
const dupCode="workspace-duplicate-page-id";
const duplicate=Object.assign(Error("fixture metadata"),{code:dupCode});
const noop=()=>{};
function node(){
 let label="", children=[];
 return {
  classList:{add:noop,remove:noop,toggle:noop},
  removeAttribute:noop,replaceChildren:noop,
  append(...items){for(const v of items)if(typeof v==="object"){v.isConnected=true;children.push(v);}},
  get lastChild(){return children.at(-1);},
  get textContent(){return label;},
  set textContent(s){label=s;for(const v of children) v.isConnected=false;children=[];},
  addEventListener(name,fn){assert.equal(name,"click");this.click=fn;},
 };
}
function elNames(names){return Object.fromEntries(names.split(" ").map(n=>[n,node()]));}
function emptyProject(id){return {id,settings:{},display:{},pages:[],chapters:[]};}

async function startup(source, restore){
 const blank=emptyProject("blank"),good=emptyProject("saved-good");
 let pointer=restore==="bad"?"saved-ambiguous":"saved-good";
 const writes=[],messages=[];
 const ctx={
  state:blank,resultRaf:null,selectedId:null,projectDirty:false,
  document:{documentElement:{dataset:{}}},
  els:elNames("pagesList regionList fields overlay resultRegions pageImg pageInfo projectName threshold thresholdVal ocrLang transDir ocrModeRegion webgpuToggle showBoxes"),
  persistSoon:{cancel:noop},persistOnly:{cancel:noop},projectRealPages:()=>[],
  restoreWorkspace:async()=>{if(restore==="bad")throw duplicate;return good;},
  setLastProjectId:async id=>{writes.push(id);pointer=id;},
  renderPages:async()=>{},renderActive:async()=>{},
  normalizeStoredStyle:x=>x,APP_DEFAULT_STYLE_SIZE:24,
  normalizeTranslationProfile:()=>({}),normalizeGlossaryEntries:()=>[],
  setStatus:msg=>messages.push(msg),handleTransferHash:noop,console:{warn:noop},
 };
 for(const k of ["applyTheme","wire","restoreGeminiCooldown","setInterval","updateGeminiUsageUI","loadAppFonts",
  "settlePendingTm","closeDrawers","clearResultRaster","enforceTranslationFontPolicy","revalidateProject",
  "setAutoFontSetting","autoFontEnabled","renderChaptersUI","renderGlobalFields","initTransUI",
  "initGeminiLimitsUI","applyCompareUI","applyEnginePref","applyToolsPos","resetHistory","refreshIcons","bootDone"]){
  ctx[k]=noop;
 }
 runInNewContext(slice(source,"async function activateProject(","async function changeChapter(")+
  slice(source,"function isWorkspaceIdentityConflict(","function showTransferDestinationRecovery(")+
  slice(source,"async function boot()","boot();"),ctx);
 await ctx.boot();
 return {pointer,writes,messages,view:ctx.state.id};
}
function checkStartup(result){
 assert.deepEqual([result.pointer,result.writes,result.view],["saved-ambiguous",[],"blank"],
  "refused restore must not replace the last-project pointer");
 assert.match(result.messages.at(-1),/mã trang bị trùng.*Thư viện/);
}
checkStartup(await startup(main,"bad"));
const validStartup=await startup(main,"good");
assert.deepEqual([validStartup.pointer,validStartup.writes,validStartup.view],
 ["saved-good",["saved-good"],"saved-good"]);
const suppressRemoved=main.replace("if (rememberSelection) setLastProjectId","setLastProjectId");
assert.notEqual(suppressRemoved,main);
const regressedStartup=await startup(suppressRemoved,"bad");
assert.deepEqual([regressedStartup.pointer,regressedStartup.writes],["blank",["blank"]]);
assert.throws(()=>checkStartup(regressedStartup),/must not replace/);

const fakeOrigin="https://reader.example";
const launch="a".repeat(43), syntheticSession="b".repeat(43);
const expectedId="manga-reader:https://reader.example:manga-fixture:vi";
const validManifest={token:syntheticSession,readerUrl:fakeOrigin,manga:{slug:"manga-fixture",title:"Fixture"},
 language:"vi",chapters:[{id:"c1",pageCount:2}]};
function transfer(source,{ local="bad", remote="valid" }={}){
 const log=[];
 let release, suspend=null;
 const inputHash=remote==="malformed"?"#readerTransfer=invalid":
  "#readerTransfer="+launch+"&reader="+encodeURIComponent(fakeOrigin);
 const ctx={
  els:elNames("transferTitle transferSummary transferStatus transferChapterList transferTools transferModal transferImport transferClose"),
  busy:false,location:{hash:inputHash,pathname:"/",search:""},
  document:{createElement:node}, alert:()=>{throw Error("unexpected alert");},
  parseTransferLaunchHash,createReaderProject,readerChapterState:()=>({key:"new"}),
  window:{history:{replaceState(_s,_t,path){assert.equal(path,"/");log.push("scrub");ctx.location.hash="";}}},
  async redeemTransfer(origin,code){
   return redeemTransfer(origin,code,{fetch:async(url,init)=>{
    assert.equal(url,fakeOrigin+"/api/transfer/redeem");
    assert.equal(init.method,"POST");
    assert.equal(init.credentials,"omit");
    assert.deepEqual(JSON.parse(init.body),{code:launch});
    log.push("redeem");
    return remote==="expired"?new Response('{"error":"fixture expired"}',{status:410}):
      new Response(JSON.stringify(validManifest));
   }});
  },
  async loadProjectById(id){
   assert.equal(id,expectedId);
   log.push("lookup");
   if(suspend){const p=suspend;suspend=null;await p;}
   if(local==="bad") assertUniqueWorkspacePageIds([{pages:[{id:"a"}]},{pages:[{id:"a"}]}]);
   if(local==="io") throw Error("fixture storage unavailable");
   return local==="absent"?null:emptyProject(expectedId);
  },
  activateProject:async(p)=>{assert.equal(p.id,expectedId);log.push("activate");},
 };
 runInNewContext(slice(source,"let transferManifest = null;","async function startTransferImport()"),ctx);
 ctx.renderTransferPicker=()=>{log.push("picker");};
 return {
  ctx,log, run:()=>ctx.handleTransferHash(), local:v=>{local=v;},
  waitNext(){suspend=new Promise(r=>{release=r;});}, go:()=>release(),
  ready:()=>runInNewContext("Boolean(transferManifest && transferProject)",ctx),
  activeManifest:()=>runInNewContext("transferManifest",ctx),
  control:()=>ctx.els.transferStatus.lastChild,
 };
}
async function assertBlocked(t){
 await t.run();
 assert.deepEqual(t.log,["scrub","redeem","lookup"],"local refusal follows one redemption but no activation");
 assert.equal(t.ready(),false);
 assert.equal(t.activeManifest(),null,"blocked session must not start chapter import");
 assert.match(t.ctx.els.transferSummary.textContent,/Liên kết đã xác minh.*mã trang bị trùng/);
 const button=t.control();
 assert.ok(button?.isConnected,"local refusal must offer a retry");
 return button;
}
const blocked=transfer(main);
const first=await assertBlocked(blocked);
blocked.waitNext();
const pending=first.click();
await first.click(); // one outstanding lookup only
assert.deepEqual(blocked.log,["scrub","redeem","lookup","lookup"]);
blocked.go();
await pending;
assert.equal(first.isConnected,false);
assert.equal(blocked.ready(),false);
const second=blocked.control();
assert.ok(second?.isConnected);
blocked.local("valid");
await second.click();
assert.deepEqual(blocked.log,["scrub","redeem","lookup","lookup","lookup","picker","activate"]);
assert.equal(blocked.ready(),true);
assert.equal(blocked.activeManifest()?.token,syntheticSession);
assert.equal(second.isConnected,false);

const direct=transfer(main,{local:"valid"});
await direct.run();
assert.deepEqual(direct.log,["scrub","redeem","lookup","picker","activate"]);
const fresh=transfer(main,{local:"absent"});
await fresh.run();
assert.deepEqual(fresh.log,["scrub","redeem","lookup","picker"]);
assert.equal(fresh.ready(),true);

const closed=transfer(main);
const abandoned=await assertBlocked(closed);
closed.waitNext();
const outstanding=abandoned.click();
closed.ctx.closeTransferModal();
closed.local("valid");
closed.go();await outstanding;
await abandoned.click();
assert.deepEqual(closed.log,["scrub","redeem","lookup","lookup"]);
assert.equal(closed.activeManifest(),null);
assert.equal(abandoned.isConnected,false);

const expired=transfer(main,{remote:"expired"});
await expired.run();
assert.deepEqual(expired.log,["scrub","redeem"]);
assert.match(expired.ctx.els.transferSummary.textContent,/hết hạn/);
assert.equal(expired.control(),undefined);

const malformed=transfer(main,{remote:"malformed"});
await malformed.run();
assert.deepEqual(malformed.log,["scrub"]);
assert.equal(malformed.activeManifest(),null);
assert.equal(malformed.control(),undefined);

const localIo=transfer(main,{local:"io"});
await localIo.run();
assert.deepEqual(localIo.log,["scrub","redeem","lookup"]);
assert.match(localIo.ctx.els.transferSummary.textContent,/chưa đọc được dữ liệu/);
assert.doesNotMatch(localIo.ctx.els.transferSummary.textContent,/hết hạn|mã trang bị trùng/);

const broadCatch=main.replace(
 "if (generation === transferGeneration) showTransferDestinationRecovery(manifest, generation, err);",
 "throw err;");
assert.notEqual(broadCatch,main);
const noRecovery=transfer(broadCatch);
await assert.rejects(assertBlocked(noRecovery),/Liên kết đã xác minh/);
assert.match(noRecovery.ctx.els.transferSummary.textContent,/hết hạn/);

const staleGuard="if (generation !== transferGeneration) return;\n  const { project, existing } = prepared;";
assert.ok(main.includes(staleGuard));
const stale=transfer(main.replace(staleGuard,"const { project, existing } = prepared;"));
const staleButton=await assertBlocked(stale);
stale.waitNext();const staleOp=staleButton.click();stale.ctx.closeTransferModal();
stale.local("valid");stale.go();await staleOp;
assert.deepEqual(stale.log,["scrub","redeem","lookup","lookup","picker","activate"]);
assert.equal(stale.ready(),true);
console.log("PASS actual startup and transfer entries: saved-pointer preservation, transport-vs-local error distinction, single-flight same-destination retry, closed modal and 3 targeted regressions.");
