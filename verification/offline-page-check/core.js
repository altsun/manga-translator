
const ARCHIVE_CAP=256*1024*1024, MANIFEST_CAP=8*1024*1024, IMAGE_CAP=32*1024*1024;
function stop(code){throw new Error(code);}
function range(b, p, n){if(!Number.isSafeInteger(p)||!Number.isSafeInteger(n)||p<0||n<0||p+n>b.length)stop("zip-structure");}
function u16(b,p){range(b,p,2);return b[p]+256*b[p+1];}
function u32(b,p){range(b,p,4);return (b[p]+256*b[p+1]+65536*b[p+2]+16777216*b[p+3])>>>0;}
// These are opaque keys into an in-memory ZIP index, never filesystem paths
// or URLs. Preserve exact spelling for lookup, folding only to reject aliases.
function relativePathProblem(name,allowDirectory){
 if(typeof name!=="string"||!name||name.startsWith("/")||/^\s*[A-Za-z]:/.test(name))return "zip-name-scope";
 if(name.length>408||new TextEncoder().encode(name).length>408)return "zip-name-length";
 if(/[\\\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name))return "zip-name-unsafe-char";
 const isDirectory=name.endsWith("/");
 if(isDirectory&&!allowDirectory)return "zip-name-basename";
 const parts=(isDirectory?name.slice(0,-1):name).split("/");
 if(parts.length>32)return "zip-name-length";
 if(parts.some(part=>!part.trim()||part.trim()==="."||part.trim()===".."))return "zip-name-basename";
 return null;
}
function imagePath(name){return relativePathProblem(name,false)===null&&nameKey(name)!=="PROJECT.JSON";}
function nameKey(name){return name.normalize("NFC").toUpperCase().normalize("NFC");}
function registerNamespace(tree,name){
 const dir=name.endsWith("/"),parts=(dir?name.slice(0,-1):name).split("/");
 let prefix="";
 for(let i=0;i<parts.length;i++){
  prefix+= (i?"/":"")+parts[i];
  const directory=i<parts.length-1||dir;
  const key=nameKey(prefix),existing=tree.get(key);
  if(existing){
   if(existing.prefix!==prefix)stop("zip-name-alias");
   if(existing.directory!==directory)stop("zip-name-role-collision");
  }else{
   if(tree.size>=40000)stop("zip-name-length");
   tree.set(key,{prefix,directory});
  }
 }
}
function pathHeader(b,p,len,extra,flags){
 if(len<1||len>408)stop("zip-name-length");
 range(b,p,len+extra);
 const raw=b.subarray(p,p+len);
 const unicode=raw.some(byte=>byte>127);
 if(unicode&&!(flags&0x800))stop("zip-name-encoding");
 let name;
 try{name=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(raw);}
 catch{stop("zip-name-encoding");}
 const problem=relativePathProblem(name,true);
 if(problem)stop(problem);
 // The sole newly supported extension is JSZip's native Unicode Path
 // extra field (0x7075, version 1, CRC32 of raw filename, identical UTF-8).
 if(!unicode&&extra!==0)stop("zip-extra-unsupported");
 if(unicode){
  const q=p+len;
  if(extra!==len+9||u16(b,q)!==0x7075||u16(b,q+2)!==len+5||b[q+4]!==1||
    u32(b,q+5)!==crc32(raw)||raw.some((byte,i)=>b[q+9+i]!==byte))stop("zip-extra-unsupported");
 }
 return name;
}
function indexZip(b){
 if(!(b instanceof Uint8Array)||b.length<22||b.length>ARCHIVE_CAP)stop("archive-limit");
 if(u32(b,0)!==0x04034b50)stop("zip-prefix");
 const end=b.length-22,n=u16(b,end+10),size=u32(b,end+12),start=u32(b,end+16);
 if(u32(b,end)!==0x06054b50||u16(b,end+4)||u16(b,end+6)||u16(b,end+20)||
    u16(b,end+8)!==n||!n||n>10000||start+size!==end)stop("zip-directory");
 let p=start;
 const entries=new Map(),alias=new Set(),positions=[],namespace=new Map();
 for(let i=0;i<n;i++){
  if(p+46>end||u32(b,p)!==0x02014b50)stop("zip-directory");
  const f=u16(b,p+8),m=u16(b,p+10),crc=u32(b,p+16),packed=u32(b,p+20),plain=u32(b,p+24),
    len=u16(b,p+28),extra=u16(b,p+30),comment=u16(b,p+32),disk=u16(b,p+34),local=u32(b,p+42);
  if((f&~0x800)||![0,8].includes(m)||disk||comment)stop("zip-entry-flags");
  if(p+46+len+extra>end||packed>ARCHIVE_CAP||plain>IMAGE_CAP||(m===0&&packed!==plain))stop("zip-entry-size");
  const name=pathHeader(b,p+46,len,extra,f), key=nameKey(name);
  if(alias.has(key))stop("zip-name-alias");
  registerNamespace(namespace,name);
  if(name.endsWith("/")&&(m||plain||packed||crc))stop("zip-entry");
  if(local+30>start||u32(b,local)!==0x04034b50)stop("zip-local");
  if(u16(b,local+6)!==f||u16(b,local+8)!==m||u32(b,local+14)!==crc||
    u32(b,local+18)!==packed||u32(b,local+22)!==plain||u16(b,local+26)!==len||
    u16(b,local+28)!==extra||local+30+len+extra>start||pathHeader(b,local+30,len,extra,f)!==name)stop("zip-local");
  const offset=local+30+len+extra, last=offset+packed;
  if(last>start)stop("zip-local");
  const e={m,crc,packed,plain,offset};
  alias.add(key);entries.set(name,e);positions.push([local,last]);p+=46+len+extra;
 }
 if(p!==end)stop("zip-directory");
 let covered=0;for(const [first,last] of positions.sort((a,b)=>a[0]-b[0])){if(first!==covered)stop("zip-entry-overlap-or-gap");covered=last;}
 if(covered!==start)stop("zip-entry-overlap-or-gap");
 if(!entries.has("project.json"))stop("zip-manifest-missing");
 return entries;
}
const crcTable=Uint32Array.from({length:256},(_,v)=>{for(let j=0;j<8;j++)v=(v>>>1)^(0xedb88320&-(v&1));return v>>>0;});
function crc32(b){let c=0xffffffff;for(const v of b)c=(c>>>8)^crcTable[(c^v)&255];return (c^0xffffffff)>>>0;}
async function unpack(b,entries,name,cap){
 const e=entries.get(name);
 if(!e)stop("zip-target-missing");
 if(e.plain<1||e.plain>cap||e.packed>cap)stop("entry-limit");
 const source=b.subarray(e.offset,e.offset+e.packed);
 let out;
 if(e.m===0)out=source;
 else {
  if(typeof DecompressionStream!=="function")stop("browser-no-deflate");
  const reader=new Blob([source]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  out=new Uint8Array(e.plain);let used=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(value.byteLength>out.length-used)stop("entry-decompressed-limit");out.set(value,used);used+=value.byteLength;}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  if(used!==out.length)stop("entry-size");
 }
 if(crc32(out)!==e.crc)stop("entry-checksum");
 return out;
}
function pngBounds(bytes,w,h){
 const signature=[137,80,78,71,13,10,26,10];
 if(bytes.length<33||!signature.every((x,i)=>bytes[i]===x))stop("png-unsupported");
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
 if(d.getUint32(8)!==13||d.getUint32(12)!==0x49484452)stop("png-unsupported");
 const width=d.getUint32(16),height=d.getUint32(20);
 if((w!==undefined&&width!==w)||(h!==undefined&&height!==h)||width<1||height<1||width>8192||height>8192||width*height>8000000)stop("png-dimensions");
 // Only static PNGs; forbid APNG frame payloads and trailing content.
 let p=8,idat=false,end=false,count=0;
 while(p<bytes.length&&++count<=10000){
  if(p+12>bytes.length)stop("png-structure");
  const len=d.getUint32(p), type=d.getUint32(p+4), last=p+12+len;
  // A first-probe policy: static PNG without embedded compressed metadata.
  if(last>bytes.length||[
    0x6163544c,0x6663544c,0x66644154, // APNG
    0x69434350,0x7a545874,0x69545874, // iCCP, zTXt, iTXt
  ].includes(type)||(p!==8&&type===0x49484452))stop("png-structure");
  if(type===0x49444154)idat=true;
  if(type===0x49454e44){end=len===0&&last===bytes.length;break;}
  p=last;
 }
 if(!idat||!end)stop("png-structure");
 return {width,height};
}
function chosenPages(meta){
 if(!meta||typeof meta!=="object"||Array.isArray(meta))stop("manifest-object");
 if(meta.version!=null&&meta.version!==1)stop("manifest-version");
 if(meta.app!=null&&meta.app!=="manga-translator")stop("manifest-app");
 if(!Array.isArray(meta.pages))stop("manifest-page-list");
 if(meta.pages.length>5000)stop("manifest-page-limit");
 const pages=[13,14].map(page=>{
  const reject=detail=>({page,detail});
  if(page>meta.pages.length)return reject("page-out-of-range");
  const p=meta.pages[page-1];
  if(!p||typeof p!=="object"||Array.isArray(p))return reject("page-record");
  if(!imagePath(p.imageFile))return reject("page-image-reference");
  if(p.keepOriginal!=null&&typeof p.keepOriginal!=="boolean")return reject("page-keep-format");
  if(p.regions!=null&&!Array.isArray(p.regions))return reject("page-regions-format");
  if(p.regions?.length>2000)return reject("page-regions-limit");
  if(p.brushMask!=null&&(typeof p.brushMask!=="object"||Array.isArray(p.brushMask)||
    (p.brushMask.strokes!=null&&!Array.isArray(p.brushMask.strokes))))return reject("page-brush-format");
  const n=v=>typeof v==="number"&&Number.isFinite(v)?v:null;
  return {page,path:p.imageFile,cachedW:n(p.width),cachedH:n(p.height),keep:p.keepOriginal===true,
   brush:Boolean(p.brushMask?.strokes?.length),regions:(p.regions??[]).map(r=>({
    x:n(r?.x),y:n(r?.y),w:n(r?.w),h:n(r?.h),rot:r?.rot==null?0:n(r.rot),shape:(r?.shape??"rect")==="rect"?"rect":null,
    cls:["text_bubble","text_free"].includes(r?.cls)?r.cls:null,
    bubble:r?.bubble?{x:n(r.bubble.x),y:n(r.bubble.y),w:n(r.bubble.w),h:n(r.bubble.h)}:null,
    style:{keep:r?.style?.keep===true,eraseMode:r?.style?.eraseMode==null?"text":
      ["text","none"].includes(r.style.eraseMode)?r.style.eraseMode:null,fill:r?.style?.fill!==false}
  }))};
 });
 // Keep the report independent per target, but do not resolve any ambiguity
 // between originals or cleaned-image roles by guessing which entry to use.
 const originals=new Map(),cleanKeys=new Set();
 for(const entry of meta.pages){
  if(imagePath(entry?.imageFile)){
   const key=nameKey(entry.imageFile);
   originals.set(key,(originals.get(key)??0)+1);
  }
  if(imagePath(entry?.cleanFile))cleanKeys.add(nameKey(entry.cleanFile));
 }
 return pages.map(p=>{
  if(p.detail)return p;
  const key=nameKey(p.path);
  if(originals.get(key)!==1)return {page:p.page,detail:"duplicate-target-entry"};
  if(cleanKeys.has(key))return {page:p.page,detail:"zip-image-role-alias"};
  return p;
 });
}
