import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { importReaderChapter } from "../src/transfer-import.js";
import { TransferHttpError } from "../src/transfer-client.js";
import { createReaderProject, createOrAppendReaderChapter, fillReaderPage, switchChapter } from "../src/workspace-model.js";

const refused=Object.assign(new Error("fixture checkpoint refused"),{name:"QuotaExceededError"});
const chapterMeta={id:"chapter-two",title:"Second"};
const oldPrint="old fixture", nextPrint="new fixture";
const page={id:"ordinary-page",width:2,height:2,mime:"image/png"};
const makePage=()=>({name:"fixture.png",width:2,height:2,regions:[{text:"preserve the old edit"}]});
function fixture(withDestination=false){
 const project=createReaderProject({readerUrl:"https://reader.example",mangaSlug:"fixture",language:"vi"});
 const sibling=createOrAppendReaderChapter(project,{
  chapter:{id:"chapter-one",title:"First"},readerPages:[page],fingerprint:oldPrint,
 });
 fillReaderPage(sibling,0,makePage());
 let existing;
 if(withDestination){
  existing=createOrAppendReaderChapter(project,{chapter:chapterMeta,readerPages:[page],fingerprint:oldPrint});
  fillReaderPage(existing,0,makePage());
  existing.activePageId=existing.pages[0].id;
  existing.importedAt="2000-01-01T00:00:00Z";
 }
 switchChapter(project,sibling.id);
 return {project,sibling,existing};
}
function inputs(project, extra={}){
 return {
  project,chapterMeta,readerOrigin:"https://reader.example",token:"synthetic",
  loadChapter:async()=>({chapter:chapterMeta,pages:[page],fingerprint:nextPrint}),
  loadImage:async()=>new Blob(["fixture"]),makePage,
  persist:async()=>{},replaceExisting:true,...extra,
 };
}

for(const replacement of [false,true]){
 test((replacement?"replacement":"append")+" rolls back completely when the first local checkpoint refuses",async()=>{
  const {project,sibling,existing}=fixture(replacement);
  const prior=structuredClone(project),priorChapters=project.chapters,priorPages=existing?.pages;
  const effects=[];
  await assert.rejects(importReaderChapter(inputs(project,{
   persist:async()=>{effects.push("checkpoint");throw refused;},
   loadImage:async()=>{effects.push("image");throw Error("unexpected image");},
   onReplace:()=>effects.push("invalidate"),
  })),{name:"QuotaExceededError"});
  assert.deepEqual(effects,["checkpoint"]);
  assert.equal(project.chapters,priorChapters,"preserve the live chapter array identity");
  assert.equal(project.chapters[0],sibling,"unrelated chapter stays identical");
  assert.equal(existing?.pages,priorPages,"original page/region identity remains intact");
  assert.deepEqual(structuredClone(project),prior);
 });
}

test("the whole workspace is validated before admitting an ordinary new chapter",async()=>{
 const {project,sibling}=fixture(true);
 // Model previously ambiguous local metadata, not crafted Reader input.
 project.chapters[1].pages[0].id=sibling.pages[0].id;
 const prior=structuredClone(project),writes=[];
 await assert.rejects(importReaderChapter(inputs(project,{
  chapterMeta:{id:"chapter-three",title:"Third"},
  loadChapter:async()=>({chapter:{id:"chapter-three",title:"Third"},pages:[page],fingerprint:nextPrint}),
  persist:async()=>writes.push("write"),
 })),{code:"workspace-duplicate-page-id"});
 assert.deepEqual(writes,[]);
 assert.deepEqual(structuredClone(project),prior,"preflight did not mutate the live workspace");
});

test("confirmed replacement invalidates only after commit, and retains another chapter's edit",async()=>{
 const {project,sibling,existing}=fixture(true),unaffected={...structuredClone(sibling),activePageId:project.activeId};
 const oldPages=existing.pages,events=[];
 const r=await importReaderChapter(inputs(project,{
  persist:async()=>events.push("commit"),
  onReplace:old=>{assert.equal(old.pages,oldPages);assert.equal(old.fingerprint,oldPrint);events.push("invalidate");},
  loadImage:async()=>{events.push("image");return new Blob(["fixture"]);},
 }));
 assert.deepEqual(events,["commit","invalidate","image","commit","commit"]);
 assert.equal(r.status,"complete");
 assert.equal(r.chapter,existing);
 assert.deepEqual(sibling,unaffected,"other chapter preserved without remapping its pages");
});

test("a page write refusal restores the staged placeholder rather than leaving it falsely complete",async()=>{
 const {project}=fixture();
 let writes=0;
 const r=await importReaderChapter(inputs(project,{persist:async()=>{if(++writes===2)throw refused;}}));
 assert.equal(r.status,"partial");
 assert.equal(r.chapter.pages[0].pending,true);
 assert.equal(r.chapter.readerComplete,false);
 assert.equal(r.failed.length,1);
});

test("authoritative Reader denial happens before a chapter or image changes",async()=>{
 const {project}=fixture(),before=structuredClone(project),events=[];
 await assert.rejects(importReaderChapter(inputs(project,{
  loadChapter:async()=>{events.push("server");throw new TransferHttpError("fixture expired",410);},
  loadImage:async()=>{events.push("image");throw Error("unexpected");},
  persist:async()=>events.push("write"),
 })),{status:410});
 assert.deepEqual(events,["server"]);
 assert.deepEqual(structuredClone(project),before);
});

if(process.env.MANGA_READER_CHECKPOINT_REFERENCE){
 const old=(await import(pathToFileURL(process.env.MANGA_READER_CHECKPOINT_REFERENCE).href)).importReaderChapter;
 test("exact previous importer leaves live append/replacement altered after the identical ordinary refusal",async()=>{
  for(const replacement of [false,true]){
   const {project,existing}=fixture(replacement),before=structuredClone(project);
   let invalidated=0;
   await assert.rejects(old(inputs(project,{persist:async()=>{throw refused;},onReplace:()=>invalidated++})),
    {name:"QuotaExceededError"});
   assert.notDeepEqual(structuredClone(project),before);
   if(replacement){assert.equal(invalidated,1);assert.equal(existing.pages[0].pending,true);}
   else assert.equal(project.chapters.length,2);
  }
 });
}
