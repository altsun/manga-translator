import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import JSZip from "jszip";
import { deflateSync, inflateSync } from "node:zlib";
import { captureSinglePage, verifySinglePageRasters } from "../../src/single-page-export.js";
import { makeProject, makeChapter, createReaderProject, createOrAppendReaderChapter, fillReaderPage } from "../../src/workspace-model.js";
import { exportWorkspaceProject, importWorkspaceProject } from "../../src/workspace.js";
import { createSaveIndicator } from "../../src/save-indicator.js";
globalThis.JSZip = JSZip;
globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then(result => this.onload({target:{result}}), err => this.onerror(err)); }
};
const bytes = async b => Array.from(new Uint8Array(await b.arrayBuffer()));
const raster = n => {
  const be = n => Buffer.from([n>>>24,n>>>16,n>>>8,n]);
  const chunk = (tag,data) => {
    const payload=Buffer.concat([Buffer.from(tag),data]);
    let crc=0xffffffff;
    for(const bit of payload){crc^=bit;for(let i=0;i<8;i++)crc=(crc>>>1)^(0xedb88320&-(crc&1));}
    return Buffer.concat([be(data.length),payload,be((crc^0xffffffff)>>>0)]);
  };
  const rows=Buffer.alloc(16*(1+4*12));
  for(let y=0;y<16;y++)for(let x=0;x<12;x++)rows.set([n,n+1,0,255],y*49+1+x*4);
  return new Blob([Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
    chunk("IHDR",Buffer.concat([be(12),be(16),Buffer.from([8,6,0,0,0])])),
    chunk("IDAT",deflateSync(rows)),chunk("IEND",Buffer.alloc(0))])],{type:"image/png"});
};
const decode=async blob=>{
  const buf=Buffer.from(await blob.arrayBuffer());
  assert.equal(buf.subarray(1,4).toString(),"PNG");
  const width=buf.readUInt32BE(16),height=buf.readUInt32BE(20);
  const rows=inflateSync(buf.subarray(41,41+buf.readUInt32BE(33)));
  assert.equal(rows.length,height*(1+width*4));
  return {width,height};
};
function makeFixture() {
  const a = makeChapter({id:"a", title:"First", number:1});
  const b = makeChapter({id:"b", title:"Second", number:2});
  a.pages = [{id:"a1", name:"secret-other-page", imageBlob:raster(11), regions:[], width:12,height:16}];
  b.pages = [{id:"b1",name:"selected",imageBlob:raster(21),cleanBlob:raster(31),width:12,height:16,
    sourceUrl:"https://example.invalid/private",brushMask:{strokes:[{size:8,pts:[[1,2]]}]},
    regions:[{id:"r1",shape:"rect",x:1,y:2,w:3,h:4,text:"translated",source:"ocr",style:{eraseMode:"text"}}],
    cleanupReviewRecoveryOmitted:true,cleanupReviewHistoryLost:true},
    {id:"b2",name:"secret-other-page-2",imageBlob:raster(41),regions:[],width:12,height:16}];
  const p = makeProject({id:"private-project-id",name:"private-project-name",chapters:[a,b]});
  p.activeChapterId="b"; p.activeId="b1";
  p.glossary=[{text:"secret-glossary"}];p.tm=[{source:"secret-tm"}];
  p.settings.geminiModel="secret-model";p.settings.transDir="vi-en";
  return p;
}
// Independent literal admission table: exact selected page or refuse;
// no fallback by position, and no ambiguous global page identity.
let decisions=0, admitted=0;
for (const chapter of ["a","b","missing"])
for (const selected of ["a1","b1","b2","missing"])
for (const duplicate of [false,true])
for (const pending of [false,true])
for (const retry of [false,true]) {
  const p=makeFixture();p.activeChapterId=chapter;p.activeId=selected;
  const target=p.chapters.flatMap(c=>c.pages).find(x=>x.id===selected);
  if(target){target.pending=pending; target.cleanupRetryPending=retry;}
  if(duplicate)p.chapters[0].pages.push({...p.chapters[1].pages[0]});
  const expected=(!duplicate&&!pending&&!retry)&&
    ((chapter==="a"&&selected==="a1")||(chapter==="b"&&["b1","b2"].includes(selected)));
  let result, error;
  try {result=captureSinglePage(p);} catch(e){error=e;}
  assert.equal(Boolean(result),expected,JSON.stringify({chapter,selected,duplicate,pending,retry,error:error?.code}));
  if(result){admitted++;assert.equal(result.snapshot.chapters.length,1);assert.equal(result.snapshot.chapters[0].pages.length,1);assert.equal(result.snapshot.activeId,selected);}
  decisions++;
}
assert.equal(admitted,3);
const project=makeFixture();
const before=JSON.stringify(project);
const cap=captureSinglePage(project);
assert.equal(cap.isCurrent(project),true);
await verifySinglePageRasters(cap.snapshot,decode);
await assert.rejects(verifySinglePageRasters(cap.snapshot,async()=>({width:99,height:16})),/single-page-original-dimensions/);
const zip=await exportWorkspaceProject(cap.snapshot);
const archive=await JSZip.loadAsync(await zip.arrayBuffer(),{checkCRC32:true});
const manifest=JSON.parse(await archive.file("project.json").async("string"));
assert.equal(manifest.id===project.id,false);
assert.equal(manifest.chapters.length,1);
assert.equal(manifest.chapters[0].pages.length,1);
assert.equal(manifest.chapters[0].id,"b");
assert.equal(manifest.chapters[0].pages[0].id,"b1");
assert.equal(manifest.chapters[0].readerPageIds.length,0);
assert.equal(manifest.settings.transDir,"vi-en");
for(const hidden of ["secret-other-page","secret-glossary","secret-tm","secret-model","private-project-id","private-project-name","example.invalid"])
  assert.equal(JSON.stringify(manifest).includes(hidden),false);
