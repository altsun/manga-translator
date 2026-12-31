// Actual editor entry points with synthetic storage and a transport that never sends.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext as vmRunWithLocale } from "node:vm";
import { activeChapter, addManualChapter, assertUniqueWorkspacePageIds, createReaderProject, makeProject } from "../../src/workspace-model.js";
import { parseTransferLaunchHash, redeemTransfer, TransferHttpError } from "../../src/transfer-client.js";
import { importReaderChapters } from "../../src/transfer-import.js";
import { createSaveIndicator } from "../../src/save-indicator.js";
import { createProjectOpenGate, prepareSavedProject } from "../../src/project-open.js";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

// Source slices executed here call the UI locale helpers; expose them on the sandbox.
function runInNewContext(code, sandbox) {
  sandbox.uiTextIn = uiTextIn;
  sandbox.uiTextCanonical = uiTextCanonical;
  sandbox.uiTemplate = uiTemplate;
  sandbox.uiTemplateCanonical = uiTemplateCanonical;
  return vmRunWithLocale(code, sandbox);
}


const main=readFileSync(new URL("../../src/main.js",import.meta.url),"utf8");
if(Object.hasOwn(process.env,"MANGA_REFUSED_TRANSFER_REFERENCE")){
 throw Error("Unsupported MANGA_REFUSED_TRANSFER_REFERENCE; use the documented pinned MANGA_READER_HANDOFF_REFERENCE replay.");
}
function pinnedReference(variable,hash){
 if(!Object.hasOwn(process.env,variable))return null;
 const path=process.env[variable];
 if(!path)throw Error(variable+" requires a pinned source file");
 const bytes=readFileSync(path);
 assert.equal(createHash("sha256").update(bytes).digest("hex"),hash,variable+" source digest mismatch");
 return bytes.toString("utf8");
}
const handoffReference=pinnedReference("MANGA_READER_HANDOFF_REFERENCE",
 "5180cd313b3a4c6703f867347e9f89b949982b7e2d10e46ccff56e7b818e31f8");
