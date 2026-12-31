// Exact app entry points, pinned JSZip, and an independent Map-backed keyPath
// IndexedDB double. For native browser coverage see workspace-page-id-browser.py.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {deflateSync} from "node:zlib";
import {readFileSync} from "node:fs";
import {runInNewContext as vmRunWithLocale } from "node:vm";
import JSZip from "jszip";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

// Source slices executed here call the UI locale helpers; expose them on the sandbox.
function runInNewContext(code, sandbox) {
  sandbox.uiTextIn = uiTextIn;
  sandbox.uiTextCanonical = uiTextCanonical;
  sandbox.uiTemplate = uiTemplate;
  sandbox.uiTemplateCanonical = uiTemplateCanonical;
  return vmRunWithLocale(code, sandbox);
}


const model = await import("../../src/workspace-model.js");
const currentURL=new URL("../../src/workspace.js",import.meta.url);
const referencePath=process.env.MANGA_PAGE_ID_REFERENCE;
const baselineURL=referencePath?pathToFileURL(resolve(referencePath,"src/workspace.js")):null;
const current=await import(currentURL);
const {createProjectOpenGate,prepareSavedProject}=await import("../../src/project-open.js");
const DUP="workspace-duplicate-page-id";
assert.equal(JSZip.version,"3.10.2");
globalThis.JSZip=JSZip;
globalThis.FileReader=class {
 readAsArrayBuffer(blob){blob.arrayBuffer().then(result=>this.onload({target:{result}}),err=>this.onerror(err));}
};

// PNG bytes generated independently of the app; red/blue originals and a
// white clean sidecar have exact RGBA values and different SHA-256s.
function png(rgb) {
 const be=(n)=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
 const bit=(name,data)=>{
  const content=Buffer.concat([Buffer.from(name),data]);
  let crc=0xffffffff;
  for (const byte of content) {
   crc^=byte;
   for (let n=0;n<8;n++) crc=(crc>>>1)^(0xedb88320&-(crc&1));
  }
  return Buffer.concat([be(data.length),content,be((crc^0xffffffff)>>>0)]);
 };
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),bit("IHDR",Buffer.concat([be(1),be(1),Buffer.from([8,6,0,0,0])])),
  bit("IDAT",deflateSync(Buffer.from([0,...rgb,255]))),bit("IEND",Buffer.alloc(0))]);
}
const reds=png([255,0,0]),blues=png([0,0,255]),white=png([255,255,255]);
const originals=[reds,blues];
const blob=data=>new Blob([data],{type:"image/png"});
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const digest=async value=>value?hash(Buffer.from(await value.arrayBuffer())):null;
const expected=originals.map(hash);
const cleanHashes=[hash(white),null];
let decodes=0;
const decode=async value=>{
 decodes++;
 assert.ok([...originals,white].map(hash).includes(await digest(value)));
 return {width:1,height:1};
};
async function archive(ids) {
 const outer=new JSZip();
 const chapters=[];
 for (let i=0;i<ids.length;i++) {
  const n=i+1,inner=new JSZip(),id=ids[i],name=`original-${n}.png`,chapterFile=`chapters/000${n}.mtproj`;
  const page={id,pending:false,name,mime:"image/png"};
  const entry={...page,imageFile:name};
  inner.file(name,originals[i]);
  if(i===0){entry.cleanFile="clean.png";inner.file(entry.cleanFile,white);}
  inner.file("project.json",JSON.stringify({version:1,activeId:id,pages:[entry]}));
  outer.file(chapterFile,await inner.generateAsync({type:"uint8array"}));
  chapters.push({id:`c${n}`,activePageId:id,chapterFile,pages:[page]});
 }
 outer.file("project.json",JSON.stringify({version:2,id:"synthetic-fixture",activeChapterId:"c2",activeId:ids[1],chapters}));
 return outer.generateAsync({type:"blob"});
}
const duplicate=await archive(["a","a"]);
const unique=await archive(["a","b"]);
async function checkPortable(file,ids){
 const reader=await JSZip.loadAsync(await file.arrayBuffer(),{checkCRC32:true});
 const meta=JSON.parse(await reader.file("project.json").async("string"));
 assert.deepEqual(meta.chapters.map(c=>c.pages[0].id),ids);
 assert.deepEqual([meta.activeChapterId,meta.activeId],["c2",ids[1]]);
 for(const [i,c] of meta.chapters.entries()){
  const part=await JSZip.loadAsync(await reader.file(c.chapterFile).async("uint8array"),{checkCRC32:true});
  const row=JSON.parse(await part.file("project.json").async("string")).pages[0];
  assert.equal(row.id,ids[i]);
  assert.equal(hash(await part.file(row.imageFile).async("uint8array")),expected[i]);
  assert.equal(row.cleanFile?hash(await part.file(row.cleanFile).async("uint8array")):null,cleanHashes[i]);
 }
}
async function shape(p){
 return {ids:p.chapters.map(c=>c.pages[0].id),chapters:p.chapters.map(c=>c.id),
  original:await Promise.all(p.chapters.map(c=>digest(c.pages[0].imageBlob))),
  clean:await Promise.all(p.chapters.map(c=>digest(c.pages[0].cleanBlob))),
  active:[p.activeChapterId,p.activeId]};
}
const good={ids:["a","b"],chapters:["c1","c2"],original:expected,clean:cleanHashes,active:["c2","b"]};

