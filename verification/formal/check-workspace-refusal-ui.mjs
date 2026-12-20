// Actual editor entry points with synthetic storage and a transport that never sends.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createReaderProject, assertUniqueWorkspacePageIds } from "../../src/workspace-model.js";
import { parseTransferLaunchHash, redeemTransfer } from "../../src/transfer-client.js";
import { createProjectOpenGate, prepareSavedProject } from "../../src/project-open.js";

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
  addEventListener(name,fn){assert.ok(["click","input"].includes(name));this[name]=fn;},
 };
}
function elNames(names){return Object.fromEntries(names.split(" ").map(n=>[n,node()]));}
function emptyProject(id){return {id,settings:{},display:{},pages:[],chapters:[]};}

async function startup(source, restore, edit="none"){
 const blank=emptyProject("blank"),good=emptyProject("saved-good");
 let pointer=restore==="bad"?"saved-ambiguous":"saved-good";
 const writes=[],messages=[],handoff=[];
 const gate=createProjectOpenGate();
 let listCalls=0,finishList;
 const listing=new Promise(resolve=>{finishList=resolve;});
 function debounce(fn){
  let pending=false;
  const deferred=()=>{pending=true;};
  deferred.cancel=()=>{pending=false;};
  deferred.flush=async()=>{if(pending){pending=false;await fn();}};
  return deferred;
 }
 const ctx={
  state:blank,resultRaf:null,selectedId:null,projectDirty:false,geminiModelsLoaded:false,debounce,structuredClone,
  projectOpen:gate,prepareSavedProject,commitSoon:noop,reportAutosaveError:x=>{throw x;},
  bootReady:Promise.resolve(), busy:false, drag:null, currentStroke:null, drawStart:null,
  document:{documentElement:{dataset:{}},body:{inert:false}},
  applyGlossaryImpact:noop,renderGlossary:noop,setBusy:noop,
  importWorkspaceProject:async () => ({...emptyProject("backup"),settings:{style:{}}}),
  els:elNames("pagesList regionList fields overlay resultRegions pageImg pageInfo projectName threshold thresholdVal ocrLang transDir ocrModeRegion webgpuToggle showBoxes transProvider geminiModel geminiKey"),
  persistSoon:{cancel:noop},persistOnly:{cancel:noop},projectRealPages:()=>[],
  restoreWorkspace:async()=>{if(restore==="bad")throw duplicate;return good;},
  setLastProjectId:async id=>{writes.push(["selection",id]);pointer=id;},
  persistWorkspaceProject:async project=>{
   handoff.push([project.id,JSON.stringify(project.glossary??[]),
    JSON.stringify(project.tm??[]),JSON.stringify(project.styles??[])]);
   if(project.id==="backup") throw Error("fixture-stop-before-backup-publication");
   writes.push(["save",project.id]);pointer=project.id;
  },
  localStorage:{getItem:key=>{assert.equal(key,"mt-gemini-key");return "synthetic-key";}},
  listGeminiModels:key=>{assert.equal(key,"synthetic-key");listCalls++;return listing;},
  escapeHtml:x=>x,pickDefaultGeminiModel:models=>models[0].id,
  applySuggestedLimits:noop,updateTransProviderUI:noop,updateGeminiUsageUI:noop,
  renderPages:async()=>{},renderActive:async()=>{},
  normalizeStoredStyle:x=>x,APP_DEFAULT_STYLE_SIZE:24,
  normalizeTranslationProfile:()=>({}),normalizeGlossaryEntries:()=>[],
  setStatus:msg=>messages.push(msg),handleTransferHash:noop,console:{warn:noop,error:noop},
 };
 for(const k of ["applyTheme","wire","restoreGeminiCooldown","setInterval","updateGeminiUsageUI","loadAppFonts",
  "settlePendingTm","closeDrawers","clearResultRaster","enforceTranslationFontPolicy","revalidateProject",
  "setAutoFontSetting","autoFontEnabled","renderChaptersUI","renderGlobalFields",
  "initGeminiLimitsUI","applyCompareUI","applyEnginePref","applyToolsPos","resetHistory","refreshIcons","bootDone"]){
  ctx[k]=noop;
 }
 runInNewContext([
  slice(source,"let refusedRestoreDraft = null;","async function persistProject("),
  slice(source,"async function persistProject(","let selectedId ="),
  slice(source,"async function activateProject(","async function changeChapter("),
 ].join("\n")+
  slice(source,"function isWorkspaceIdentityConflict(","function showTransferDestinationRecovery(")+
  slice(source,"function initTransUI()","function parseDuration(")+
  slice(source,"async function refreshGeminiModels()","const APP_DEFAULT_STYLE_SIZE")+
  slice(source,"async function schedulePersist()","/* ---------------- Page rendering")+
  slice(source,"async function saveProject()","async function newProject()")+
  slice(source,"function importGlossaryText(","function persistJinaKey(")+
  slice(source,"async function loadProjectFile(","/* ---------------- UI wiring")+
  slice(source,`  els.projectName.addEventListener("input"`,`  els.transDir.addEventListener`)+
  slice(source,"async function boot()","boot();"),ctx);
 await ctx.boot();
 assert.equal(listCalls,1,"a saved key started the real asynchronous model refresh");
 finishList([{id:"fixture-model",label:"Fixture model"}]);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(ctx.state.settings.geminiModel,"fixture-model","the fixture response reached model refresh");
 await runInNewContext("persistSoon.flush()",ctx);
 if(edit==="name"){
  ctx.els.projectName.value="Tên do người dùng chọn";
  ctx.els.projectName.input();
  await runInNewContext("persistSoon.flush()",ctx);
  // Once saved, even clearing the name is a deliberate edit, not recovery startup.
  ctx.els.projectName.value="";
  ctx.els.projectName.input();
  await runInNewContext("persistSoon.flush()",ctx);
 }
 if(edit==="save")await ctx.saveProject();
 if(edit==="glossary" || edit==="tm" || edit==="styles"){
  assert.equal(writes.length,0,"startup settings did not save the recovery draft");
  if(edit==="glossary"){
   // Real user action, with persistence deferred until the preceding
   // application gate settles. The upcoming handoff must save independently.
   assert.equal(gate.begin(),true);
   gate.seal();
   assert.equal(ctx.importGlossaryText("fixture term -> fixture translation"),1);
   assert.deepEqual(gate.finish(),["save"]);
  }else{
   ctx.state[edit]=[{id:"fixture-authored"}];
  }
  assert.deepEqual(handoff,[],"no prior user autosave completed");
  await ctx.loadProjectFile(new Blob());
  assert.match(messages.at(-1),/fixture-stop-before-backup-publication/);
 }
 return {pointer,writes,messages,handoff,view:ctx.state.id};
}
function checkStartup(result){
 assert.deepEqual([result.pointer,result.writes,result.view],["saved-ambiguous",[],"blank"],
  "refused restore must not replace the last-project pointer");
 assert.match(result.messages.at(-1),/mã trang bị trùng.*Thư viện/);
}
checkStartup(await startup(main,"bad"));
const validStartup=await startup(main,"good");
assert.deepEqual([validStartup.pointer,validStartup.writes,validStartup.view],
 ["saved-good",[["selection","saved-good"],["save","saved-good"]],"saved-good"]);
