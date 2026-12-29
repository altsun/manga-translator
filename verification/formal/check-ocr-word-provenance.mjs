import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { deflateSync, inflateSync } from "node:zlib";
import JSZip from "jszip";
import * as E from "../../src/ocr-evidence.js";
import { parseTsv } from "../../src/ocr.js";
import { createState, exportProject, importProject } from "../../src/project.js";
import { makeProject, makeChapter, createReaderProject, createOrAppendReaderChapter, fillReaderPage } from "../../src/workspace-model.js";
import { exportWorkspaceProject, importWorkspaceProject } from "../../src/workspace.js";
import { captureSinglePage } from "../../src/single-page-export.js";
globalThis.JSZip=JSZip;
globalThis.FileReader=class{readAsArrayBuffer(b){b.arrayBuffer().then(result=>this.onload({target:{result}}),e=>this.onerror(e));}};
const sha=b=>createHash("sha256").update(b).digest("hex");
const header="level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
const pageRow="1\t1\t0\t0\t0\t0\t0\t0\t144\t144\t-1\t";
const wordRow="5\t1\t1\t1\t1\t1\t40\t40\t12\t12\t91.25\tABC";
const map={kind:"region",x:12,y:12,w:36,h:36,cw:144,ch:144,padding:8,rotation:0};
const expectedWord={text:"ABC",conf:.9125,x:40,y:40,w:12,h:12};
const expectedPage={x:22,y:22,w:3,h:3};
const settings={ocrMode:"region",ocrLang:"eng"};
const testRows=[
 ["canonical",header+"\n"+pageRow+"\n"+wordRow+"\n","valid",[expectedWord]],
 ["BOM CRLF","\uFEFF"+[header,pageRow,wordRow,""].join("\r\n"),"valid",[expectedWord]],
 ["headerless page",pageRow+"\n"+wordRow,"valid",[expectedWord]],
 ["headerless word",wordRow,"valid",[expectedWord]],["header only",header,"valid",[]],
 ["absent",undefined,"absent",[]],["bad header","unknown\tcolumns\n"+wordRow,"invalid",[]],
 ["reorder",header.replace("left\ttop","top\tleft")+"\n"+wordRow,"invalid",[]],
 ["bad level",wordRow.replace(/^5/,"6"),"invalid",[]],
 ["bad short",wordRow.split("\t").slice(0,10).join("\t"),"invalid",[]],
 ["bad page",wordRow.replace(/^5\t1/,"5\t0"),"invalid",[]],
 ["decimal position",wordRow.replace("\t40\t40","\t40.5\t40"),"invalid",[]],
 ["negative position",wordRow.replace("\t40\t40","\t-1\t40"),"invalid",[]],
 ...["NaN","-1","100.01","9e1"].map(v=>["invalid conf "+v,wordRow.replace("91.25",v),"invalid",[]]),
 ["empty box",wordRow.replace("\t12\t12\t","\t0\t12\t"),"invalid",[]],
 ["empty text",wordRow.replace("ABC",""),"invalid",[]],
 ["malformed tail",wordRow+"\nnot-a-row","invalid",[]],
 ["nonword text",pageRow+"unexpected","invalid",[]],["oversize","x".repeat(2_000_001),"invalid",[]],
];
function parserOracle(module){for(const [name,tsv,status,words] of testRows)assert.deepEqual(module.parseOcrTsv(tsv),{status,words},name);}
parserOracle(E);assert.deepEqual(parseTsv(wordRow),[expectedWord]);
const secondRow="5\t1\t1\t1\t1\t2\t56\t40\t12\t12\t80\tDEF";
const secondWord={text:"DEF",conf:.8,x:56,y:40,w:12,h:12};
const mixedTsv=[header,wordRow,"malformed row",secondRow].join("\n");
const recognitionCases=[
 ["strict canonical",header+"\n"+wordRow,"valid",[expectedWord]],
 ["strict headerless",wordRow,"valid",[expectedWord]],
 ["absent","","absent",[]],
 ["mixed valid rows",mixedTsv,"invalid",[expectedWord,secondWord]],
 ["unknown header","unknown\n"+wordRow,"invalid",[expectedWord]],
 ["legacy skip invalid first line",wordRow+"\nmalformed\n"+secondRow,"invalid",[secondWord]],
 ["legacy skip negative confidence",header+"\n"+wordRow.replace("91.25","-1")+"\n"+secondRow,"invalid",[secondWord]],
 ["legacy numeric coercion is text only",header+"\n"+wordRow.replace("91.25","NaN"),"invalid",[{...expectedWord,conf:NaN}]],
];
function recognitionOracle(module){
 for(const [name,tsv,wordStatus,words] of recognitionCases){
  assert.deepEqual(module.parseOcrRecognitionTsv(tsv),{words,wordStatus},name);
  if(wordStatus==="invalid")assert.deepEqual(module.parseOcrTsv(tsv),{status:"invalid",words:[]},name+" strict evidence");
 }
}
recognitionOracle(E);assert.deepEqual(parseTsv(mixedTsv),[expectedWord,secondWord]);
assert.deepEqual(E.ocrCanvasMap(100,100,{x:20,y:20,w:20,h:20},8), map);
const edgeMap={kind:"region",x:0,y:0,w:28,h:28,cw:112,ch:112,padding:8,rotation:0};
assert.deepEqual(E.ocrCanvasMap(100,100,{x:0,y:0,w:20,h:20},8),edgeMap);
assert.deepEqual(E.mapOcrBox({x:4,y:8,w:8,h:12},edgeMap,{x:0,y:0,w:20,h:20}),{x:1,y:2,w:2,h:3});
const largeMap={kind:"region",x:12,y:12,w:416,h:216,cw:624,ch:324,padding:8,rotation:0};
assert.deepEqual(E.ocrCanvasMap(600,400,{x:20,y:20,w:400,h:200},8),largeMap);
assert.deepEqual(E.mapOcrBox({x:18,y:18,w:9,h:9},largeMap,{x:20,y:20,w:400,h:200}),{x:24,y:24,w:6,h:6});
assert.deepEqual(E.mapOcrBox({x:19,y:19,w:9,h:9},largeMap,{x:20,y:20,w:400,h:200}),{x:24,y:24,w:7,h:7});

