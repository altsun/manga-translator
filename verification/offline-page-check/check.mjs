
import assert from "node:assert/strict";
import {readFileSync, statSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {deflateRawSync,deflateSync} from "node:zlib";
import vm from "node:vm";
// Exact reviewed generated prefix, with only the CSP content digest replaced
// by a literal sentinel. Any tag, attribute or text drift is refused.
const EXPECTED_PREFIX="<!doctype html><html lang=vi><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none'; script-src 'sha256-DIGEST' blob:; connect-src 'none'; img-src 'none'; style-src 'none'; object-src 'none'; worker-src 'none'; child-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'\"><title>Kiểm tra Manga Translator ngoại tuyến</title><h1>Kiểm tra trang 13–14 (chỉ đọc, ngoại tuyến)</h1><p>Mở file HTML này trong Chrome. Cậu có thể ngắt Wi-Fi để yên tâm hơn, nhưng không bắt buộc. Chọn file .mtproj đang có; không cần xuất file mới. Không tải ảnh lên, lưu sửa đổi, hay gọi AI.</p><p>Kết quả chỉ là số đo mặt nạ và tái tạo phẳng ở từng vùng độc lập. Không đánh giá khỏi lem/chất lượng thật khi thiếu nhãn độc lập; không đo ảnh JPEG/WebP, vùng chồng, lớp cọ hoặc đường chạy model.</p><label>File dự án <input id=project type=file accept=.mtproj></label><pre id=result role=status></pre><p>Mã nguồn Manga Translator cố định tại ff54c5c5c6ec8f2c33f99110f9c7a78c423d5bba</p>";
export function verifyGeneratedHtml(html){
  const opening='<script>',closing='</script></html>';
  const index=html.indexOf(opening);
  assert.ok(index>0&&html.indexOf(opening,index+opening.length)===-1&&html.endsWith(closing),'unexpected generated script envelope');
  const prefix=html.slice(0,index),script=html.slice(index+opening.length,-closing.length);
  assert.ok(script.length>0&&!script.toLowerCase().includes('</script'),'unexpected script boundary');
  const subject=createHash('sha256').update(script).digest('base64');
  const cspSubject="script-src 'sha256-"+subject+"'";
  const at=prefix.indexOf(cspSubject);
  assert.ok(at>=0&&prefix.indexOf(cspSubject,at+cspSubject.length)===-1,'CSP script digest mismatch');
  const normalized=prefix.slice(0,at)+"script-src 'sha256-DIGEST'"+prefix.slice(at+cspSubject.length);
  assert.equal(normalized,EXPECTED_PREFIX,'unexpected generated markup or CSP policy');
  return {script,subject};
}

async function main(){
const html=readFileSync("manga-origins-local-check.html","utf8");
verifyGeneratedHtml(html);
const core=readFileSync("core.js","utf8"), c={Uint8Array,Uint32Array,DataView,Blob,DecompressionStream,TextDecoder,TextEncoder};
vm.createContext(c);vm.runInContext(core+"\n globalThis.api={crc32,indexZip,unpack,pngBounds,chosenPages,imagePath,pathHeader,relativePathProblem};",c);
// Independent bounded state model and executable negative control for selection budgets.
const diag=readFileSync("diagnostic.js","utf8");
function budgetImplementation(source){
 const env={document:{getElementById:()=>({addEventListener(){}})}};
 vm.runInNewContext(source+"\nglobalThis.reserve=reserveSelectorWork;",env);
 return env.reserve;
}
function verifyBudget(reserve){
 let count=0;
 for(let regionCap=0;regionCap<=3;regionCap++)for(let pixelCap=0;pixelCap<=7;pixelCap++)
 for(const a of [0,1,2,4,8])for(const b of [0,1,2,4,8])for(const c of [0,1,2,4,8]){
  const spent=[],budget={regions:regionCap,pixels:pixelCap};
  for(const p of [a,b,c]){
   const should=p>0&&spent.length<regionCap&&p+spent.reduce((x,y)=>x+y,0)<=pixelCap;
   assert.equal(reserve(budget,p),should,"selector admission must match reference");
   if(should)spent.push(p);
   assert.deepEqual(budget,{regions:regionCap-spent.length,pixels:pixelCap-spent.reduce((x,y)=>x+y,0)});
   count++;
  }
 }
 return count;
}
assert.equal(verifyBudget(budgetImplementation(diag)),12000);
const gate="budget.regions--;budget.pixels-=pixels";
assert.equal(diag.split(gate).length,2,"negative-control anchor drift");
assert.throws(()=>verifyBudget(budgetImplementation(diag.replace(gate,"budget.regions--"))),{code:"ERR_ASSERTION"});
console.log("12,000 bounded selector admissions; ungated pixel-spend mutant rejected");
const display={document:{getElementById:()=>({addEventListener(){}})}};
vm.runInNewContext(diag+"\nglobalThis.reason=diagnosticFailure;globalThis.archiveDetailReason=archiveDetail;",display);
for(const [input,category] of [
 ["archive-limit","size-limit"],["entry-decompressed-limit","size-limit"],
 ["zip-name-scope","archive-unsupported"],["entry-checksum","archive-unsupported"],
 ["manifest-page-list","page-format"],["png-dimensions","page-format"],
 ["browser-image-decode","browser-decoder"],["browser-no-deflate","browser-decoder"],
 ["secret-page-text path C:/Users/private", "validation-failed"],
])assert.equal(display.reason(Error(input)),category);
assert.equal(display.reason(null),"validation-failed");
assert.equal(display.archiveDetailReason(Error("zip-extra-unsupported")),"zip-extra-unsupported");
assert.equal(display.archiveDetailReason(Error("contains private path C:/Users/ad")),null);
const api=c.api, u16=(n)=>Buffer.from([n,n>>>8]),u32=(n)=>Buffer.from([n,n>>>8,n>>>16,n>>>24]);
function zip(items){
 const l=[], d=[];let shift=0;
 for(const [name,data,method=8] of items){
  const nameBytes=Buffer.from(name), content=method===8?deflateRawSync(data):data, crc=api.crc32(data);
  const shared=Buffer.concat([u16(0),u16(method),u32(0),u32(crc),u32(content.length),u32(data.length),u16(nameBytes.length),u16(0)]);
  const header=Buffer.concat([u32(0x04034b50),u16(20),shared,nameBytes,content]);
  d.push(Buffer.concat([u32(0x02014b50),u16(20),u16(20),shared,u16(0),u16(0),u16(0),u32(0),u32(shift),nameBytes]));
  l.push(header);shift+=header.length;
 }
 const directory=Buffer.concat(d);
 return Buffer.concat([...l,directory,u32(0x06054b50),u16(0),u16(0),u16(items.length),u16(items.length),u32(directory.length),u32(shift),u16(0)]);
}
const ube=n=>Buffer.from([n>>>24,n>>>16,n>>>8,n]);
function png(w=96,h=72,animate=false,hasInk=true){
 const chunk=(name,data)=>{const body=Buffer.concat([Buffer.from(name),data]);return Buffer.concat([ube(data.length),body,ube(api.crc32(body))]);};
 const rows=[];for(let y=0;y<h;y++){rows.push(0);for(let x=0;x<w;x++){const v=hasInk&&y>=24&&y<31&&[26,32,38].some(left=>x>=left&&x<left+4&&(x===left||y===30))?12:249;rows.push(v,v,v,255);}}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",Buffer.concat([ube(w),ube(h),Buffer.from([8,6,0,0,0])])),
  ...(animate?[chunk("acTL",Buffer.alloc(8))]:[]),chunk("IDAT",deflateSync(Buffer.from(rows))),chunk("IEND",Buffer.alloc(0))]);
}
const pix=png(), invalid=png(96,72,true);
const manifest=Buffer.from(JSON.stringify({version:1,app:"manga-translator",secret:"should-not-escape",pages:Array.from({length:14},(_,i)=>({
 imageFile:"images/p"+(i+1)+".png", width:96,height:72,sourceUrl:"https://should-not-contact.invalid/source",regions:[{
 x:17,y:17,w:46,h:25,rot:0,shape:"rect",cls:"text_bubble",bubble:{x:17,y:17,w:46,h:25},text:"secret-page-text",style:{eraseMode:"text",fill:true}
 }]
}))}));
// Finite positional reachability model: no other page is an input dependency.
const template=JSON.parse(manifest);
let positions=0;
for(let selected=0;selected<14;selected++){
 for(const kind of ["missing","wrong-format","known-valid"]){
  const m=structuredClone(template);
  if(kind==="missing")m.pages[selected]=null;
  if(kind==="wrong-format")m.pages[selected].imageFile="https://example.invalid/x.png";
  const eligible=selected===12||selected===13;
  const chosen=api.chosenPages(m);
  assert.deepEqual(Array.from(chosen,r=>r.page),[13,14]);
  for(const row of chosen){
    if(eligible&&row.page-1===selected&&kind!=="known-valid"){
      assert.equal(row.detail,kind==="missing"?"page-record":"page-image-reference");
      assert.equal(row.path,undefined);
    }else assert.equal(row.path,"images/p"+row.page+".png");
  }
  positions++;
 }
}
assert.equal(positions,42);
console.log("42 exhaustive single-position state changes under the two-page intake model");
const files=[["images/",Buffer.alloc(0),0],["project.json",manifest],["images/p1.png",Buffer.from("private-distinct-not-a-png")],["images/p13.png",pix],["images/p14.png",pix]];
const clean=zip(files), index=api.indexZip(clean);
assert.deepEqual(await api.unpack(clean,index,"images/p13.png",1e6),new Uint8Array(pix));
assert.equal(api.pngBounds(pix,96,72).width,96);
assert.throws(()=>api.pngBounds(pix,95,72),/png-dimensions/);
assert.throws(()=>api.pngBounds(invalid,96,72),/png-structure/);
assert.throws(()=>api.pngBounds(Buffer.concat([pix,Buffer.alloc(1)]),96,72),/png-structure/);
let schemaStates=0;
for(const version of [undefined,null,1,"1",2])for(const app of [undefined,null,"manga-translator","another-app"]){
 const legacy=structuredClone(template);legacy.version=version;legacy.app=app;
 const expected=version!=null&&version!==1?"manifest-version":app!=null&&app!=="manga-translator"?"manifest-app":null;
 if(expected)assert.throws(()=>api.chosenPages(legacy),new RegExp(expected));
 else assert.deepEqual(Array.from(api.chosenPages(legacy),r=>r.page),[13,14]);
 schemaStates++;
}
for(const [data,detail] of [[null,"manifest-object"],[{},"manifest-page-list"],[{pages:Array(5001)},"manifest-page-limit"]])
 assert.throws(()=>api.chosenPages(data),new RegExp(detail));