const suppressRemoved=main.replace("if (rememberSelection) setLastProjectId","setLastProjectId");
assert.notEqual(suppressRemoved,main);
const regressedStartup=await startup(suppressRemoved,"bad");
assert.deepEqual([regressedStartup.pointer,regressedStartup.writes],["blank",[["selection","blank"]]]);
assert.throws(()=>checkStartup(regressedStartup),/must not replace/);
const noDraftGuard=main.replace("!explicit && !hasAuthoredWorkspaceContent(project)", "false");
assert.notEqual(noDraftGuard,main);
const autoRegression=await startup(noDraftGuard,"bad");
assert.deepEqual([autoRegression.pointer,autoRegression.writes],["blank",[["save","blank"]]],
 "old deferred refresh would persist the blank and overwrite LAST_PROJECT");
assert.throws(()=>checkStartup(autoRegression),/must not replace/);
const namedRecovery=await startup(main,"bad","name");
assert.deepEqual(namedRecovery.writes,[["save","blank"],["save","blank"]]);
const explicitRecovery=await startup(main,"bad","save");
assert.deepEqual(explicitRecovery.writes,[["save","blank"]]);
function checkAuthoredHandoff(outcome, key){
 assert.deepEqual(outcome.handoff.map(row=>row[0]),["blank","backup"],
  "authored recovery content must checkpoint before candidate backup storage");
 const row=outcome.handoff[0];
 const expected=key==="glossary"
  ? [{src:"fixture term",dst:"fixture translation",note:"",enforcement:"soft"}]
  : [{id:"fixture-authored"}];
 assert.deepEqual(JSON.parse(row[["glossary","tm","styles"].indexOf(key)+1]),expected);
 assert.equal(outcome.view,"blank","quota sentinel never publishes the candidate");
}
for(const key of ["glossary","tm","styles"])checkAuthoredHandoff(await startup(main,"bad",key),key);
const forgetAuthored=main.replace(
 '[project.glossary, project.tm, project.styles, project.palette, project.profileHistory]',
 '[]');
