
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {deflateSync} from "node:zlib";
import JSZip from "jszip";
import {exportProject, importProject, preflightProjectExportPages} from "../../src/project.js";
import {exportWorkspaceProject, importWorkspaceProject} from "../../src/workspace.js";
import {hydrateProject, makeChapter, makeProject, withLegacyPendingExportIds} from "../../src/workspace-model.js";

assert.equal(JSZip.version,"3.10.2");
const priorZip=globalThis.JSZip,priorReader=globalThis.FileReader;
globalThis.JSZip=JSZip;
globalThis.FileReader=class {
 readAsArrayBuffer(blob){blob.arrayBuffer().then(result=>this.onload({target:{result}}),err=>this.onerror(err));}
};
const png=(rgb,w=12,h=16)=>{
 const be=n=>Buffer.from([n>>>24,n>>>16,n>>>8,n]);
 const part=(tag,bytes)=>{
  const data=Buffer.concat([Buffer.from(tag,"ascii"),bytes]);
  let crc=0xffffffff;
  for(const bit of data){crc^=bit;for(let i=0;i<8;i++)crc=(crc>>>1)^(0xedb88320&-(crc&1));}
  return Buffer.concat([be(bytes.length),data,be((crc^0xffffffff)>>>0)]);
 };
 const rows=Buffer.alloc(h*(1+4*w));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)rows.set([...rgb,255],y*(1+4*w)+1+4*x);
 return new Uint8Array(Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
  part("IHDR",Buffer.concat([be(w),be(h),Buffer.from([8,6,0,0,0])])),part("IDAT",deflateSync(rows)),part("IEND",Buffer.alloc(0))]));
};
const original=png([198,12,47]),pencil=png([252,242,218]),other=png([37,65,233]),last=png([21,153,64]);
const expectDecode=async blob=>{
 const arr=new Uint8Array(await blob.arrayBuffer());
 assert.ok([original,pencil,other,last].some(expected=>arr.length===expected.length&&arr.every((v,i)=>v===expected[i])));
 const ihdr=new DataView(arr.buffer,arr.byteOffset,arr.byteLength);
 return {width:ihdr.getUint32(16),height:ihdr.getUint32(20)};
};
const makeBlob=bytes=>new Blob([bytes],{type:"image/png"});
const page=(id,bytes,rest={})=>({
 id,name:"synthetic",width:12,height:16,mime:"image/png",regions:[],imageBlob:makeBlob(bytes),cleanBlob:null,
 keepOriginal:false,pending:false,...rest,
});
const zip=async value=>JSZip.loadAsync(await value.arrayBuffer(),{checkCRC32:true});
const meta=async archive=>JSON.parse(await archive.file("project.json").async("string"));
const bytes=async blob=>new Uint8Array(await blob.arrayBuffer());
const marker={id:"region-1",x:2,y:3,w:5,h:7,rot:0,shape:"rect",cls:"text_bubble",text:"translated",source:"source",
 style:{eraseMode:"text"},bubble:{x:1,y:2,w:8,h:9}};
const ready=makeChapter({id:"chapter-one",title:"chapter 1"}), second=makeChapter({id:"chapter-two"});
const waiting=makeChapter({id:"chapter-pending"});
ready.pages=[
 page("cover",original,{regions:[marker],cleanBlob:makeBlob(pencil),keepOriginal:true}),
 {id:"waiting",pending:true,imageBlob:null},
 page("cover.clean",other,{mime:undefined}),
];
ready.activePageId="cover.clean";
second.pages=[page("cover",last)]; // IDs repeat across chapters, not within either chapter.
waiting.pages=[{id:"future",pending:true,imageBlob:null}];
const project=makeProject({id:"workspace-1",name:"Workspace",chapters:[ready,second,waiting]});
project.activeId="cover.clean";