const nested=await JSZip.loadAsync(await archive.file("chapters/0001.mtproj").async("uint8array"),{checkCRC32:true});
const nestedManifest=JSON.parse(await nested.file("project.json").async("string"));
assert.deepEqual(await nested.file("images/page-000001.original.png").async("uint8array"),new Uint8Array(await raster(21).arrayBuffer()));
assert.deepEqual(await nested.file("images/page-000001.clean.png").async("uint8array"),new Uint8Array(await raster(31).arrayBuffer()));
assert.equal(nestedManifest.pages.length,1);
assert.equal(JSON.stringify(nestedManifest).includes("secret-other-page"),false);
const result=await importWorkspaceProject(zip,decode,{forLocalStorage:true});
assert.equal(result.chapters.length,1);
assert.equal(result.pages.length,1);
assert.deepEqual(await bytes(result.pages[0].imageBlob),await bytes(raster(21)));
assert.deepEqual(await bytes(result.pages[0].cleanBlob),await bytes(raster(31)));
assert.equal(result.pages[0].regions[0].text,"translated");
assert.equal(result.pages[0].regions[0].source,"ocr");
assert.deepEqual(result.pages[0].brushMask,{strokes:[{size:8,pts:[[1,2]]}]});
assert.equal(result.pages[0].cleanupReviewRecoveryOmitted,true);
assert.equal(result.pages[0].cleanupReviewHistoryLost,true);
assert.equal(JSON.stringify(project),before);
for (const change of [
  p=>p.activeId="b2", p=>p.activeChapterId="a",
  p=>p.pages[0].regions[0].text="changed",
  p=>p.pages[0].imageBlob=raster(21),p=>p.pages[0].cleanBlob=raster(31),
  p=>p.pages[0].cleanupReviewRecoveryDeferred=true,
  p=>p.settings.transDir="en-vi"
]) {
  const p=makeFixture();const c=captureSinglePage(p);change(p);assert.equal(c.isCurrent(p),false);
}
for (const recovery of ["cleanupReviewRecoveryDeferred","cleanupReviewRecoveryMissing","cleanupRetryPending"]) {
  const p=makeFixture(); p.pages[0][recovery]=true;
  assert.throws(()=>captureSinglePage(p),{code:"single-page-recovery-unavailable"});
}
const s=createSaveIndicator();s.activate(project);const generation=s.generation();
s.touch(project);assert.notEqual(s.generation(),generation);
assert.equal(s.view().unsaved,true);
console.log(`single-page export: ${decisions} bounded decisions, ${admitted} admitted, 0 FP/FN; ZIP roundtrip, 7 stale controls, 3 recovery refusals, generation witness passed`);