function geometryOracle(module){
 let count=0,positive=0;
 // Independent literal quarter-pixel crop oracle.
 for(const x of [0,31,32,33,40,96,108,109,111,112,140])
 for(const y of [0,31,32,40,108,112,140])
 for(const w of [1,4,12,30])for(const h of [1,4,12,30]){
  const input={x,y,w,h},should=x>=32&&y>=32&&x+w<=112&&y+h<=112;
  const got=module.mapOcrBox(input,map,{x:20,y:20,w:20,h:20});
  assert.equal(!!got,should,JSON.stringify(input));
  if(should){positive++;assert.deepEqual(got,{x:12+Math.floor(x/4),y:12+Math.floor(y/4),
    w:Math.ceil((x+w)/4)-Math.floor(x/4),h:Math.ceil((y+h)/4)-Math.floor(y/4)});}
  count++;
 }
 assert.ok(positive>0&&positive<count);return [count,positive];
}
const [worlds,admitted]=geometryOracle(E);
assert.equal(E.mapOcrBox({x:40,y:40,w:12,h:12},{...map,rotation:90},{x:20,y:20,w:20,h:20}),null);
const raster=n=>{
 const be=n=>Buffer.from([n>>>24,n>>>16,n>>>8,n]);
 const chunk=(tag,data)=>{
  const payload=Buffer.concat([Buffer.from(tag),data]);let crc=0xffffffff;
  for(const byte of payload){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^(0xedb88320&-(crc&1));}
  return Buffer.concat([be(data.length),payload,be((crc^0xffffffff)>>>0)]);
 };
 const rows=Buffer.alloc(100*401);
 for(let y=0;y<100;y++)for(let x=0;x<100;x++)rows.set([n,n+1,0,255],y*401+1+x*4);
 return new Blob([Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
   chunk("IHDR",Buffer.concat([be(100),be(100),Buffer.from([8,6,0,0,0])])),
   chunk("IDAT",deflateSync(rows)),chunk("IEND",Buffer.alloc(0))])],{type:"image/png"});
};
const decode=async blob=>{
 const bytes=Buffer.from(await blob.arrayBuffer());
 assert.equal(bytes.subarray(1,4).toString(),"PNG");
 const w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20);
 assert.equal(inflateSync(bytes.subarray(41,41+bytes.readUInt32BE(33))).length,h*(1+w*4));
 return {width:w,height:h};
};
function pageFixture(){
 const region={id:"r1",shape:"rect",x:20,y:20,w:20,h:20,rot:0,source:"old",text:"translation",style:{}};
 return {id:"fixture-page",name:"fixture.png",width:100,height:100,mime:"image/png",imageBlob:raster(1),cleanBlob:raster(2),regions:[region]};
}
async function publish(module=E,page=pageFixture(),cfg=settings){
 const region=page.regions[0],ctx=module.captureOcrContext(page,region,cfg);
 const input=cfg.ocrMode==="page"?{...expectedWord,x:22,y:22,w:3,h:3}:expectedWord;
 const result={wordStatus:"valid",words:[input],map:cfg.ocrMode==="page"?
  {kind:"page",x:0,y:0,w:100,h:100,cw:100,ch:100,padding:0,rotation:0}:map};
 const ev=await module.prepareOcrEvidence(ctx,"ABC",result);
 assert.ok(ev,"positive preparation");assert.equal(module.publishOcrSource(page,region,cfg,ctx,"ABC",ev),true);return page;
}
async function identityOracle(module){
 const source=await publish(module),evidence=source.regions[0].ocrEvidence;
 assert.equal(evidence.imageSha256,sha(Buffer.from(await source.imageBlob.arrayBuffer())));
 assert.equal(evidence.sourceSha256,sha("ABC"));
 assert.deepEqual(evidence.boxes,[{input:{x:40,y:40,w:12,h:12},page:expectedPage,conf:.9125}]);
 assert.equal(JSON.stringify(evidence).includes("ABC"),false);
 const edits=[
  ["none",()=>{},true],["translation",p=>p.regions[0].text="changed",true],
  ["source",p=>p.regions[0].source="different",false],["image",p=>p.imageBlob=raster(3),false],
  ["same bytes new Blob",p=>p.imageBlob=raster(1),false],["position",p=>p.regions[0].x++,false],
  ["size",p=>p.regions[0].w++,false],["rotation",p=>p.regions[0].rot=15,false],
  ["quad",p=>p.regions[0].quad=[[1,2]],false],["pageId",p=>p.id="other",false],
  ["regionId",p=>p.regions[0].id="other",false],["dimensions",p=>p.width++,false],
  ["mode",(_,cfg)=>cfg.ocrMode="page",false],["language",(_,cfg)=>cfg.ocrLang="jpn",false],
 ];
 for(const [name,change,expected] of edits){
  const p=await publish(module),cfg={...settings};change(p,cfg);
  assert.equal(!!module.currentOcrEvidence(p,p.regions[0],cfg),expected,name);
  assert.equal(!!module.snapshotOcrRegions(p,cfg)[0].ocrEvidence,expected,name+" export");
 }
 const faults=[
  ["none",()=>{},true],["source hash",e=>e.sourceSha256="0".repeat(64),false],
  ["image hash",e=>e.imageSha256="0".repeat(64),false],["version",e=>e.version=2,false],
  ["input",e=>e.boxes[0].input.x++,false],["output",e=>e.boxes[0].page.x++,false],
  ["map",e=>e.map.cw++,false],["confidence",e=>e.boxes[0].conf=NaN,false],
  ["region",e=>e.region.x++,false],["mode",e=>e.mode="page",false],["language",e=>e.lang="jpn",false],
  ["extra text",e=>e.boxes[0].text="duplicate",false],["unknown extra",e=>e.magic=true,false],
  ["layout",e=>e.layoutSha256="0".repeat(64),false],["no boxes",e=>e.boxes=[],false],
 ];
 for(const [name,change,expected] of faults){
  const p=pageFixture();p.regions[0].source="ABC";const raw=structuredClone(evidence);
  change(raw);p.regions[0].ocrEvidence=raw;
  assert.equal(module.currentOcrEvidence(p,p.regions[0],settings),null,"unbound "+name);
  await module.admitPageOcrEvidence(p,settings);
  assert.equal(!!module.currentOcrEvidence(p,p.regions[0],settings),expected,name);
  assert.equal(p.regions[0].source,"ABC");assert.equal(p.regions[0].text,"translation");
 }
 const p=pageFixture();p.regions[0].source="ABC";p.regions[0].ocrEvidence=structuredClone(evidence);
 assert.equal(Object.hasOwn(module.snapshotOcrRegions(p,settings)[0],"ocrEvidence"),false);
 let ctx=module.captureOcrContext(p,p.regions[0],settings);
 const ev=await module.prepareOcrEvidence(ctx,"ABC",{wordStatus:"valid",map,words:[expectedWord]});
 p.imageBlob=raster(9);
 assert.equal(module.publishOcrSource(p,p.regions[0],settings,ctx,"ABC",ev),false);
 assert.equal(p.regions[0].source,"ABC");assert.equal(Object.hasOwn(p.regions[0],"ocrEvidence"),false);
 ctx=module.captureOcrContext(p,p.regions[0],settings);
 for(const result of [{wordStatus:"absent",map,words:[expectedWord]},{wordStatus:"invalid",map,words:[expectedWord]},
    {wordStatus:"valid",map,words:[]},{wordStatus:"valid",map:{...map,cw:145},words:[expectedWord]},
    {wordStatus:"valid",map,words:[{...expectedWord,x:0}]}])
   assert.equal(await module.prepareOcrEvidence(ctx,"ABC",result),null);
 const all=pageFixture();all.regions.push({id:"r2",shape:"rect",x:45,y:45,w:10,h:10,source:"other",text:""});
 const cfg={ocrMode:"page",ocrLang:"eng"};await publish(module,all,cfg);
 assert.ok(all.regions[0].ocrEvidence.layoutSha256);all.regions[1].x++;
 assert.equal(module.currentOcrEvidence(all,all.regions[0],cfg),null,"neighbor page-layout change");
 return edits.length+faults.length+8;
}
const identity=await identityOracle(E);
const project=createState();Object.assign(project.settings,settings);project.pages=[await publish()];
const original=await project.pages[0].imageBlob.arrayBuffer(),clean=await project.pages[0].cleanBlob.arrayBuffer();
const legacyBlob=await exportProject(project),legacy=await importProject(legacyBlob,decode);
assert.ok(E.currentOcrEvidence(legacy.pages[0],legacy.pages[0].regions[0],legacy.settings));
assert.deepEqual(await legacy.pages[0].imageBlob.arrayBuffer(),original);assert.deepEqual(await legacy.pages[0].cleanBlob.arrayBuffer(),clean);
const oldZip=await JSZip.loadAsync(await legacyBlob.arrayBuffer(),{checkCRC32:true});
const oldManifest=JSON.parse(await oldZip.file("project.json").async("string"));
delete oldManifest.pages[0].regions[0].ocrEvidence;oldZip.file("project.json",JSON.stringify(oldManifest));
const old=await importProject(await oldZip.generateAsync({type:"blob"}),decode);
assert.equal(old.pages[0].regions[0].source,"ABC");assert.equal(old.pages[0].regions[0].ocrEvidence,undefined);
const chapter=makeChapter({id:"fixture-chapter"});chapter.pages=[await publish()];
const workspace=makeProject({chapters:[chapter]});Object.assign(workspace.settings,settings);
workspace.activeId=chapter.pages[0].id;workspace.activeChapterId=chapter.id;
const blob=await exportWorkspaceProject(workspace), returned=await importWorkspaceProject(blob,decode,{forLocalStorage:true});
assert.ok(E.currentOcrEvidence(returned.pages[0],returned.pages[0].regions[0],returned.settings));
const local=captureSinglePage(workspace);
assert.ok(E.currentOcrEvidence(local.snapshot.pages[0],local.snapshot.pages[0].regions[0],local.snapshot.settings));
const broken=await JSZip.loadAsync(await blob.arrayBuffer(),{checkCRC32:true});
const manifest=JSON.parse(await broken.file("project.json").async("string"));
manifest.chapters[0].pages[0].regions[0].ocrEvidence.boxes[0].page.x++;
broken.file("project.json",JSON.stringify(manifest));
const recovered=await importWorkspaceProject(await broken.generateAsync({type:"blob"}),decode);
assert.equal(recovered.pages[0].regions[0].ocrEvidence,undefined);
assert.equal(recovered.pages[0].regions[0].source,"ABC");assert.deepEqual(await recovered.pages[0].imageBlob.arrayBuffer(),original);
const reader=createReaderProject({readerUrl:"https://fixture.invalid",mangaSlug:"fixture-source",language:"en",name:"fixture"});
const rc=createOrAppendReaderChapter(reader,{chapter:{slug:"fixture-chapter",number:1,title:"Chapter 1"},
 readerPages:[{id:"origin-page-key",width:100,height:100}],fingerprint:"f".repeat(64)});