// Independent storage oracle: same keyPath overwrites the previous record;
// transactions see their own buffered puts/deletes and atomically commit.
// This does not emulate browser scheduling or implementation internals.
const schemas=new Map();
let writes=0,commits=0,opens=0,beforeOpenSuccess;
function txFor(names,access){
 const writable=access==="readwrite";
 if(writable)writes++;
 const stores=new Map(names.map(n=>[n,new Map(schemas.get(n).records)]));
 let count=0,aborted=false;
 const tx={
  abort(){aborted=true;queueMicrotask(()=>tx.onabort?.());},
  objectStore(n){
   const rows=stores.get(n),{keyPath}=schemas.get(n);
   const put=(value,key)=>(assert.ok(writable),rows.set(keyPath?value[keyPath]:key,structuredClone(value)));
   return {
    get:key=>request(()=>structuredClone(rows.get(key))),
    getAllKeys:()=>request(()=>[...rows.keys()]),
    getAll:()=>request(()=>[...rows.values()].map(v=>structuredClone(v))),
    index:field=>({
      getAllKeys:value=>request(()=>[...rows].filter(([,r])=>r[field]===value).map(([k])=>k)),
      getAll:value=>request(()=>[...rows.values()].filter(r=>r[field]===value).map(v=>structuredClone(v))),
    }),
    put,delete:key=>(assert.ok(writable),rows.delete(key)),
   };
  },
 };
 function request(run){
  const r={};count++;
  queueMicrotask(()=>{
   if(aborted)return;
   r.result=run();
   r.onsuccess?.();
   if(--count===0&&!aborted){
    if(writable){for(const [name,records] of stores)schemas.get(name).records=records;commits++;}
    tx.oncomplete?.();
   }
  });
  return r;
 }
 return tx;
}
const db={
 createObjectStore(name,opts){schemas.set(name,{keyPath:opts?.keyPath,records:new Map()});return {createIndex(){}};},
 objectStoreNames:{contains:name=>schemas.has(name)},
 transaction:txFor,
};
globalThis.IDBKeyRange={only:x=>x};
globalThis.indexedDB={open(){
 opens++;
 const r={result:db};
 queueMicrotask(()=>{
  if(!schemas.size)r.onupgradeneeded?.();
  beforeOpenSuccess?.();
  r.onsuccess?.();
 });
 return r;
}};
async function dbSnapshot(){
 const {records}=schemas.get("assets");
 return {writes,commits,opens,meta:[...schemas.get("meta").records],
  projects:[...schemas.get("projects").records],
  assets:await Promise.all([...records].map(async ([key,value])=>[key,value.pageId,
   await digest(value.imageBlob),await digest(value.cleanBlob)]))};
}
async function rejected(p){await assert.rejects(p,{code:DUP});}
async function fresh(moduleURL,nonce){const u=new URL(moduleURL.href);u.search=`instance=${nonce}`;return import(u.href);}