const source=await readFile(new URL("../../src/single-page-export.js",import.meta.url),"utf8");
const origin=new URL("../../src/",import.meta.url);
const mutationCases=[
 ["duplicate admission","  assertUniqueWorkspacePageIds(project.chapters);","",p=>p.chapters[0].pages.push({...p.pages[0]}),f=>f()],
 ["fallback active page","const matches = chapter.pages.filter(p => p.id === project.activeId);","const matches = chapter.pages.filter(p => p.id === project.activeId || project.activeId === 'missing' && p.id === 'b1');",p=>p.activeId="missing",f=>f()],
 ["historical recovery refusal","page.cleanupReviewRecoveryMissing || page.cleanupReviewRecoveryDeferred","false",p=>p.pages[0].cleanupReviewRecoveryDeferred=true,f=>f()],
];
for(const [name,from,to,change] of mutationCases){
 assert.ok(source.includes(from),name);
 const mutant=source.replace(from,to).replace(/from "(\.\/[^"]+)"/g,(_,rel)=>'from "'+new URL(rel,origin).href+'"');
 const {captureSinglePage:bad}=await import("data:text/javascript;base64,"+Buffer.from(mutant).toString("base64"));
 const p=makeFixture();change(p);
 assert.throws(()=>captureSinglePage(p),undefined,name);
 assert.doesNotThrow(()=>bad(p),undefined,name);
}
const mutated=source.replace("localChapter.pages = [selected];","localChapter.pages = [selected, ...project.chapters[0].pages];")
 .replace(/from "(\.\/[^"]+)"/g,(_,rel)=>'from "'+new URL(rel,origin).href+'"');
const bad=await import("data:text/javascript;base64,"+Buffer.from(mutated).toString("base64"));
assert.equal(captureSinglePage(makeFixture()).snapshot.chapters[0].pages.length,1);
assert.equal(bad.captureSinglePage(makeFixture()).snapshot.chapters[0].pages.length,2);
console.log("4 source-mutant witnesses: duplicate/fallback/recovery/leaked page detected");
const historyProject=makeFixture();
historyProject.pages[0].cleanManualStrokes=[{size:5,pts:[[1,1]]}];
const historical=await importWorkspaceProject(await exportWorkspaceProject(captureSinglePage(historyProject).snapshot),decode,{forLocalStorage:true});
assert.equal(historical.pages[0].cleanupReviewHistoryLost,true);
assert.equal(historical.pages[0].cleanupReviewRecoveryOmitted,true);
assert.deepEqual(await bytes(historical.pages[0].cleanBlob),await bytes(raster(31)));
assert.equal(historyProject.pages[0].cleanManualStrokes.length,1);
historyProject.pages[0].cleanBlob=null;
assert.throws(()=>captureSinglePage(historyProject),{code:"single-page-recovery-unavailable"});
console.log("historical brush provenance retained, unavailable raster refused");
function readerFixture(){
 const project=createReaderProject({readerUrl:"https://reader.example.invalid",mangaSlug:"private-series-slug",language:"vi",name:"private series"});
 const c=createOrAppendReaderChapter(project,{chapter:{id:"private-chapter-id",title:"private chapter title",number:17},
   readerPages:[{id:"private-reader-page-id",name:"private-reader-page-id.png",sourceUrl:"https://reader.example.invalid/private-image",mime:"image/png"},
    {id:"private-other-page-id",name:"unselected.png",mime:"image/png"}],fingerprint:"private-fingerprint"});
 fillReaderPage(c,0,{name:"private-reader-page-id.png",width:12,height:16,mime:"image/png",imageBlob:raster(21),cleanBlob:raster(31),
   sourceUrl:"https://reader.example.invalid/private-image",regions:[{id:"region-local",shape:"rect",x:1,y:2,w:3,h:4,text:"translation",source:"OCR",style:{eraseMode:"text"}}],
   brushMask:{strokes:[{size:8,pts:[[1,2]]}]},cleanupReviewRecoveryOmitted:true});
 project.activeChapterId=c.id;project.activeId=c.pages[0].id;
 return project;
}
const reader=readerFixture();
const readerIdentity=[reader.id,reader.sourceKey,reader.source.readerUrl,reader.source.mangaSlug,reader.chapters[0].id,
 reader.chapters[0].sourceId,reader.chapters[0].fingerprint,reader.pages[0].id,reader.pages[0].readerPageId,
 reader.pages[0].sourceUrl,reader.pages[0].name,reader.chapters[0].title,"private-other-page-id"];