const acceptedOriginalPaths=["images/page-000001.original.png","images/page-000002.original.png"];
async function verifySerialized(exportFn=exportWorkspaceProject){
 const backup=await exportFn(project),outer=await zip(backup),manifest=await meta(outer);
 assert.equal(manifest.version,3);assert.equal(manifest.app,"manga-translator");
 assert.equal(manifest.activeChapterId,"chapter-one");assert.equal(manifest.activeId,"cover.clean");
 assert.deepEqual(manifest.chapters.map(c=>c.chapterFile),["chapters/0001.mtproj","chapters/0002.mtproj",null]);
 assert.deepEqual(manifest.chapters[0].pages.map(p=>[p.id,Boolean(p.pending)]),
  [["cover",false],["waiting",true],["cover.clean",false]]);
 const inner=await JSZip.loadAsync(await outer.file(manifest.chapters[0].chapterFile).async("uint8array"),{checkCRC32:true});
 const chapter=await meta(inner);
 assert.equal(chapter.version,1);assert.equal(chapter.activeId,"cover.clean");
 assert.deepEqual(chapter.pages.map(p=>[p.id,p.mime]),[["cover","image/png"],["cover.clean","image/png"]]);
 const expected=chapter.pages.flatMap((p,i)=>[
  [p.imageFile,i===0?original:other,acceptedOriginalPaths[i]],...(i===0?[[p.cleanFile,pencil,"images/page-000001.clean.png"]]:[]),
 ]);
 const touched=new Set();
 for(const [actual,data,name] of expected){
  assert.equal(actual,name,"manifest role must use its assigned portable key");
  assert.ok(!touched.has(actual),"original/clean roles must never share a key");
  touched.add(actual);
  assert.deepEqual(await inner.file(actual).async("uint8array"),data,"original/clean bytes must independently match intended roles");
 }
 assert.equal(chapter.pages[1].cleanFile,null);
 assert.deepEqual(Object.keys(inner.files).filter(key=>!inner.files[key].dir&&key!=="project.json").sort(),[...touched].sort());

 const restored=await importWorkspaceProject(backup,expectDecode);
 assert.equal(restored.activeChapterId,"chapter-one");assert.equal(restored.activeId,"cover.clean");
 assert.deepEqual(restored.chapters[0].pages.map(p=>[p.id,Boolean(p.pending)]),
  [["cover",false],["waiting",true],["cover.clean",false]]);
 assert.equal(restored.chapters[0].pages[0].regions[0].source,marker.source);
 assert.equal(restored.chapters[0].pages[0].regions[0].text,marker.text);
 assert.deepEqual(restored.chapters[0].pages[0].regions[0].bubble,marker.bubble);
 assert.equal(restored.chapters[0].pages[0].keepOriginal,true);
 assert.equal(restored.chapters[0].pages[2].imageBlob.type,"image/png");
 for(const [p,data] of [[restored.chapters[0].pages[0].imageBlob,original],[restored.chapters[0].pages[0].cleanBlob,pencil],
  [restored.chapters[0].pages[2].imageBlob,other],[restored.chapters[1].pages[0].imageBlob,last]])
  assert.deepEqual(await bytes(p),data);
 assert.equal(restored.chapters[2].pages[0].pending,true);
 return backup;
}

async function historicalFixture(){
 const old=new JSZip();
 old.file("images/legacy-id.png",original);
 old.file("images/legacy-id.clean.png",pencil);
 old.file("project.json",JSON.stringify({version:1,app:"manga-translator",activeId:"legacy-id",pages:[{
  id:"legacy-id",mime:"image/png",regions:[marker],keepOriginal:true,imageFile:"images/legacy-id.png",cleanFile:"images/legacy-id.clean.png",
 }]}));
 const legacy=await old.generateAsync({type:"blob",compression:"DEFLATE"});
 const standalone=await importProject(legacy,expectDecode);
 assert.equal(standalone.pages[0].id,"legacy-id");
 assert.deepEqual(await bytes(standalone.pages[0].cleanBlob),pencil);
 const oldWorkspace=new JSZip();
 oldWorkspace.file("chapters/0001.mtproj",legacy);
 oldWorkspace.file("project.json",JSON.stringify({version:2,app:"manga-translator",activeChapterId:"last-old",activeId:"legacy-id",chapters:[{
  id:"last-old",kind:"manual",pages:[{id:"legacy-id",pending:false},{id:"legacy-pending",pending:true}],
  chapterFile:"chapters/0001.mtproj",activePageId:"legacy-id",
 }]}));
 const restored=await importWorkspaceProject(await oldWorkspace.generateAsync({type:"blob"}),expectDecode);
 assert.deepEqual(restored.chapters[0].pages.map(p=>[p.id,Boolean(p.pending)]),[["legacy-id",false],["legacy-pending",true]]);
 assert.deepEqual(await bytes(restored.chapters[0].pages[0].imageBlob),original);
}