// Bounded oracle uses pairwise equality of valid explicit IDs, not a Map.
const alphabet=[undefined,null,"","a","b","__proto__"];
let pairs=0,allowed=0,blocked=0,mutants=0;
for(const a of alphabet)for(const b of alphabet)for(const c of alphabet)for(const d of alphabet){
 const ids=[a,b,c,d];
 const explicit=ids.filter(id=>typeof id==="string"&&id.length>0);
 const collision=explicit.some((id,i)=>explicit.slice(i+1).includes(id));
 const chapters=[[a,b],[c,d]].map((part,i)=>({pages:part.map((id,j)=>Object.freeze({id,pending:(i+j)%2===0}))}));
 chapters.forEach(x=>{Object.freeze(x.pages);Object.freeze(x);});
 Object.freeze(chapters);
 if(collision){assert.throws(()=>model.assertUniqueWorkspacePageIds(chapters),{code:DUP});blocked++;}
 else {model.assertUniqueWorkspacePageIds(chapters);allowed++;}
 // Chapter-only duplicate checks must disagree on cross-chapter collisions.
 const local=[ids.slice(0,2),ids.slice(2)].some(([x,y])=>typeof x==="string"&&x.length>0&&x===y);
 if(local!==collision)mutants++;
 pairs++;
}
assert.deepEqual([pairs,allowed,blocked,mutants],[1296,801,495,288]);

// The invalid input itself must not open or initialize the database.
const cold=await fresh(currentURL,"cold");
const coldDuplicate=await cold.importWorkspaceProject(duplicate,decode);
await rejected(cold.persistProject(coldDuplicate));
assert.deepEqual([opens,writes,commits,schemas.size],[0,0,0,0]);

if(baselineURL){
 const legacy=await fresh(baselineURL,"reproduce");
 const p=await legacy.importWorkspaceProject(duplicate,decode);
 assert.deepEqual((await shape(p)).original,expected);
 await checkPortable(await legacy.exportWorkspaceProject(p),["a","a"]);
 await legacy.persistProject(p);
 const restored=await legacy.loadProjectById(p.id);
 assert.deepEqual((await shape(restored)).original,[expected[1],expected[1]]);
 assert.deepEqual((await shape(restored)).clean,[null,null]);
 const before=await dbSnapshot();
 assert.deepEqual(before.assets,[[`${p.id}::a`,"a",expected[1],null]]);
 // Read-only guard may lazily open the DB in this module, never a write.
 await rejected(current.loadProjectById(p.id));
 assert.deepEqual(await dbSnapshot(),{...before,opens:before.opens+1});
 console.log("Baseline JSZip + keyed IDB test-double reproduced the silent overwrite; patched read blocks ambiguous restoration without modifying DB.");
}

const p=await current.importWorkspaceProject(unique,decode,{forLocalStorage:true});
await current.persistProject(p);
assert.deepEqual(await shape(await current.loadProjectById(p.id)),good);
const before=await dbSnapshot();
const validExport=await current.exportWorkspaceProject(p);
await checkPortable(validExport,["a","b"]);
if(baselineURL){
 const old=await fresh(baselineURL,"old-reader");
 assert.deepEqual(await shape(await old.importWorkspaceProject(validExport,decode)),good);
}
assert.deepEqual(await dbSnapshot(),before);

// Simulate edits queued while the first IDB open has not completed. The
// second admission check is required before constructing the transaction.
const racing=await fresh(currentURL,"async-open");
const racingProject=await racing.importWorkspaceProject(unique,decode);
beforeOpenSuccess=()=>{racingProject.chapters[1].pages[0].id="a";};
try {
 await rejected(racing.persistProject(racingProject));
} finally { beforeOpenSuccess=undefined; }
const noMutation={...before,opens:before.opens+1};
assert.deepEqual(await dbSnapshot(),noMutation);