const deferredReference=pinnedReference("MANGA_READER_DEFERRED_REFERENCE",
 "1b2f2092480d0822e0ff8a84e8e23b89afad5312fdaf5bbdff8dc0ac035f8835");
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
 const blank=makeProject({id:"blank"}),good=emptyProject("saved-good");
 let pointer=restore==="bad"?"saved-ambiguous":"saved-good";
 const writes=[],messages=[],handoff=[],savedChapters=[];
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
  state:blank,saveIndicator:createSaveIndicator(),resultRaf:null,selectedId:null,projectDirty:false,geminiModelsLoaded:false,debounce,structuredClone,
  projectOpen:gate,prepareSavedProject,commitSoon:noop,reportAutosaveError:x=>{throw x;},
  bootReady:Promise.resolve(), busy:false, drag:null, currentStroke:null, drawStart:null,
  document:{documentElement:{dataset:{}},body:{inert:false}},
  applyGlossaryImpact:noop,renderGlossary:noop,setBusy:noop,activeChapter,addManualChapter,
  prompt:()=>edit==="renameChapter"?"Đổi tên có chủ ý":"Chương bổ sung",
  importWorkspaceProject:async () => ({...emptyProject("backup"),settings:{style:{}}}),
  els:elNames("pagesList regionList fields overlay resultRegions pageImg pageInfo projectName threshold thresholdVal ocrLang transDir ocrModeRegion webgpuToggle showBoxes transProvider geminiModel geminiKey"),
  persistSoon:{cancel:noop},persistOnly:{cancel:noop},projectRealPages:()=>[],
  restoreWorkspace:async()=>{if(restore==="bad")throw duplicate;return good;},
  setLastProjectId:async id=>{writes.push(["selection",id]);pointer=id;},
  persistWorkspaceProject:async project=>{
   handoff.push([project.id,JSON.stringify(project.glossary??[]),
    JSON.stringify(project.tm??[]),JSON.stringify(project.styles??[])]);
   if(project.id==="backup") throw Error("fixture-stop-before-backup-publication");
   writes.push(["save",project.id]);savedChapters.push((project.chapters||[]).map(c=>c.title));pointer=project.id;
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
 for(const k of ["initUiLocale","applyTheme","wire","restoreGeminiCooldown","setInterval","updateGeminiUsageUI","loadAppFonts",
  "settlePendingTm","closeDrawers","clearResultRaster","enforceTranslationFontPolicy","revalidateProject",
  "setAutoFontSetting","autoFontEnabled","renderChaptersUI","renderGlobalFields","renderResult",
  "initGeminiLimitsUI","applyCompareUI","applyEnginePref","applyToolsPos","resetHistory","refreshIcons","bootDone"]){
  ctx[k]=noop;
 }
 ctx.saveIndicator.activate(blank);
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
  slice(source,"function addChapterInteractive(","async function deleteChapterInteractive(")+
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
 if(edit==="addChapter"||edit==="renameChapter"){
  assert.deepEqual(writes,[],"startup did not save the seeded chapter");
  if(edit==="addChapter")ctx.addChapterInteractive();else await ctx.renameChapterInteractive();
  await new Promise(resolve=>setImmediate(resolve));
 }
 return {pointer,writes,messages,handoff,savedChapters,view:ctx.state.id};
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
const newChapter=await startup(main,"bad","addChapter");
assert.deepEqual(newChapter.savedChapters,[["Chương 1","Chương bổ sung"]]);
const renamed=await startup(main,"bad","renameChapter");
assert.deepEqual(renamed.savedChapters,[["Đổi tên có chủ ý"]]);
const ignoreChapterAuthorship=main.replace("recoveryChapterSignature(project) !== refusedRestoreChapters","false");
assert.notEqual(ignoreChapterAuthorship,main);
assert.deepEqual((await startup(ignoreChapterAuthorship,"bad","renameChapter")).writes,[]);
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
const launch="a".repeat(43), alternateLaunch="c".repeat(43), syntheticSession="b".repeat(43);
const expectedId="manga-reader:https://reader.example:manga-fixture:vi";
const validManifest={token:syntheticSession,readerUrl:fakeOrigin,manga:{slug:"manga-fixture",title:"Fixture"},
 language:"vi",chapters:[{id:"c1",pageCount:2}]};
const T0=1_800_000_000_000;
function transfer(source,{ local="bad", remote="valid", hard=T0+120, idle=T0+60 }={}){
 let time=T0;
 const log=[], redeemedCodes=[], notices=[];
 let release, suspend=null;
 let stored={...emptyProject(expectedId),name:"Saved before transfer"};
 const inputHash=remote==="malformed"?"#readerTransfer=invalid":
  "#readerTransfer="+launch+"&reader="+encodeURIComponent(fakeOrigin);
 const ctx={
  els:elNames("transferTitle transferSummary transferStatus transferChapterList transferTools transferModal transferImport transferClose projectName"),
  busy:false,location:{hash:inputHash,pathname:"/",search:""},Date:{now:()=>time},
  state:emptyProject("unrelated"), setBusy:noop, setStatus:status=>notices.push(status),
  projectOpen:createProjectOpenGate(), settlePendingTm:noop, schedulePersist:noop,
  persistOnly:noop, commitSoon:noop,
  persistProject:async project=>{
   log.push("persist:"+project.id);
   if(project.id===expectedId)stored=structuredClone(project);
  },
  console:{error:noop},
  document:{createElement:node,body:{inert:false}}, alert:()=>{throw Error("unexpected alert");},
  parseTransferLaunchHash,createReaderProject,readerChapterState:()=>({key:"new"}),
  window:{history:{replaceState(_s,_t,path){assert.equal(path,"/");log.push("scrub");ctx.location.hash="";}}},
  async redeemTransfer(origin,code){
   return redeemTransfer(origin,code,{fetch:async(url,init)=>{
    assert.equal(url,fakeOrigin+"/api/transfer/redeem");
    assert.equal(init.method,"POST");
    assert.equal(init.credentials,"omit");
    const code=JSON.parse(init.body).code;
    assert.ok([launch,alternateLaunch].includes(code));
    redeemedCodes.push(code);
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
   return local==="absent"?null:structuredClone(stored);
  },
  activateProject:async(p)=>{assert.equal(p.id,expectedId);log.push("activate");ctx.state=p;},
 };
 runInNewContext(slice(source,"let transferManifest = null;","async function schedulePersist()"),ctx);
 ctx.renderTransferPicker=()=>{log.push("picker");};
 return {
  ctx,log, run:()=>ctx.handleTransferHash(), local:v=>{local=v;}, time:v=>{time=v;},
  waitNext(){suspend=new Promise(r=>{release=r;});}, go:()=>release(),
  ready:()=>runInNewContext("Boolean(transferManifest && transferProject)",ctx),
  activeManifest:()=>runInNewContext("transferManifest",ctx),
  control:()=>ctx.els.transferStatus.lastChild,
  redeemedCodes,notices,
  nextHash:()=>{ctx.location.hash="#readerTransfer="+alternateLaunch+"&reader="+encodeURIComponent(fakeOrigin);return ctx.location.hash;},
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
assert.deepEqual(direct.log,["scrub","redeem","lookup","persist:unrelated","lookup","activate","picker"]);
// Exact activation entry point: the initial snapshot predates the outgoing
// save. Same-ID activation must reread its durable edits after checkpoint.
const same=transfer(main,{local:"valid"});
const dirtySame={...emptyProject(expectedId),name:"Outgoing unsaved chapter edits"};
same.ctx.state=dirtySame;
await same.run();
assert.deepEqual(same.log,["scrub","redeem","lookup","persist:"+expectedId,"lookup","activate","picker"]);
assert.notEqual(same.ctx.state,dirtySame);
assert.equal(same.ctx.state.name,"Outgoing unsaved chapter edits");
assert.equal(runInNewContext("state === transferProject",same.ctx),true);
assert.equal(same.ctx.document.body.inert,false);

const refuse=transfer(main,{local:"valid"});
const originalRefused=refuse.ctx.state;
refuse.ctx.persistProject=async()=>{refuse.log.push("checkpoint-refused");throw Error("fixture refused checkpoint");};
await refuse.run();
assert.deepEqual(refuse.log,["scrub","redeem","lookup","checkpoint-refused"]);
assert.equal(refuse.ctx.state,originalRefused);
assert.equal(refuse.ready(),false);
assert.match(refuse.ctx.els.transferTitle.textContent,/project cục bộ/);
assert.equal(refuse.ctx.document.body.inert,false);
const delayedCheckpoint=transfer(main,{local:"valid"});
const coveredOutgoing=delayedCheckpoint.ctx.state;
let finishCheckpoint;
const checkpointGate=new Promise(resolve=>{finishCheckpoint=resolve;});
delayedCheckpoint.ctx.persistProject=async()=>{delayedCheckpoint.log.push("checkpoint-started");await checkpointGate;};
const lateOpen=delayedCheckpoint.run();
await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(delayedCheckpoint.log,["scrub","redeem","lookup","checkpoint-started"]);
delayedCheckpoint.ctx.closeTransferModal();finishCheckpoint();await lateOpen;
assert.equal(delayedCheckpoint.ctx.state,coveredOutgoing);
assert.equal(delayedCheckpoint.ready(),false);
assert.equal(delayedCheckpoint.ctx.document.body.inert,false);
assert.deepEqual(delayedCheckpoint.log,["scrub","redeem","lookup","checkpoint-started"]);
const noCheckpoint=main.replace("    await persistProject(outgoing);","    void outgoing;");
assert.notEqual(noCheckpoint,main);
const lostEdit=transfer(noCheckpoint,{local:"valid"});
lostEdit.ctx.state={...emptyProject(expectedId),name:"Edits before checkpoint"};
await lostEdit.run();assert.equal(lostEdit.ctx.state.name,"Saved before transfer");
const useStaleAfterCheckpoint=main.replace("existing ? await loadProjectById(project.id) : project","project");
assert.notEqual(useStaleAfterCheckpoint,main);
const staleSnapshot=transfer(useStaleAfterCheckpoint,{local:"valid"});
staleSnapshot.ctx.state={...emptyProject(expectedId),name:"Committed edited name"};
await staleSnapshot.run();
assert.ok(staleSnapshot.log.includes("persist:"+expectedId));
assert.equal(staleSnapshot.ctx.state.name,"Saved before transfer");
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

// A skewed browser must not preempt the Reader. Use the actual import
// batch with a synthetic authoritative 410; it performs no page writes.
const skewed=transfer(main,{local:"valid",hard:T0+10,idle:T0+20});
skewed.time(T0+5000);
await skewed.run();
assert.equal(skewed.ready(),true,"reader authorization is not inferred from a browser clock");
let chapterRequests=0,imageRequests=0;
skewed.ctx.importReaderChapters=options=>importReaderChapters({
 ...options,
 loadChapter:async()=>{chapterRequests++;throw new TransferHttpError("fixture server verdict",410);},
 loadImage:async()=>{imageRequests++;throw Error("no image after denied chapter");},
});
skewed.ctx.renderChaptersUI=noop;skewed.ctx.renderActive=async()=>{};skewed.ctx.renderPages=noop;
skewed.ctx.createPageFromBlob=()=>{};
await skewed.ctx.startTransferImport();
assert.equal(chapterRequests,1);assert.equal(imageRequests,0);
assert.match(skewed.ctx.els.transferStatus.textContent,/Phiên đã hết hạn/);
if(handoffReference){
 const reference=handoffReference;
 assert.deepEqual((await startup(reference,"bad","addChapter")).writes,[]);
 assert.deepEqual((await startup(reference,"bad","renameChapter")).writes,[]);
 const oldSame=transfer(reference,{local:"valid"});
 oldSame.ctx.state={...emptyProject(expectedId),name:"Uncommitted original edit"};
 await oldSame.run();
 assert.deepEqual(oldSame.log,["scrub","redeem","lookup","picker","activate"]);
 assert.equal(oldSame.ctx.state.name,"Saved before transfer");
 const oldClock=transfer(reference,{local:"valid",hard:T0+10,idle:T0+20});
 oldClock.time(T0+5000);await oldClock.run();
 assert.deepEqual(oldClock.log,["scrub","redeem"]);
 assert.equal(oldClock.ready(),false);
 console.log("Previous exact editor loses empty chapter metadata/uncheckpointed editor edits and refuses a server-accepted link on browser clock skew.");
}

function checkGateOwnership(){
 const intents=["save","metadata","history"];
 for(let old=0;old<8;old++)for(let fresh=0;fresh<8;fresh++){
  const gate=createProjectOpenGate();
  assert.ok(gate.begin());
  assert.equal(gate.hasDeferred,false);
  gate.seal();
  intents.forEach((v,i)=>{if(old&(1<<i))assert.ok(gate.defer(v));});
  assert.equal(gate.hasDeferred,Boolean(old));
  gate.publish(); // normal backup-open policy is unchanged
  assert.equal(gate.hasDeferred,false);
  intents.forEach((v,i)=>{if(fresh&(1<<i))assert.ok(gate.defer(v));});
  assert.equal(gate.hasDeferred,Boolean(fresh));
  assert.deepEqual(gate.finish(),intents.filter((_,i)=>fresh&(1<<i)));
 }
}
checkGateOwnership();

// Run real activation, model refresh and schedulePersist. Only the DOM,
// transport, deterministic debounce delivery and storage are doubled.
function trackedDisplay(source){
 const t=transfer(source,{local:"valid"});
 let resolveModels,resolveEntered,finishRender,failRender;
 const listing=new Promise(resolve=>{resolveModels=resolve;});
 const entered=new Promise(resolve=>{resolveEntered=resolve;});
 const render=new Promise((resolve,reject)=>{finishRender=resolve;failRender=reject;});
 const c=t.ctx;
 Object.assign(c.els,elNames("pagesList regionList fields overlay resultRegions pageImg pageInfo projectName threshold thresholdVal ocrLang transDir ocrModeRegion webgpuToggle showBoxes transProvider geminiModel geminiKey"));
 for(const k of ["dropPageImage","dropCleanImage","closeDrawers","clearResultRaster","enforceTranslationFontPolicy",
  "revalidateProject","setAutoFontSetting","autoFontEnabled","renderChaptersUI","renderGlobalFields",
  "initGeminiLimitsUI","applyCompareUI","applyToolsPos","resetHistory","refreshIcons","renderResult"]){
  c[k]=noop;
 }
 Object.assign(c,{
  saveIndicator:createSaveIndicator(),resultRaf:null,selectedId:null,projectDirty:false,geminiModelsLoaded:false,
  projectRealPages:()=>[],normalizeStoredStyle:v=>v,APP_DEFAULT_STYLE_SIZE:24,
  normalizeTranslationProfile:()=>({}),normalizeGlossaryEntries:()=>[],renderActive:async()=>{},
  renderPages:()=>{resolveEntered();return render;},
  setLastProjectId:async id=>{assert.equal(id,expectedId);t.log.push("selection");},
  localStorage:{getItem:key=>{assert.equal(key,"mt-gemini-key");return "fixture-only-key";}},
  listGeminiModels:key=>{assert.equal(key,"fixture-only-key");return listing;},
  escapeHtml:x=>x,pickDefaultGeminiModel:rows=>rows[0].id,applySuggestedLimits:noop,
  updateTransProviderUI:noop,updateGeminiUsageUI:noop,reportAutosaveError:err=>{throw err;},
 });
 c.saveIndicator.activate(c.state);
 c.persistSoon=()=>{void c.schedulePersist();}; // deliver the scheduled task without a clock sleep
 c.persistSoon.cancel=noop;c.persistOnly.cancel=noop;
 runInNewContext(
  slice(source,"async function activateProject(","async function changeChapter(")+
  slice(source,"function initTransUI()","function parseDuration(")+
  slice(source,"async function refreshGeminiModels()","const APP_DEFAULT_STYLE_SIZE")+
  slice(source,"async function schedulePersist()","const persistSoon = debounce"),c);
 return {...t,entered,completeModels:()=>resolveModels([{id:"fixture-model",label:"Fixture model"}]),
  finishRender,failRender};
}
const destination=trackedDisplay(main);
const destinationOp=destination.run();await destination.entered;
destination.completeModels();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(destination.ctx.state.id,expectedId);
assert.equal(destination.ctx.state.settings.geminiModel,"fixture-model");
assert.equal(destination.ctx.projectOpen.hasDeferred,true);
assert.deepEqual(destination.log,["scrub","redeem","lookup","persist:unrelated","lookup"]);
destination.finishRender();await destinationOp;
assert.deepEqual(destination.log,["scrub","redeem","lookup","persist:unrelated","lookup","selection","persist:"+expectedId,"picker"]);
assert.equal(destination.ctx.projectOpen.active,false);

const failedDisplay=trackedDisplay(main);
const failDisplayOp=failedDisplay.run();await failedDisplay.entered;
failedDisplay.completeModels();await new Promise(resolve=>setImmediate(resolve));
failedDisplay.failRender(Error("fixture rendering refused"));await failDisplayOp;
assert.deepEqual(failedDisplay.log,["scrub","redeem","lookup","persist:unrelated","lookup"]);
assert.equal(failedDisplay.ready(),false);
assert.equal(failedDisplay.ctx.projectOpen.active,false);

const outgoingDeferred=transfer(main,{local:"valid"});
let finishOld;
const outgoingWait=new Promise(resolve=>{finishOld=resolve;});
outgoingDeferred.ctx.persistProject=async p=>{outgoingDeferred.log.push("checkpoint:"+p.id);await outgoingWait;};
outgoingDeferred.ctx.schedulePersist=()=>{outgoingDeferred.log.push("deferred:"+outgoingDeferred.ctx.state.id);};
const outgoingOp=outgoingDeferred.run();await new Promise(resolve=>setImmediate(resolve));
assert.ok(outgoingDeferred.ctx.projectOpen.defer("save"));
assert.ok(outgoingDeferred.ctx.projectOpen.defer("metadata"));
finishOld();await outgoingOp;
assert.deepEqual(outgoingDeferred.log,["scrub","redeem","lookup","checkpoint:unrelated","lookup","deferred:unrelated"]);
assert.equal(outgoingDeferred.ctx.state.id,"unrelated");
assert.equal(outgoingDeferred.ready(),false);
assert.match(outgoingDeferred.ctx.els.transferSummary.textContent,/còn thay đổi chờ lưu/);

const obsoleteModelResponse=trackedDisplay(main);
obsoleteModelResponse.ctx.els.geminiKey.value="fixture-only-key";
const oldModelRequest=obsoleteModelResponse.ctx.refreshGeminiModels();
obsoleteModelResponse.ctx.state=emptyProject("replacement-fixture");
obsoleteModelResponse.completeModels();
await oldModelRequest;
assert.equal(obsoleteModelResponse.ctx.state.settings.geminiModel,undefined);
assert.deepEqual(obsoleteModelResponse.log,[]);
const overlap=trackedDisplay(main);
const first=overlap.run();await overlap.entered;
let unexpectedParse=0;
overlap.ctx.parseTransferLaunchHash=()=>{unexpectedParse++;throw Error("overlapping raw code must not be parsed");};
const readTransferGeneration=()=>runInNewContext("transferGeneration",overlap.ctx);
const generationBefore=readTransferGeneration();
const previousPicker=overlap.ctx.els.transferSummary.textContent;
const previousLocationTrace=overlap.log.length;
overlap.nextHash();
await overlap.run(); // exact hash handler while first Reader render owns the local gate
assert.deepEqual(overlap.log.slice(previousLocationTrace),["scrub"]);
assert.deepEqual(overlap.redeemedCodes,[launch]);
assert.equal(overlap.ctx.location.hash,"");
assert.equal(unexpectedParse,0);
assert.equal(readTransferGeneration(),generationBefore);
assert.equal(overlap.ctx.els.transferSummary.textContent,previousPicker);
assert.match(overlap.notices.at(-1),/mở lại liên kết gốc.*mã này chưa được đổi/);
overlap.completeModels();overlap.finishRender();await first;
assert.equal(overlap.ready(),true);
await overlap.run(); // no fragment remains; no automatic redemption
assert.deepEqual(overlap.redeemedCodes,[launch],"no automatic redemption after the handoff");
assert.equal(overlap.ctx.location.hash,"");
overlap.ctx.parseTransferLaunchHash=parseTransferLaunchHash;
overlap.nextHash(); // explicitly reopening the original link supplies the code again
await overlap.run();
assert.deepEqual(overlap.redeemedCodes,[launch,alternateLaunch]);
assert.equal(overlap.ctx.location.hash,"");

if(deferredReference){
 const lost=trackedDisplay(deferredReference);
 const lostOp=lost.run();await lost.entered;
 lost.completeModels();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(lost.ctx.projectOpen.hasDeferred,true);
 lost.finishRender();await lostOp;
 assert.ok(!lost.log.includes("persist:"+expectedId),"previous publish cleared the destination's save");
 const overlapping=trackedDisplay(deferredReference);
 const earlier=overlapping.run();await overlapping.entered;
 overlapping.nextHash();
 await overlapping.run();
 assert.deepEqual(overlapping.redeemedCodes,[launch,alternateLaunch]);
 assert.equal(overlapping.ctx.location.hash,"");
 overlapping.completeModels();overlapping.finishRender();await earlier;
 assert.equal(overlapping.ready(),false,"old handler consumed the second code, leaving no picker");
 console.log("Exact 726b1091 replay reproduced dropped destination saves and a second redeemed launch with no picker.");
}
if(!handoffReference)console.log("Historical handoff replay NOT RUN (MANGA_READER_HANDOFF_REFERENCE unset).");
if(!deferredReference)console.log("Historical deferred-work replay NOT RUN (MANGA_READER_DEFERRED_REFERENCE unset).");
console.log("PASS actual editor routing: 64 backup gate states, owner-scoped deferred saves, checkpoint failure, unconsumed overlapping Reader launch and existing recovery controls.");
