
const ARCHIVE_CAP=256*1024*1024, MANIFEST_CAP=8*1024*1024, IMAGE_CAP=32*1024*1024;
function stop(code){throw new Error(code);}
function range(b, p, n){if(!Number.isSafeInteger(p)||!Number.isSafeInteger(n)||p<0||n<0||p+n>b.length)stop("zip-structure");}
function u16(b,p){range(b,p,2);return b[p]+256*b[p+1];}
function u32(b,p){range(b,p,4);return (b[p]+256*b[p+1]+65536*b[p+2]+16777216*b[p+3])>>>0;}
function ascii(b,p,n){range(b,p,n);if(n>128)stop("zip-path");let s="";for(let i=0;i<n;i++){if(b[p+i]<32||b[p+i]>126)stop("zip-path");s+=String.fromCharCode(b[p+i]);}return s;}
function indexZip(b){
 if(!(b instanceof Uint8Array)||b.length<22||b.length>ARCHIVE_CAP)stop("archive-limit");
 if(u32(b,0)!==0x04034b50)stop("zip-prefix");
 const end=b.length-22,n=u16(b,end+10),size=u32(b,end+12),start=u32(b,end+16);
 if(u32(b,end)!==0x06054b50||u16(b,end+4)||u16(b,end+6)||u16(b,end+20)||
    u16(b,end+8)!==n||!n||n>10000||start+size!==end)stop("zip-directory");
 let p=start;
 const entries=new Map(),alias=new Set(),positions=[];
 for(let i=0;i<n;i++){
  if(p+46>end||u32(b,p)!==0x02014b50)stop("zip-directory");
  const f=u16(b,p+8),m=u16(b,p+10),crc=u32(b,p+16),packed=u32(b,p+20),plain=u32(b,p+24),
    len=u16(b,p+28),extra=u16(b,p+30),comment=u16(b,p+32),disk=u16(b,p+34),local=u32(b,p+42);
  if((f&~0x800)||![0,8].includes(m)||disk||extra||comment||p+46+len>end||packed>ARCHIVE_CAP||plain>IMAGE_CAP||(m===0&&packed!==plain))stop("zip-entry");
  const name=ascii(b,p+46,len), key=name.toLowerCase();
  if(!(name==="project.json"||name==="images/"||/^images\/[A-Za-z0-9_-]{1,100}(?:\.clean)?\.(?:png|jpg|webp)$/.test(name))||alias.has(key))stop("zip-path");
  if(name==="images/"&&(m||plain||packed||crc))stop("zip-entry");
  if(local+30>start||u32(b,local)!==0x04034b50)stop("zip-local");
  if(u16(b,local+6)!==f||u16(b,local+8)!==m||u32(b,local+14)!==crc||
    u32(b,local+18)!==packed||u32(b,local+22)!==plain||u16(b,local+26)!==len||
    u16(b,local+28)!==0||ascii(b,local+30,len)!==name)stop("zip-local");
  const offset=local+30+len, last=offset+packed;
  if(last>start)stop("zip-local");
  const e={m,crc,packed,plain,offset};
  alias.add(key);entries.set(name,e);positions.push([local,last]);p+=46+len;
 }
 if(p!==end||!entries.has("project.json"))stop("zip-directory");
 let covered=0;for(const [first,last] of positions.sort((a,b)=>a[0]-b[0])){if(first!==covered)stop("zip-entry-overlap-or-gap");covered=last;}
 if(covered!==start)stop("zip-entry-overlap-or-gap");
 return entries;
}
const crcTable=Uint32Array.from({length:256},(_,v)=>{for(let j=0;j<8;j++)v=(v>>>1)^(0xedb88320&-(v&1));return v>>>0;});
function crc32(b){let c=0xffffffff;for(const v of b)c=(c>>>8)^crcTable[(c^v)&255];return (c^0xffffffff)>>>0;}
async function unpack(b,entries,name,cap){
 const e=entries.get(name);
 if(!e||e.plain<1||e.plain>cap||e.packed>cap)stop("entry-limit");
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
 if(width!==w||height!==h||width<1||height<1||width>8192||height>8192||width*height>8000000)stop("png-dimensions");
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
 if(meta?.version!==1||meta.app!=="manga-translator"||!Array.isArray(meta.pages)||meta.pages.length<14||meta.pages.length>5000)stop("unsupported-project");
 const pages=[13,14].map(page=>{
  const p=meta.pages[page-1];
  if(!p||typeof p.imageFile!=="string"||!/^images\/[A-Za-z0-9_-]{1,100}\.(png|jpg|webp)$/.test(p.imageFile)||
    ![p.width,p.height].every(v=>Number.isSafeInteger(v)&&v>0&&v<=8192)||p.width*p.height>8000000||
    !Array.isArray(p.regions)||p.regions.length>2000||(p.keepOriginal!=null&&typeof p.keepOriginal!=="boolean"))stop("unsupported-target-page");
  const n=v=>typeof v==="number"&&Number.isFinite(v)?v:null;
  return {page,path:p.imageFile,w:p.width,h:p.height,keep:p.keepOriginal===true,brush:p.brushMask?.strokes?.length!==0&&Boolean(p.brushMask),regions:p.regions.map(r=>({
    x:n(r?.x),y:n(r?.y),w:n(r?.w),h:n(r?.h),rot:n(r?.rot),shape:r?.shape==="rect"?"rect":null,
    cls:["text_bubble","text_free"].includes(r?.cls)?r.cls:null,
    bubble:r?.bubble?{x:n(r.bubble.x),y:n(r.bubble.y),w:n(r.bubble.w),h:n(r.bubble.h)}:null,
    style:{keep:r?.style?.keep===true,eraseMode:["text","none"].includes(r?.style?.eraseMode)?r.style.eraseMode:null,fill:r?.style?.fill!==false}
  }))};
 });
 if(pages[0].path.toLowerCase()===pages[1].path.toLowerCase())stop("duplicate-target-entry");
 return pages;
}