// Execute the actual editor opener, rather than reconstructing its import
// callback. Only UI and persistence are doubled. The real JSZip importer
// receives exactly the options supplied by loadProjectFile.
const mainSource=readFileSync(new URL("../../src/main.js",import.meta.url),"utf8");
const openerStart=mainSource.indexOf("async function loadProjectFile(");
const openerEnd=mainSource.indexOf("/* ---------------- UI wiring",openerStart);
assert.ok(openerStart>=0&&openerEnd>openerStart,"missing editor opener source");
const openerSource=mainSource.slice(openerStart,openerEnd);
const localStorageLine=/^[ \t]+forLocalStorage: true,\r?\n/gm;
assert.equal([...openerSource.matchAll(localStorageLine)].length,1,"target only the editor opt-in");
const fixtureStop="fixture-stop-before-publication";
async function observeEditorOpen(archiveFile,source=openerSource){
 const outgoing={id:"outgoing"};
 const gate=createProjectOpenGate();
 const calls={options:[],checkpoints:0,saves:0,decodes:0,errors:[]};
 const ctx={
  state:outgoing,bootReady:Promise.resolve(),busy:false,drag:null,currentStroke:null,drawStart:null,
  projectOpen:gate,prepareSavedProject,document:{body:{inert:false}},
  setBusy:()=>{},setStatus:()=>{},defaultStyle:()=>({}),settlePendingTm:()=>{},
  console:{error:(err)=>calls.errors.push(err.code??err.message)},
  async importWorkspaceProject(file,_decoder,options){
   assert.equal(file,archiveFile,"editor must forward the selected file");
   calls.options.push(options?.forLocalStorage);
   return current.importWorkspaceProject(file,(...args)=>{calls.decodes++;return decode(...args);},options);
  },
  async persistProject(project){
   if(project===outgoing){calls.checkpoints++;return;}
   calls.saves++;
   throw Error(fixtureStop);
  },
 };
 runInNewContext(source,ctx);
 await ctx.loadProjectFile(archiveFile);
 assert.equal(ctx.state,outgoing,"fixture never publishes a replacement");
 assert.equal(ctx.document.body.inert,false,"editor releases the interaction lock");
 assert.equal(gate.active,false,"open gate returns to idle");
 return calls;
}
const expectedRejection={options:[true],checkpoints:0,saves:0,decodes:0,errors:[DUP]};
const refused=await observeEditorOpen(duplicate);
assert.deepEqual(refused,expectedRejection,"duplicate editor open rejects before checkpoint, save or decode");
const accepted=await observeEditorOpen(unique);
assert.deepEqual(accepted,{options:[true],checkpoints:1,saves:1,decodes:3,errors:[fixtureStop]},
 "valid editor open decodes originals and clean sidecar before checkpoint and candidate save");
// Remove exactly the real editor opt-in. The otherwise identical path then
// decodes the duplicate and reaches the checkpoint; unrelated failures must
// not count as a killed mutant. The sentinel prevents actual publication.
const withoutOptIn=openerSource.replace(localStorageLine,"");
assert.notEqual(withoutOptIn,openerSource);
const regressed=await observeEditorOpen(duplicate,withoutOptIn);
assert.deepEqual(regressed,{...accepted,options:[undefined]},
 "mutation must reach the exact unsafe work that the editor guard prevents");
assert.throws(()=>assert.deepEqual(regressed,expectedRejection),{code:"ERR_ASSERTION"});
assert.deepEqual(await dbSnapshot(),noMutation);

const draft=await current.loadProjectById(p.id);
draft.chapters[1].pages[0].id="a";
draft.chapters[1].activePageId=draft.activeId="a";
await rejected(current.persistProject(draft));
assert.deepEqual(await dbSnapshot(),noMutation);
const pending=await current.loadProjectById(p.id);
pending.chapters[1].pages[0]={id:"a",pending:true};
await rejected(current.persistProject(pending));
assert.deepEqual(await dbSnapshot(),noMutation);
const untouched=await current.loadProjectById(p.id);
assert.deepEqual(await shape(untouched),good);
await checkPortable(await current.exportWorkspaceProject(draft),["a","a"]);
assert.deepEqual(await dbSnapshot(),noMutation);
assert.deepEqual((await shape(await current.importWorkspaceProject(duplicate,decode))).original,expected);

// Valid ID-less placeholders remain storage-compatible; #32 emits IDs only
// in backups, not in or onto the source workspace.
untouched.chapters[1].pages.push({pending:true},{pending:true,id:null},{pending:true,id:""});
await current.persistProject(untouched);
const resumed=await current.loadProjectById(p.id);
assert.deepEqual(resumed.chapters[1].pages.slice(1).map(r=>r.id),[undefined,null,""]);
await checkPortable(await current.exportWorkspaceProject(resumed),["a","b"]);
assert.deepEqual(resumed.chapters[1].pages.slice(1).map(r=>r.id),[undefined,null,""]);
console.log(`PASS ${pairs} bounded explicit-ID arrays, ${allowed} admits, ${blocked} rejects, chapter-only guard killed in ${mutants} states; distinct/duplicate storage, editor checkpoints, portable backups and legacy placeholders verified. Editor entry-point positive and duplicate witnesses passed; removing only the live opt-in reproduced the unsafe path and was rejected.`);
