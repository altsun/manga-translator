globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { automaticMessage, needsAutomation, processAutomaticPage } from "../../src/automation.js";
import { keepOriginalEnabled, pageRenderPolicy } from "../../src/page-policy.js";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

const source = await readFile(new URL("../../src/main.js", import.meta.url),"utf8");
function chunk(start,end) {
  const lo=source.indexOf(start),hi=source.indexOf(end,lo+1);
  assert.ok(lo>=0&&hi>lo,"expected native app entry point is present");
  return source.slice(lo,hi);
}
const runInpaint = chunk("async function runInpaint(", "\nfunction undoInpaint(");
const singlePage = chunk("async function autoProcessPage(", "/* ---------------- Hàng đợi tự động nhiều trang");
const queued = chunk("async function runQueue(", "\nfunction openHelp(");
const indexBlock = `
let busy=false, bgMode=false, queueRunning=false, queueCancel=false;
let queueDone=0,queueTotal=0,queueCurrent=null,queue=["page"];
const setBusy=(value)=>busy=value;
const pageNumber=()=>1;
const noOp=()=>{};
const [syncPageKeepUI,refreshIcons,updateQueueUI,renderPages,updatePageInfo,renderOverlay,
       renderRegionsList,renderFields,renderResult,dropCleanImage,setTimeout]=Array(11).fill(noOp);
const runDetect=api.unexpected,runOcr=api.unexpected,runTranslate=api.unexpected;
const activePage=()=>state.pages[0], providerNeedsKey=()=>false, confirm=api.unexpected, console={error:noOp};
const [processAutomaticPage,keepOriginalEnabled,automaticMessage,projectOpen,els,
  setStatus,getPageImage,inpaintImage,canvasToBlob,schedulePersist]=[
  api.coordinator,api.keep,api.message,{active:false},api.els,
  api.status,api.image,api.paint,api.encode,api.persist];
`;

async function exercise(entry, condition, sourceOverride=runInpaint) {
  const old=condition==="preserved"?{size:1,type:"image/png"}:null;
  const page={id:"page",imageBlob:{size:1},cleanBlob:old,
    regions:[{x:6,y:6,w:44,h:30,cls:"text_bubble",text:"translation",source:"text",style:{keep:false,eraseMode:"text"}}]};
  const state={settings:{transProvider:"offline"},display:{compare:false},pages:[page]};
  const observation={called:0,encoded:0,persisted:0,message:"",success:false};
  const api={
    coordinator:processAutomaticPage,keep:keepOriginalEnabled,message:automaticMessage,
    els:{transDir:{value:"vi"},ocrLang:{value:"en"},threshold:{value:0.5},btnAuto:{},btnAutoAll:{}},
    unexpected(){throw new Error("unexpected dialog, recognition, or translation");},
    image:async()=>({img:{id:"source"}}),
    paint:async()=>{
      observation.called++;
      if(condition==="failed") throw new Error("deterministic model failure");
      return {canvas:{id:"result"},processed:condition==="only-skipped"?0:1,
        skipped:condition==="only-skipped"||condition==="mixed"?1:0,flat:0,fallback:0};
    },
    encode:async()=>{observation.encoded++;return {size:1,type:"image/png"};},
    persist:()=>observation.persisted++,
    status:(message,_busy,success)=>{observation.message=message;observation.success=Boolean(success);},
  };
  const methods=new Function("state","api", indexBlock+singlePage+queued+sourceOverride+
    "\nreturn {runAuto,runQueue};")(state,api);
  await methods[entry]();
  return {observation,page};
}

export async function checkAutomaticCompletion() {
  let checked=0;
  for(const entry of ["runAuto","runQueue"])
    for(const condition of ["only-skipped","mixed","failed","done","preserved"]) {
      const {page,observation:o}=await exercise(entry,condition);
      const complete=condition==="done",preserved=condition==="preserved";
      assert.equal(o.called,preserved?0:1);
      assert.equal(o.encoded,+complete,"incomplete automatic results must not be encoded");
      assert.equal(o.persisted,+complete,"incomplete automatic results must not be published");
      assert.equal(pageRenderPolicy(page).source,complete||preserved?"clean":"original");
      assert.equal(o.success,complete);
      if(entry==="runQueue") assert.ok(o.message.includes(complete?"1/1":"0/1"),"queue counts only complete pages");
      if(condition==="only-skipped"||condition==="mixed") {
        assert.match(o.message,/Chưa lưu nền mới: 1 vùng khó tách chữ/);
        assert.equal(needsAutomation(page),true,"incomplete cleanup remains retryable");
      }
      checked++;
    }
  const gate="if (!processed || (automatic && skipped > 0))";
  assert.equal(runInpaint.split(gate).length,2,"mutate exactly the app publication gate");
  const mutated=runInpaint.replace(gate,"if (!processed)");
  for(const entry of ["runAuto","runQueue"]) {
    const {page,observation:o}=await exercise(entry,"mixed",mutated);
    assert.equal(o.persisted,1,"gate mutation must actually attempt forbidden publication");
    assert.equal(pageRenderPolicy(page).source,"clean");
  }
  return {checked,publicationMutantsRejected:2};
}