for(let size=0;size<=14;size++){
 const partial=structuredClone(template);partial.pages.length=size;
 const rows=api.chosenPages(partial);
 assert.deepEqual(Array.from(rows,r=>r.page),[13,14]);
 for(const r of rows)assert.equal(r.detail??null,r.page>size?"page-out-of-range":null);
 schemaStates++;
}
assert.equal(schemaStates,35);
for(const [field,value,expected] of [
 ["regions",null,null],["regions",undefined,null],["regions",[] ,null],
 ["regions",{},"page-regions-format"],["regions",Array(2001).fill(null),"page-regions-limit"],
 ["keepOriginal","yes","page-keep-format"],["brushMask",[], "page-brush-format"],
]){
 const m=structuredClone(template);m.pages[12][field]=value;
 const result=api.chosenPages(m);
 assert.equal(result[0].detail??null,expected);assert.equal(result[1].path,"images/p14.png");
}
assert.equal(api.pngBounds(pix).width,96);
const oversized=Buffer.from(pix);oversized.writeUInt32BE(8193,16);
assert.throws(()=>api.pngBounds(oversized),/png-dimensions/);
const p=api.chosenPages(JSON.parse(manifest));assert.equal(p.map(x=>x.page).join(","),"13,14");assert.ok(!JSON.stringify(p).includes("secret-page-text"));
await assert.rejects(()=>api.unpack(clean,index,"images/p13.png",8),/entry-limit/);
const malformed=Buffer.from(clean);malformed.writeUInt32LE(0,14); // first local CRC already zero; force a mismatching method instead.
malformed.writeUInt16LE(8,8);assert.throws(()=>api.indexZip(malformed),/zip-local/);
for(const extra of [["images/p13.png",pix],["images/P13.png",pix],["images/private/../p13.png",pix],
 ["https://should-not-contact.invalid/x.png",pix]]){
 assert.throws(()=>api.indexZip(zip([...files,extra])),/zip-name-(alias|unsafe-char|scope|basename)/);
}
const crcFault=Buffer.from(clean);
const e=index.get("images/p13.png");crcFault[e.offset+e.packed-3]^=2;
await assert.rejects(()=>api.unpack(crcFault,api.indexZip(crcFault),"images/p13.png",1e6));
const badLength=zip(files);const at=index.get("images/p13.png").offset;const local=at-30-Buffer.byteLength("images/p13.png");
const eocd=badLength.length-22;let central=badLength.readUInt32LE(eocd+16);while(badLength.readUInt32LE(central+42)!==local){central+=46+badLength.readUInt16LE(central+28);}
badLength.writeUInt32LE(32,local+22);badLength.writeUInt32LE(32,central+24);
await assert.rejects(()=>api.unpack(badLength,api.indexZip(badLength),"images/p13.png",1e6),/entry-decompressed-limit/);
// Corpus-independent finite filename cases. "original" excludes .clean
// sidecars, even when they are legal elsewhere in the same native archive.
// Independently specified table: the whole basename is opaque. A slash or
// control still cannot become a second entry; no percent-decoding is performed.
const validBasenames=["[Ch. 01] #13 (2).png","a.clean.png","画像#１３.png","p_việt ♥.png","a\u0301.png",
 "a:b?.png","a%2fb.png","file.ext","a:stream.png",".hidden.png"," trailing .png","trailing ","a","a PNG.PNG","a/b.png"];