const labelledImages=[
 {value:makeBlob(original),valid:true},
 {value:null,valid:false},
 {value:new Blob([],{type:"image/png"}),valid:false},
 {value:{size:9},valid:false},
];
const labelledClean=[{value:null,valid:true},...labelledImages.filter(c=>c.value!==null)];
function verifyModel(plan){
 let count=0;
 // Fixture labels are specified independently of the implementation/Blob check.
 for(const allowPending of [false,true]) for(const firstPending of [false,true]) for(const secondPending of [false,true])
 for(const ids of [["a","b"],["a","a"],["","b"],["a",null]])for(const fst of labelledImages)for(const snd of labelledImages)
 for(const cl of labelledClean){
  const fixtures=[{id:ids[0],pending:firstPending,imageBlob:fst.value,cleanBlob:cl.value},
    {id:ids[1],pending:secondPending,imageBlob:snd.value,cleanBlob:null}];
  const admitted=firstPending&&allowPending,resumed=secondPending&&allowPending;
  const wanted=ids[0]===""?"export-page-id":!admitted&&!fst.valid?"export-original-blob":
   !admitted&&!cl.valid?"export-clean-blob":ids[1]===null||ids[1]===ids[0]?"export-page-id":
   !resumed&&!snd.valid?"export-original-blob":null;
  if(wanted)assert.throws(()=>plan(fixtures,{allowPending}),{code:wanted});
  else assert.deepEqual(plan(fixtures,{allowPending}).map(p=>p.id),fixtures.filter(p=>!allowPending||!p.pending).map(p=>p.id));
  count++;
 }
 return count;
}