const readerCapture=captureSinglePage(reader);
assert.equal(readerCapture.isCurrent(reader),true);
assert.notEqual(readerCapture.snapshot.activeId,reader.activeId);
assert.notEqual(readerCapture.snapshot.activeChapterId,reader.activeChapterId);
assert.equal(readerCapture.snapshot.chapters[0].kind,"manual");
assert.equal(readerCapture.snapshot.chapters[0].number,17);
async function readerArchiveOracle(snapshot){
 const blob=await exportWorkspaceProject(snapshot);
 const outer=await JSZip.loadAsync(await blob.arrayBuffer(),{checkCRC32:true});
 const inner=await JSZip.loadAsync(await outer.file("chapters/0001.mtproj").async("uint8array"),{checkCRC32:true});
 for(const manifest of [await outer.file("project.json").async("string"),await inner.file("project.json").async("string")]){
   for(const identity of readerIdentity)assert.ok(!manifest.includes(identity),"reader identity leaked");
   assert.ok(!manifest.includes('"readerPageId":')&&!manifest.includes('"readerIndex":'),"reader page fields leaked");
 }
 const restored=await importWorkspaceProject(blob,decode,{forLocalStorage:true});
 assert.notEqual(restored.activeId,reader.activeId);assert.notEqual(restored.activeChapterId,reader.activeChapterId);
 assert.equal(restored.chapters.length,1);assert.equal(restored.pages.length,1);
 assert.equal(restored.pages[0].regions[0].text,"translation");
 assert.deepEqual(await bytes(restored.pages[0].imageBlob),await bytes(raster(21)));
 assert.deepEqual(await bytes(restored.pages[0].cleanBlob),await bytes(raster(31)));
 assert.equal(restored.pages[0].cleanupReviewRecoveryOmitted,true);
}
await readerArchiveOracle(readerCapture.snapshot);
for(const modify of [
 p=>p.pages[0].readerPageId="changed",
 p=>p.chapters[0].sourceId="changed",
 p=>p.pages[0].readerIndex=1,
 p=>p.pages[0].regions[0].extra={pageId:"unknown"},
 p=>p.pages[0].regions[0].extra=p.pages[0].readerPageId,
 p=>p.pages[0].transportMeta={unknown:"opaque"}
]){
 const p=readerFixture();const c=captureSinglePage(p);modify(p);assert.equal(c.isCurrent(p),false);
}
for(const modify of [
 p=>p.pages[0].regions[0].extra={pageId:"unknown"},
 p=>p.pages[0].regions[0].extra=p.pages[0].readerPageId,
 p=>p.pages[0].transportMeta={unknown:"opaque"},
]){
 const p=readerFixture();modify(p);
 assert.throws(()=>captureSinglePage(p),/single-page-(reader|unknown)-provenance/);
}
const readerMutated=source.replace("const reader = readerOrigin(project, chapter, page);","const reader = false;")
 .replace(/from "(\.\/[^"]+)"/g,(_,rel)=>'from "'+new URL(rel,origin).href+'"');
const badReader=await import("data:text/javascript;base64,"+Buffer.from(readerMutated).toString("base64"));
await assert.rejects(readerArchiveOracle(badReader.captureSinglePage(reader).snapshot),/reader identity leaked/);
console.log("real reader model: detached chapter/page/project IDs, 13 literal identity markers absent from both ZIP manifests, 6 stale/3 nested provenance controls, identity-detachment mutant rejected");