const invalidBasenames=["",".",".."," . "," .. ","a\\b.png","a\u2028.png","a\tb.png","a\u202eb.png","\0a.png","a\u007f.png","x".repeat(409)];
let pathCases=0;
for(const [base,flat] of [...validBasenames.map(x=>[x,true]),...invalidBasenames.map(x=>[x,false])]){
 for(const [prefix,scope] of [["images/",true],["other/",true],["/images/",false],["Images/",true],["",true]]){
  assert.equal(api.imagePath(prefix+base),flat&&scope&&!(prefix===""&&/^\s*[A-Za-z]:/.test(base)));pathCases++;
 }
}
assert.equal(pathCases,135);
const roles=JSON.parse(manifest);
roles.pages[13].imageFile="images/[Ch. 14].clean.png";
roles.pages[13].cleanFile="images/[Ch. 14].clean.clean.png";
assert.equal(api.chosenPages(roles)[1].path,roles.pages[13].imageFile);
for(let page=0;page<14;page++)for(const [field,code] of [
 ["imageFile","duplicate-target-entry"],["cleanFile","zip-image-role-alias"]
]){
 const clone=structuredClone(roles);
 clone.pages[page][field]="images/[ch. 14].CLEAN.PNG";
 if(page===13&&field==="imageFile")assert.equal(api.chosenPages(clone)[1].path,clone.pages[page].imageFile);
 else assert.equal(api.chosenPages(clone)[1].detail,code);
}
// Independent structural witnesses: a parent may be explicitly declared
// after its children, but can never also be a file or have a different spelling.
assert.equal(api.indexZip(zip([...files,["aux/deep/a",pix],["aux/",Buffer.alloc(0),0],["aux/deep/",Buffer.alloc(0),0]])).size,8);
for(const [left,right,code] of [
 [["aux",pix],["aux/deep/a",pix],"zip-name-role-collision"],
 [["aux/deep/a",pix],["aux",pix],"zip-name-role-collision"],
 [["aux/deep/a",pix],["AUX/",Buffer.alloc(0),0],"zip-name-alias"],
 [["aux/",Buffer.alloc(0),0],["aux",pix],"zip-name-role-collision"],
]){
 assert.throws(()=>api.indexZip(zip([...files,left,right])),new RegExp(code));
}
for(const name of ["/aux","C:aux","a//b","a/../b","a/./b","a\\b","a/\t/b"]){
 assert.throws(()=>api.indexZip(zip([...files,[name,pix]])),/zip-name-(scope|unsafe-char|basename)/);
}
const withoutManifest=zip(files.filter(([name])=>name!=="project.json"));
assert.throws(()=>api.indexZip(withoutManifest),/zip-manifest-missing/);
await assert.rejects(()=>api.unpack(clean,index,"legacy/missing.png",1e6),/zip-target-missing/);
assert.equal(api.imagePath("project.json"),false);
assert.equal(api.imagePath("notes/a/"),false);
assert.equal(api.relativePathProblem("notes/a/",true),null);
async function nativeExportFixture(pngBytes){
 const src=JSON.parse(readFileSync("synthetic-native-export-source.json","utf8"));
 assert.equal(src.sha,"ff54c5c5c6ec8f2c33f99110f9c7a78c423d5bba");
 const root=process.env.MANGA_DIAGNOSTIC_REPO;
 assert.ok(root,"set MANGA_DIAGNOSTIC_REPO to the npm-installed repository worktree");
 const JSZip=createRequire(resolve(root,"package.json"))("jszip");
 assert.equal(JSZip.version,"3.10.2");
 const moduleOf=body=>import("data:text/javascript,"+encodeURIComponent(body));
 const {normalizeKeepOriginal}=await moduleOf(src.keep);
 const {normalizeTranslationProfile}=await moduleOf(src.profile);
 const start=src.project.indexOf("const zipExt =");
 const end=src.project.indexOf("const ARCHIVE_DECODE_LIMIT_MS");
 const code=src.project.slice(start,end);
 assert.ok(start>=0&&end>start&&code.includes("export async function exportProject(state)"));
 // Provide only the browser FileReader capability in Node. The exporter and
 // JSZip writer, compression, metadata, local records and directory are real.
 const before=globalThis.FileReader;
 globalThis.FileReader=class {readAsArrayBuffer(blob){
   blob.arrayBuffer().then(result=>this.onload({target:{result}}),error=>this.onerror(error));
 }};
 try{
  const {exportProject}=await moduleOf("export const make=(loadJSZip,normalizeKeepOriginal,normalizeTranslationProfile)=>{"+
    code.replace("export async function exportProject","async function exportProject")+"\nreturn exportProject;};")
    .then(m=>({exportProject:m.make(async()=>JSZip,normalizeKeepOriginal,normalizeTranslationProfile)}));
  const template=JSON.parse(manifest);
  const pages=template.pages.map((p,i)=>({...p,id:i===12?"vol 1/ch 1/[Ch. 1] #13 (2) • Việt":i===13?"vol 2/[Ch. 14].clean":"p_other_"+i,
    mime:"image/png",imageBlob:new Blob([pngBytes],{type:"image/png"}),cleanBlob:i%2?new Blob([pngBytes],{type:"image/png"}):null,
  }));
  const output=new Uint8Array(await (await exportProject({...template,version:undefined,app:undefined,pages})).arrayBuffer());
  const valid=await JSZip.loadAsync(output,{checkCRC32:true});
  assert.equal(Object.keys(valid.files).length,26); // 14 originals + 7 clean + 4 directories + manifest.
  assert.deepEqual(Object.keys(valid.files).slice(-1),["project.json"]);
  const table=api.indexZip(output);
  const actual=api.chosenPages(JSON.parse(new TextDecoder().decode(await api.unpack(output,table,"project.json",8*1024*1024))));
  assert.equal(actual.map(p=>p.path).join(","),"images/vol 1/ch 1/[Ch. 1] #13 (2) • Việt.png,images/vol 2/[Ch. 14].clean.png");
  for(const p of actual)assert.deepEqual(await api.unpack(output,table,p.path,32*1024*1024),new Uint8Array(pngBytes));
  // Independent ZIP reader verifies extra records before two targeted mutations
  // exercise the actual preflight. Neither mutation is used as a normal fixture.
  const local=Buffer.from(output);
  const entry=table.get(actual[0].path);
  const len=Buffer.byteLength(actual[0].path);
  const extraLength=len+9;
  const localExtra=entry.offset-extraLength;
  const unknown=Buffer.from(local);unknown[localExtra]^=1;
  assert.throws(()=>api.indexZip(unknown),/zip-extra-unsupported/);
  const badUnicodeCRC=Buffer.from(local);badUnicodeCRC[localExtra+5]^=1;
  assert.throws(()=>api.indexZip(badUnicodeCRC),/zip-extra-unsupported/);
  // Pinned importProject reads the manifest string as an exact zip.file key,
  // including safely nested legacy locations outside images/.
  const oldPath=actual[0].path, legacyPath="assets/legacy pages/page-13.bin";
  const legacy=JSON.parse(new TextDecoder().decode(await valid.file("project.json").async("uint8array")));
  legacy.pages[12].imageFile=legacyPath;
  valid.remove(oldPath);
  valid.file(legacyPath,pngBytes);
  valid.file("project.json",JSON.stringify(legacy));
  valid.file("unused/notes.txt",new Uint8Array([23,47,91,9]),{compression:"STORE"});
  const auxiliary=new Uint8Array(await valid.generateAsync({type:"uint8array",compression:"DEFLATE"}));
  const auxIndex=api.indexZip(auxiliary);
  assert.deepEqual(await api.unpack(auxiliary,auxIndex,legacyPath,32*1024*1024),new Uint8Array(pngBytes));
  auxiliary[auxIndex.get("unused/notes.txt").offset]^=1;
  await assert.rejects(()=>api.unpack(auxiliary,api.indexZip(auxiliary),"unused/notes.txt",1e6),/entry-checksum/);
  // Reach the actual orchestration, spying on all unpack requests. A runtime
  // which ever requests the damaged auxiliary file must fail this test.
  const context={Uint8Array,Uint32Array,DataView,Blob,DecompressionStream,TextEncoder,TextDecoder,
   document:{getElementById:()=>({addEventListener(){}})}};
  vm.runInNewContext(core+"\n"+diag+"\n"+
   "globalThis.opened=[];const originalUnpack=unpack;unpack=(...args)=>{opened.push(args[2]);return originalUnpack(...args);};"+
   "evaluate=async (p, bytes)=>{pngBounds(bytes,p.w,p.h);return {page:p.page};};globalThis.open=diagnostic;",context);
  const result=await context.open(new Blob([auxiliary]),{});
  assert.deepEqual(Array.from(context.opened),["project.json",legacyPath,actual[1].path]);
  assert.deepEqual(Array.from(result,p=>p.page),[13,14]);
  return {output,auxiliary};
 }finally{
  if(before===undefined)delete globalThis.FileReader;else globalThis.FileReader=before;
 }
}
if(process.argv.includes("--write-synthetic-only")){
 const {writeFileSync}=await import("node:fs");
 writeFileSync("synthetic-csp-negative.html",
   "<!doctype html><meta http-equiv=Content-Security-Policy content=\"default-src 'none'; img-src 'none'\">"+
   "<img src=\"data:image/gif;base64,R0lGODlhAQABAAAAACw=\" alt=\"blocked synthetic fixture\">");
 writeFileSync("synthetic-known-safe.mtproj",clean);
 const native=await nativeExportFixture(pix);
 writeFileSync("synthetic-native-export.mtproj",native.output);
 writeFileSync("synthetic-legacy-auxiliary.mtproj",native.auxiliary);
 const shorter=structuredClone(template);
 delete shorter.app;delete shorter.version;shorter.pages.length=13;
 shorter.pages[12].width=999;delete shorter.pages[12].height;
 delete shorter.pages[12].regions[0].shape;delete shorter.pages[12].regions[0].rot;
 delete shorter.pages[12].regions[0].style.eraseMode;
 const replaceManifest=value=>zip([...files.filter(([name])=>name!=="project.json"),["project.json",value]]);
 writeFileSync("synthetic-shorter-legacy.mtproj",replaceManifest(Buffer.from(JSON.stringify(shorter))));
 const partial=structuredClone(template);partial.pages[12].regions={};
 writeFileSync("synthetic-partial-invalid.mtproj",replaceManifest(Buffer.from(JSON.stringify(partial))));
 writeFileSync("synthetic-invalid-manifest.mtproj",replaceManifest(Buffer.from("{ private-sentinel")));

 console.log("Pinned real Manga/JSZip export verified, including Unicode checksums and byte-exact targets");
 writeFileSync("synthetic-duplicate.mtproj",zip([...files,["images/P13.png",pix]]));
 const stress=JSON.parse(manifest), region={...stress.pages[12].regions[0],x:6,y:6,w:500,h:500};
 stress.pages[12]={...stress.pages[12],width:512,height:512,regions:Array(2000).fill(region)};
 writeFileSync("synthetic-selector-budget.mtproj",zip([
   ...files.filter(([name])=>name!=="project.json"&&name!=="images/p13.png"),
   ["project.json",Buffer.from(JSON.stringify(stress))],
   ["images/p13.png",png(512,512,false,false)],
 ]));
}
console.log({status:"PASS",controls:"CSP hash, single chooser, strict headers/paths, truncation and caps, CRC, APNG/PNG bounds, approved positional pages only",size:statSync("manga-origins-local-check.html").size});

}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main();