fillReaderPage(rc,0,pageFixture());Object.assign(reader.settings,settings);
const rp=rc.pages[0];await publish(E,rp,settings);reader.activeChapterId=rc.id;reader.activeId=rp.id;
assert.ok(rp.regions[0].ocrEvidence);const detached=captureSinglePage(reader);
assert.notEqual(detached.snapshot.pages[0].id,rp.id);
assert.equal(detached.snapshot.pages[0].regions[0].ocrEvidence,undefined);
assert.equal(detached.snapshot.pages[0].regions[0].source,"ABC");
assert.ok(rp.regions[0].ocrEvidence,"reader source unchanged");
const mutants=[
 ["drop legacy text fallback",'return {words,wordStatus:"invalid"};','return {words:[],wordStatus:"invalid"};',recognitionOracle],
 ["grant fallback geometry status",'return {words,wordStatus:"invalid"};','return {words,wordStatus:"valid"};',recognitionOracle],
 ["skip headerless first row","const start=lines[0]===HEADER?1:0;","const start=1;",parserOracle],
 ["projection allows out of region","boxValid(output)&&inside(output,region)?output:null","boxValid(output)?output:null",geometryOracle],
 ["ignore current source","(!includeSource||left.source===right.source)","true",identityOracle],
 ["ignore image digest","imageSha256!==evidence.imageSha256||","false||",identityOracle],
 ["ignore layout","left.layout===right.layout&&","true&&",identityOracle],
];
const source=await readFile(new URL("../../src/ocr-evidence.js",import.meta.url),"utf8");
let killed=0;
for(const [name,from,to,oracle] of mutants){
 assert.ok(source.includes(from),name);
 const mutant=await import("data:text/javascript;base64,"+Buffer.from(source.replace(from,to)).toString("base64"));
 let rejected=false;
 try{await oracle(mutant);}catch(error){if(error?.code!=="ERR_ASSERTION")throw error;rejected=true;}
 assert.equal(rejected,true,"surviving mutant: "+name);killed++;
}
console.log(JSON.stringify({parserCases:testRows.length,recognitionCompatibilityCases:recognitionCases.length,geometryWorlds:worlds,admitted,FP:0,FN:0,
 mapBoundaryControls:5,identityControls:identity,archiveChecks:6,mutantsKilled:killed,scope:"synthetic optional geometry only; no OCR model or eraser"}));