assert.notEqual(forgetAuthored,main);
const dropped=await startup(forgetAuthored,"bad","glossary");
assert.deepEqual(dropped.handoff.map(row=>row[0]),["backup"]);
assert.throws(()=>checkAuthoredHandoff(dropped,"glossary"),/must checkpoint/);

const fakeOrigin="https://reader.example";
const launch="a".repeat(43), syntheticSession="b".repeat(43);
const expectedId="manga-reader:https://reader.example:manga-fixture:vi";
const validManifest={token:syntheticSession,readerUrl:fakeOrigin,manga:{slug:"manga-fixture",title:"Fixture"},
 language:"vi",chapters:[{id:"c1",pageCount:2}]};
const T0=1_800_000_000_000;
function transfer(source,{ local="bad", remote="valid", hard=T0+120, idle=T0+60 }={}){
 let time=T0;
 const log=[];
 let release, suspend=null;
 const inputHash=remote==="malformed"?"#readerTransfer=invalid":
  "#readerTransfer="+launch+"&reader="+encodeURIComponent(fakeOrigin);
 const ctx={
  els:elNames("transferTitle transferSummary transferStatus transferChapterList transferTools transferModal transferImport transferClose projectName"),
  busy:false,location:{hash:inputHash,pathname:"/",search:""},Date:{now:()=>time},
  state:emptyProject("unrelated"), setBusy:noop, setStatus:noop,
  persistProject:async()=>{log.push("persist");throw Error("fixture-stop-before-real-write");},
  console:{error:noop},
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
      new Response(JSON.stringify({...validManifest,expiresAt:hard,idleExpiresAt:idle}));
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
 runInNewContext(slice(source,"let transferManifest = null;","async function schedulePersist()"),ctx);
 ctx.renderTransferPicker=()=>{log.push("picker");};
 return {
  ctx,log, run:()=>ctx.handleTransferHash(), local:v=>{local=v;}, time:v=>{time=v;},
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
 assert.equal(t.control(),undefined,"refused transfer is terminal: no retry closure");
 assert.match(t.ctx.els.transferStatus.textContent,/lưu hoặc xuất.*liên kết mới/);
}
const blocked=transfer(main);
const dirty=blocked.ctx.state;
dirty.name="Unsaved fixture edit";
await assertBlocked(blocked);
blocked.local("valid");
await blocked.run(); // fragment already scrubbed; no implicit retry
await blocked.ctx.startTransferImport(); // disabled/no stored session
assert.deepEqual(blocked.log,["scrub","redeem","lookup"]);
assert.equal(blocked.ctx.state,dirty);
assert.equal(blocked.ctx.state.name,"Unsaved fixture edit");
const direct=transfer(main,{local:"valid"});
await direct.run();
assert.deepEqual(direct.log,["scrub","redeem","lookup","picker","activate"]);
const fresh=transfer(main,{local:"absent"});
await fresh.run();
assert.deepEqual(fresh.log,["scrub","redeem","lookup","picker"]);
assert.equal(fresh.ready(),true);

// A fresh link after another tab removed the project is also blocked if
// this editor still owns the stale object with the deterministic ID.
const staleInstance=transfer(main,{local:"absent"});
const oldProject=emptyProject(expectedId);
staleInstance.ctx.state=oldProject;
await staleInstance.run();
assert.deepEqual(staleInstance.log,["scrub","redeem","lookup"]);
assert.match(staleInstance.ctx.els.transferSummary.textContent,/bản project cũ/);
assert.equal(staleInstance.ready(),false);
await staleInstance.ctx.startTransferImport();
assert.equal(staleInstance.ctx.state,oldProject);
assert.deepEqual(staleInstance.log,["scrub","redeem","lookup"]);
const staleWhileOpen=transfer(main,{local:"absent"});
await staleWhileOpen.run();
staleWhileOpen.ctx.state=oldProject;
await staleWhileOpen.ctx.startTransferImport();
assert.deepEqual(staleWhileOpen.log,["scrub","redeem","lookup","picker"]);
assert.equal(staleWhileOpen.ready(),false);

const closed=transfer(main,{local:"bad"});
closed.waitNext();const outstanding=closed.run();
await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(closed.log,["scrub","redeem","lookup"]);
closed.ctx.closeTransferModal();
closed.local("valid");closed.go();await outstanding;
assert.deepEqual(closed.log,["scrub","redeem","lookup"]);
assert.equal(closed.activeManifest(),null);
assert.equal(closed.control(),undefined);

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
 "showTransferDestinationRecovery(err);",
 "throw err;");
assert.notEqual(broadCatch,main);
const noRecovery=transfer(broadCatch);
await assert.rejects(assertBlocked(noRecovery),/Liên kết đã xác minh/);
assert.match(noRecovery.ctx.els.transferSummary.textContent,/hết hạn/);

const staleGuard="if (generation !== transferGeneration) return;\n  if (transferDeadlinePassed(manifest)) { expireTransferPicker(); return; }\n  const { project, existing } = prepared;";
assert.ok(main.includes(staleGuard));
const stale=transfer(main.replace(staleGuard,"const { project, existing } = prepared;"));
stale.waitNext();const staleOp=stale.run();
await new Promise(resolve=>setImmediate(resolve));
stale.ctx.closeTransferModal();
stale.local("valid");stale.go();await staleOp;
assert.deepEqual(stale.log,["scrub","redeem","lookup","picker","activate"]);
assert.equal(stale.ready(),true);
const removeFirstLook=main.replace(
 'if (isStaleOpenTransferDestination(project, existing)) {',
 'if (false) {');
assert.notEqual(removeFirstLook,main);
const stalePicker=transfer(removeFirstLook,{local:"absent"});
stalePicker.ctx.state=oldProject;
await stalePicker.run();
assert.deepEqual(stalePicker.log,["scrub","redeem","lookup","picker"]);
assert.equal(stalePicker.ready(),true);
// Deadline oracle: fixed epoch-ms timestamps only, no sleep/network. For a
// known positive safe integer, equality is already expired; 0 is the legacy
// unknown marker, not a fabricated wall-clock deadline.
const numeric=[[-1,false],[0,false],[NaN,false],[Infinity,false],[T0-1,true],[T0,true],[T0+1,false]];
for(const [hard,hExpired] of numeric)for(const [idle,iExpired] of numeric){
 const t=transfer(main,{hard,idle});
 t.ctx.deadlineFixture={expiresAt:hard,idleExpiresAt:idle};
 assert.equal(runInNewContext("transferDeadlinePassed(deadlineFixture)",t.ctx),hExpired||iExpired);
 assert.equal(runInNewContext("transferDeadlinePassed(deadlineFixture,false)",t.ctx),hExpired);
}
function requireExpired(t,trace){
 assert.deepEqual(t.log,trace,"known-expired transfer must stop before stale picker or write");
 assert.equal(t.ready(),false);
 assert.equal(t.control(),undefined);
 assert.match(t.ctx.els.transferTitle.textContent,/hết hạn/);
}
for(const which of ["hard","idle"]){
 const deadline=T0+40;
 const limits=which==="hard"?{hard:deadline,idle:T0+100}:{hard:T0+100,idle:deadline};
 const initial=transfer(main,{...limits,local:"valid"});
 initial.time(deadline);
 await initial.run();
 requireExpired(initial,["scrub","redeem"]);
 for(const outcome of ["valid","bad"]){
  const during=transfer(main,{...limits,local:outcome});
  during.time(deadline-1);
  during.waitNext();const flight=during.run();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(during.log,["scrub","redeem","lookup"]);
  during.time(deadline);during.go();await flight;
  requireExpired(during,["scrub","redeem","lookup"]);
 }
 const positive=transfer(main,{...limits,local:"valid"});
 positive.time(deadline-1);await positive.run();
 assert.deepEqual(positive.log,["scrub","redeem","lookup","picker","activate"]);
 assert.equal(positive.ready(),true);
 const picker=transfer(main,{...limits,local:"absent"});
 await picker.run();
 picker.time(deadline);
 await picker.ctx.startTransferImport();
 requireExpired(picker,["scrub","redeem","lookup","picker"]);
}
// A contacted server may already have renewed the idle deadline. Starting
// another local attempt must still honor hard expiry, but cannot infer that
// the server's current idle deadline equals the older manifest value.
const contacted=transfer(main,{hard:T0+100,idle:T0+40,local:"valid"});
contacted.ctx.persistProject=async()=>{contacted.log.push("persist");};
contacted.ctx.importReaderChapters=async()=>{contacted.log.push("server-attempt");return [{status:"partial"}];};
contacted.ctx.renderChaptersUI=()=>{};contacted.ctx.renderActive=async()=>{};contacted.ctx.renderPages=()=>{};
contacted.ctx.createPageFromBlob=()=>{};contacted.ctx.state=emptyProject(expectedId);
await contacted.run();
await contacted.ctx.startTransferImport();
assert.equal(contacted.log.filter(x=>x==="server-attempt").length,1);
contacted.time(T0+40);
await contacted.ctx.startTransferImport();
assert.equal(contacted.log.filter(x=>x==="server-attempt").length,2);
contacted.time(T0+100);
await contacted.ctx.startTransferImport();
assert.equal(contacted.log.filter(x=>x==="server-attempt").length,2);
assert.equal(contacted.ready(),false);
const legacy=transfer(main,{hard:0,idle:0,local:"valid"});
legacy.time(T0+1000);await legacy.run();
assert.deepEqual(legacy.log,["scrub","redeem","lookup","picker","activate"]);
const ignoreDeadline=main.replace("  const now = Date.now();\n  // Reader emits epoch milliseconds;","  return false;\n  const now = Date.now();\n  // Reader emits epoch milliseconds;");
assert.notEqual(ignoreDeadline,main);
const oldExpiry=transfer(ignoreDeadline,{hard:T0+10,idle:T0+100,local:"valid"});
oldExpiry.time(T0+10);await oldExpiry.run();
assert.deepEqual(oldExpiry.log,["scrub","redeem","lookup","picker","activate"]);
assert.throws(()=>requireExpired(oldExpiry,["scrub","redeem"]),/known-expired/);

const referencePath=process.env.MANGA_REFUSED_TRANSFER_REFERENCE;
if(referencePath){
 const reference=readFileSync(referencePath,"utf8");
 const late=transfer(reference);
 let dirtySavePending=true;
 const realActivation=slice(reference,"async function activateProject(","async function changeChapter(");
 late.ctx.activateProject=async project=>{
  late.log.push("activate");
  const context={
   state:late.ctx.state, persistSoon:{cancel(){dirtySavePending=false;}},
   persistOnly:{cancel:noop},settlePendingTm:()=>{throw Error("fixture-stop-after-cancel");},
  };
  runInNewContext(realActivation,context);
  await assert.rejects(context.activateProject(project),/fixture-stop-after-cancel/);
 };
 await late.run();
 assert.ok(late.control()?.isConnected,"old reference offered late activation");
 late.local("valid");
 await late.control().click();
 assert.deepEqual(late.log,["scrub","redeem","lookup","lookup","picker","activate"]);
 assert.equal(dirtySavePending,false,"actual old activateProject canceled queued save without a write");

 const replaced=transfer(reference);
 const original=emptyProject(expectedId);
 replaced.ctx.state=original;
 let persisted=null;
 replaced.ctx.persistProject=async project=>{persisted=project;replaced.log.push("persist");};
 replaced.ctx.importReaderChapters=async({project,persist})=>{
  project.chapters.push({id:"imported"});
  await persist(project);
  return [{status:"complete"}];
 };
 replaced.ctx.createPageFromBlob=()=>{};replaced.ctx.renderChaptersUI=noop;
 replaced.ctx.renderActive=async()=>{};replaced.ctx.renderPages=noop;
 await replaced.run();
 replaced.local("absent");
 await replaced.control().click();
 await replaced.ctx.startTransferImport();
 assert.equal(replaced.ctx.state,original);
 assert.equal(persisted.id,original.id);
 assert.notEqual(persisted,original);
 assert.equal(persisted.chapters[0].id,"imported");
 assert.ok(!replaced.log.includes("activate"));
 const lostGlossary=await startup(reference,"bad","glossary");
 assert.deepEqual(lostGlossary.handoff.map(row=>row[0]),["backup"]);
 console.log("Exact previous editor body reproduces both late-retry hazards and the glossary-only checkpoint loss.");
}
console.log("PASS actual recovery entries: terminal refusal, stale same-ID limits, authored handoff, 98 deadline values/policies and targeted regressions.");