async function mutate(relative,search,replace){
 const url=new URL(relative,import.meta.url);
 const source=await readFile(url,"utf8");
 assert.equal(source.split(search).length,2,"targeted mutation anchor drift");
 return import("data:text/javascript,"+encodeURIComponent(source.replace(search,replace)
  .replace(/from\s+"(\.\/[^"]+)"/g,(_all,p)=>"from "+JSON.stringify(new URL(p,url).href))));
}
const legacyTruthy=[true,"yes","false","0",1,-1,[],{}];
const legacyFalsy=[false,"",0,null,undefined];
function verifyPendingHydration(hydrate){
 let cases=0;
 for(const [values,wanted] of [[legacyTruthy,true],[legacyFalsy,false]])for(const value of values){
  const raw={chapters:[{id:"legacy",pages:[{id:"fixture",pending:value}]}]};
  const result=hydrate(raw).chapters[0].pages[0];
  assert.equal(result.pending,wanted,"legacy placeholder truthiness must become canonical boolean");
  assert.equal(raw.chapters[0].pages[0].pending,value,"hydration must not modify source metadata");
  assert.equal(hydrate({chapters:[{id:"legacy",pages:[result]}]}).chapters[0].pages[0].pending,wanted);
  cases++;
 }
 return cases;
}
async function legacyPendingRoundTrip(backup){
 let cases=0;
 for(const oldPending of legacyTruthy)for(const oldLoaded of legacyFalsy){
  const input=await zip(backup),manifest=await meta(input);
  manifest.chapters[0].pages[0].pending=oldLoaded;
  manifest.chapters[0].pages[1].pending=oldPending;
  input.file("project.json",JSON.stringify(manifest));
  const restored=await importWorkspaceProject(await input.generateAsync({type:"blob"}),expectDecode);
  const [loaded,waiting]=restored.chapters[0].pages;
  assert.equal(loaded.pending,false);
  assert.equal(waiting.pending,true);
  assert.equal(waiting.imageBlob,null);
  const rewritten=await zip(await exportWorkspaceProject(restored)),decoded=await meta(rewritten);
  assert.deepEqual(decoded.chapters[0].pages.map(p=>[p.id,p.pending]),
   [["cover",false],["waiting",true],["cover.clean",false]]);
  const inner=await JSZip.loadAsync(await rewritten.file("chapters/0001.mtproj").async("uint8array"),{checkCRC32:true});
  assert.deepEqual((await meta(inner)).pages.map(p=>p.id),["cover","cover.clean"]);
  assert.deepEqual(await bytes(loaded.imageBlob),original);
  loaded.imageBlob=null;
  await assert.rejects(()=>exportWorkspaceProject(restored),{code:"export-original-blob"});
  cases++;
 }
 return cases;
}
// Exhaust a bounded family with known collision-prefix lengths. Existing IDs
// are reserved even when they appear in a later chapter. The oracle is the
// first missing member of an explicitly constructed consecutive prefix.
function verifyLegacyIdPlan(plan){
 let cases=0;
 for(const missing of [undefined,null,""])for(const prefix of [0,1,2,3])
 for(const secondMissing of [undefined,null,""])for(const occupied of [false,true]){
  const first={pending:true,id:missing,readerPageId:"r1",readerIndex:0};
  const second={pending:true,id:secondMissing,readerPageId:"r2",readerIndex:1};
  const existing=Array.from({length:prefix},(_v,i)=>({
   id:i===0?"legacy-pending:1:1":`legacy-pending:1:1:${i}`,pending:true,
  }));
  if(occupied)existing.push({id:"legacy-pending:1:2",pending:true});
  const chapters=[{pages:[first,second]},{pages:existing}];
  const before=structuredClone(chapters);
  const ids=[prefix===0?"legacy-pending:1:1":`legacy-pending:1:1:${prefix}`,
   occupied?"legacy-pending:1:2:1":"legacy-pending:1:2"];
  const prepared=plan(chapters);
  assert.deepEqual(prepared[0].pages,[{...first,id:ids[0]},{...second,id:ids[1]}]);
  assert.deepEqual(prepared[1].pages,existing);
  assert.equal(new Set(prepared.flatMap(c=>c.pages.map(p=>p.id))).size,2+existing.length);
  assert.deepEqual(chapters,before,"export must not mutate source");
  assert.deepEqual(plan(chapters),prepared,"same input must assign same IDs");
  assert.deepEqual(plan(prepared),prepared,"repair is idempotent");
  cases++;
 }
 // These are deliberately not repairable: preserve them for strict preflight.
 for(const broken of [
  {pending:false},{pending:true,id:7},{pending:true,imageBlob:makeBlob(original)},
  {pending:true,cleanBlob:makeBlob(pencil)},{pending:true,id:"existing"},
 ]){
  const input=[{pages:[broken]}];
  assert.deepEqual(plan(input),input);
  cases++;
 }
 return cases;
}

async function legacyIdRoundTrip(backup, oldReader){
 let cases=0;
 for(const missing of [undefined,null,""])for(const pending of legacyTruthy){
  const outer=await zip(backup), manifest=await meta(outer);
  const placeholder=manifest.chapters[0].pages[1];
  placeholder.pending=pending;
  placeholder.id=missing;
  placeholder.readerPageId="reader-gap";
  placeholder.readerIndex=1;
  const collision="legacy-pending:1:2";
  const later=manifest.chapters[1];
  later.pages[0].id=collision;
  later.activePageId=collision;
  later.pages.push({id:collision+":1",pending:true});
  const laterInner=await JSZip.loadAsync(await outer.file(later.chapterFile).async("uint8array"));
  const laterManifest=await meta(laterInner);
  laterManifest.pages[0].id=collision;
  laterManifest.activeId=collision;
  laterInner.file("project.json",JSON.stringify(laterManifest));
  outer.file(later.chapterFile,await laterInner.generateAsync({type:"blob"}));
  manifest.chapters[2].pages=[{pending:true,id:null,readerPageId:"only-gap"},
   {pending:true,id:""}];
  outer.file("project.json",JSON.stringify(manifest));
  const historical=await outer.generateAsync({type:"blob"});
  if(oldReader){
   // The historical reader predates the v3 gate; give it an otherwise
   // identical v2 manifest so its legacy ID-repair behavior remains covered.
   const oldArchive=await JSZip.loadAsync(historical);
   const oldManifest=await meta(oldArchive);
   oldManifest.version=2;
   oldArchive.file("project.json",JSON.stringify(oldManifest));
   const legacy=await oldReader.importWorkspaceProject(
    await oldArchive.generateAsync({type:"blob"}),expectDecode);
   assert.equal(legacy.chapters[0].pages[1].id,missing);
   assert.equal(Boolean(legacy.chapters[0].pages[1].pending),true);
  }
  const restored=await importWorkspaceProject(historical,expectDecode);
  assert.equal(restored.chapters[0].pages[1].id,missing);
  assert.equal(restored.chapters[0].pages[1].pending,true);
  const metadataSnapshot=()=>JSON.stringify(restored.chapters.map(c=>({...c,pages:c.pages.map(
   ({imageBlob,cleanBlob,thumb,...p})=>p)})));
  const refs=()=>restored.chapters.flatMap(c=>c.pages.flatMap(p=>[p.imageBlob,p.cleanBlob,p.thumb]));
  const before=metadataSnapshot(),beforeRefs=refs();
  const rewritten=await exportWorkspaceProject(restored);
  const after=await meta(await zip(rewritten));
  const expected=[["cover",collision+":2","cover.clean"],[collision,collision+":1"],
   ["legacy-pending:3:1","legacy-pending:3:2"]];
  assert.deepEqual(after.chapters.map(c=>c.pages.map(p=>p.id)),expected);
  assert.deepEqual(after.chapters.map(c=>c.pages.map(p=>p.pending)),[[false,true,false],[false,true],[true,true]]);
  assert.equal(after.chapters[2].chapterFile,null);
  assert.equal(after.activeChapterId,"chapter-one");assert.equal(after.activeId,"cover.clean");
  assert.equal(metadataSnapshot(),before);
  assert.ok(refs().every((ref,i)=>ref===beforeRefs[i]));
  const repeat=await meta(await zip(await exportWorkspaceProject(restored)));
  assert.deepEqual(repeat.chapters,after.chapters);
  for(const reader of [importWorkspaceProject,...(oldReader?[oldReader.importWorkspaceProject]:[])]){
   let input=rewritten;
   if(reader!==importWorkspaceProject){
    // The pre-gate reader predates v3; give it an otherwise identical v2
    // manifest so its legacy ID-repair behavior remains covered.
    const oldArchive=await zip(rewritten);
    const oldManifest=await meta(oldArchive);
    oldManifest.version=2;
    oldArchive.file("project.json",JSON.stringify(oldManifest));
    input=await oldArchive.generateAsync({type:"blob"});
   }
   const reopened=await reader(input,expectDecode);
   assert.deepEqual(reopened.chapters.map(c=>c.pages.map(p=>p.id)),expected);
   const gap=reopened.chapters[0].pages[1];
   assert.equal(gap.imageBlob,null);assert.equal(gap.readerPageId,"reader-gap");assert.equal(gap.readerIndex,1);
   assert.equal(reopened.activeId,"cover.clean");
   assert.equal(reopened.chapters[0].pages[0].regions[0].text,marker.text);
   for(const [p,data] of [[reopened.chapters[0].pages[0].imageBlob,original],
    [reopened.chapters[0].pages[0].cleanBlob,pencil],
    [reopened.chapters[0].pages[2].imageBlob,other],[reopened.chapters[1].pages[0].imageBlob,last]])
    assert.deepEqual(await bytes(p),data);
  }
  cases++;
 }
 return cases;
}

function invalidWorkspace(value){
 const good=makeChapter({id:"valid"}),bad=makeChapter({id:"bad"});
 good.pages=[page("present",original)];
 bad.pages=[page("kept",last),page("broken",other,{imageBlob:value})];
 return makeProject({chapters:[good,bad]});
}
try{
 assert.equal(verifyModel(preflightProjectExportPages),2048);
 const backup=await verifySerialized();
 assert.equal(verifyPendingHydration(hydrateProject),13);
 assert.equal(await legacyPendingRoundTrip(backup),40);
 await historicalFixture();
 assert.equal(verifyLegacyIdPlan(withLegacyPendingExportIds),77);
 let previousWorkspace;
 // Optional full old-loader/new-archive cross-check using the unchanged checked-out graph.
 if(process.env.MANGA_HISTORICAL_READER){
  const root=resolve(process.env.MANGA_HISTORICAL_READER,"src");
  for(const [file,gitBlob] of [
   ["project.js","4c373d6ee50a6f25a7ab2313a2d92062a07d2c9f"],
   ["workspace.js","f4f3479ffcf927cc3bd110014c4c9c669e8a4f0b"],
  ]){
   const content=await readFile(resolve(root,file));
   assert.equal(createHash("sha1").update("blob "+content.length+"\0").update(content).digest("hex"),gitBlob);
  }
  previousWorkspace=await import(pathToFileURL(resolve(root,"workspace.js")));
  const previousProject=await import(pathToFileURL(resolve(root,"project.js")));
  const before=await zip(backup);
  const inner=await before.file("chapters/0001.mtproj").async("uint8array");
  const legacy=await previousProject.importProject(new Blob([inner]),expectDecode);
  assert.equal(legacy.activeId,"cover.clean");
  let oldRejected=false;
  try{
   await previousWorkspace.importWorkspaceProject(backup,expectDecode);
  }catch{ oldRejected=true; }
  assert.equal(oldRejected,true,"historical reader must reject v3 workspace instead of reporting zero pages");
  for(const [p,data] of [[legacy.pages[0].imageBlob,original],
   [legacy.pages[0].cleanBlob,pencil],[legacy.pages[1].imageBlob,other]])assert.deepEqual(await bytes(p),data);
  console.log("Verified unchanged historical readers: v3 is gated, v2 ID repair and legacy chapter import still pass.");
 }
 assert.equal(await legacyIdRoundTrip(backup,previousWorkspace),24);
 const validWorkspaceVersion=await meta(await zip(backup));assert.equal(validWorkspaceVersion.version,3);
 // A rejected later chapter must not touch the ZIP constructor at all.
 let opened=0;
 globalThis.JSZip=class {constructor(){opened++;throw Error("bag must be validated before creating a ZIP");}};
 try{
  for(const original of [null,new Blob([]),{size:9}])
   await assert.rejects(()=>exportWorkspaceProject(invalidWorkspace(original)),{code:"export-original-blob"});
  const duplicate=invalidWorkspace(makeBlob(last));duplicate.chapters[1].pages[1].id="kept";
  await assert.rejects(()=>exportWorkspaceProject(duplicate),{code:"export-page-id"});
  for(const broken of [
   {pending:false,id:undefined},{pending:true,id:7},{pending:true,id:null,imageBlob:makeBlob(original)},
   {pending:true,id:"",cleanBlob:makeBlob(pencil)},{pending:true,id:"kept"},
  ]){
   const invalid=invalidWorkspace(makeBlob(last));
   invalid.chapters[1].pages[1]={...broken};
   await assert.rejects(()=>exportWorkspaceProject(invalid),{code:"export-page-id"});
  }
  assert.equal(opened,0);
 }finally{globalThis.JSZip=JSZip;}

 const noOriginalGuard=await mutate("../../src/project.js",
  "if (!(page.imageBlob instanceof Blob) || page.imageBlob.size === 0) {","if (false) {");
 assert.throws(()=>verifyModel(noOriginalGuard.preflightProjectExportPages),{code:"ERR_ASSERTION"});
 const cleanAlias=await mutate("../../src/project.js",
  'cleanFile = stem + ".clean.png";','cleanFile = stem + ".original." + zipExt(mime);');
 const wrong=await zip(await cleanAlias.exportProject({pages:ready.pages.filter(p=>!p.pending)}));
 const wrongManifest=await meta(wrong);
 assert.equal(wrongManifest.pages[0].imageFile,wrongManifest.pages[0].cleanFile);
 assert.notDeepEqual(await wrong.file(wrongManifest.pages[0].imageFile).async("uint8array"),original);
 const silentlyOmit=await mutate("../../src/workspace.js",
  "preflightProjectExportPages(chapter.pages, { chapter: index + 1, allowPending: true, ocrSettings: meta.settings }));",
  "chapter.pages.filter(page => !page.pending && page.imageBlob));");
 const failedBackup=await silentlyOmit.exportWorkspaceProject(invalidWorkspace(null));
 await assert.rejects(()=>importWorkspaceProject(failedBackup,expectDecode),/Thiếu ảnh gốc của chương 2/);
 const rawPending=await mutate("../../src/workspace-model.js",
  "pending: Boolean(page.pending),","pending: page.pending,");
 assert.throws(()=>verifyPendingHydration(rawPending.hydrateProject),{code:"ERR_ASSERTION"});
 const noRepair=await mutate("../../src/workspace.js",
  "withLegacyPendingExportIds(project.chapters)","project.chapters");
 const legacyProject=makeProject({chapters:[{...waiting,pages:[{pending:true}]}]});
 await assert.rejects(()=>noRepair.exportWorkspaceProject(legacyProject),{code:"export-page-id"});
 const noReservation=await mutate("../../src/workspace-model.js",
  'if (typeof page?.id === "string" && page.id.length) used.add(page.id);',"void page;");
 assert.throws(()=>verifyLegacyIdPlan(noReservation.withLegacyPendingExportIds),{code:"ERR_ASSERTION"});
 const noPendingGuard=await mutate("../../src/workspace-model.js",
  "page?.pending !== true || ","");
 assert.throws(()=>verifyLegacyIdPlan(noPendingGuard.withLegacyPendingExportIds),{code:"ERR_ASSERTION"});
 console.log("2048 admission states, 13 placeholder states, 40 legacy marker and 24 missing-ID native round trips, 77 allocation cases, seven defective-export controls passed.");
}finally{
 if(priorZip===undefined)delete globalThis.JSZip;else globalThis.JSZip=priorZip;
 if(priorReader===undefined)delete globalThis.FileReader;else globalThis.FileReader=priorReader;
}
