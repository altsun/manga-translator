
function canvas(w,h){const c=document.createElement("canvas");c.width=w;c.height=h;return c;}
function snap(c){return c.getContext("2d").getImageData(0,0,c.width,c.height).data;}
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
function runs(mask,w,h,x0,y0){
 const out=[];
 for(let y=0;y<h;y++)for(let x=0;x<w;){if(!mask[y*w+x]){x++;continue;}const start=x++;while(x<w&&mask[y*w+x])x++;out.push([start,y,x-start]);}
 return {kind:"runs",x:x0,y:y0,w,h,runs:out};
}
async function png(c){
 const b=await new Promise(done=>c.toBlob(done,"image/png"));
 if(!b?.size||b.type!=="image/png")stop("png-roundtrip");
 const bm=await createImageBitmap(b);
 try{const out=canvas(bm.width,bm.height);out.getContext("2d").drawImage(bm,0,0);return snap(out);}finally{bm.close();}
}
function inRunsMask(pathShape,s,w,h){
 const c=canvas(w,h), ctx=c.getContext("2d");pathShape(ctx,s);ctx.fill();
 const rgba=snap(c);return Uint8Array.from({length:w*h},(_,p)=>Number(rgba[4*p+3]!==0));
}
// Keep both bounded before any neighbor scan, canvas crop, or selector work.
// Pixel requests rejected by the gate do not spend either budget.
const SELECTOR_REGION_LIMIT=64, SELECTOR_PIXEL_LIMIT=1048576;
function reserveSelectorWork(budget,pixels){
 if(!Number.isSafeInteger(pixels)||pixels<1||budget.regions<1||pixels>budget.pixels)return false;
 budget.regions--;budget.pixels-=pixels;return true;
}
function summary(page,status){return {page,status,detected:0,selectorAccepted:0,selectorAbstained:0,selectorBudgetAbstained:0,skippedKeep:0,
 unsupported:0,notCompared:0,coupled:0,modelRequired:0,comparedFlat:0,baselineMaskPixels:0,candidateMaskPixels:0,
 baselineChangedPixels:0,candidateChangedPixels:0,baselineOnlyChangedPixels:0,candidateOnlyChangedPixels:0};}
function regionOK(r,w,h){
 return ["text_bubble","text_free"].includes(r.cls)&&r.shape==="rect"&&r.rot===0&&r.style.eraseMode==="text"&&r.style.fill&&
  [r.x,r.y,r.w,r.h].every(Number.isFinite)&&r.x>=0&&r.y>=0&&r.w>=3&&r.h>=3&&r.x+r.w<=w&&r.y+r.h<=h;
}
const archiveDetails=new Set(["zip-prefix","zip-directory","zip-structure","zip-entry","zip-entry-flags","zip-entry-size",
 "zip-manifest-missing","zip-target-missing","zip-name-role-collision","zip-name-scope","zip-name-basename","zip-name-unsafe-char","zip-name-length","zip-image-role-alias","zip-name-encoding","zip-name-alias","zip-extra-unsupported","zip-local","zip-entry-overlap-or-gap",
 "entry-size","entry-checksum","duplicate-target-entry"]);
function archiveDetail(e){return archiveDetails.has(e?.message)?e.message:null;}
const manifestDetails=new Set(["manifest-utf8","manifest-json","manifest-object","manifest-version","manifest-app","manifest-page-list","manifest-page-limit"]);
function manifestDetail(e){return manifestDetails.has(e?.message)?e.message:null;}
// Never display raw exceptions: parsers and browser decoders may include private text.
function diagnosticFailure(e){
 const key=e?.message;
 if(["archive-limit","entry-limit","entry-decompressed-limit"].includes(key))return "size-limit";
 if(archiveDetail(e))return "archive-unsupported";
 if(manifestDetail(e)||["png-unsupported","png-dimensions","png-structure"].includes(key))return "page-format";
 if(["browser-no-deflate","browser-image-decode","png-roundtrip"].includes(key))return "browser-decoder";
 return "validation-failed";
}
const failureLabels={
 "size-limit":"vượt giới hạn dung lượng hoặc giải nén",
 "archive-unsupported":"cấu trúc ZIP của file dự án không được hỗ trợ",
 "page-format":"định dạng dự án, trang hoặc ảnh không thuộc phạm vi kiểm tra",
 "browser-decoder":"trình duyệt không giải mã được dữ liệu hoặc ảnh",
 "validation-failed":"không kiểm chứng được dữ liệu đầu vào hoặc kết quả so sánh",
};
async function evaluate(page,b,mod){
 const {width:w,height:h}=pngBounds(b);
 let bitmap;
 try{bitmap=await createImageBitmap(new Blob([b],{type:"image/png"}));}
 catch{stop("browser-image-decode");}
 try{
  if(bitmap.width!==w||bitmap.height!==h)stop("png-dimensions");
  const src=canvas(w,h),ctx=src.getContext("2d",{willReadFrequently:true});ctx.drawImage(bitmap,0,0);
  const {regions}=page, originalRGBA=snap(src), out=summary(page.page,"diagnostic-only");
  if((page.cachedW!==null&&page.cachedW!==w)||(page.cachedH!==null&&page.cachedH!==h))out.cachedDimensionsDiffer=true;
  const sane=regions.map(r=>regionOK(r,w,h));
  let compared=0;
  const budget={regions:SELECTOR_REGION_LIMIT,pixels:SELECTOR_PIXEL_LIMIT};
  for(let i=0;i<regions.length;i++){
   const r=regions[i];
   if(!["text_bubble","text_free"].includes(r.cls))continue;
   out.detected++;
   if(r.style.keep){out.skippedKeep++;continue;}
   if(!sane[i]){out.unsupported++;continue;}
   const crop=mod.cleanupCrop(r,w,h);
   if(!crop||crop.w*crop.h>262144){out.unsupported++;continue;}
   if(!reserveSelectorWork(budget,crop.w*crop.h)){out.selectorBudgetAbstained++;continue;}
   const fc=crop.focus;
   const keep=[];
   let couple=false;
   // Do not run a singleton comparison on overlapping or non-rectangular context.
   const guard={x:crop.x-12,y:crop.y-12,w:crop.w+24,h:crop.h+24};
   for(let j=0;j<regions.length;j++)if(j!==i){
    const k=regions[j];
    if([k.x,k.y,k.w,k.h].some(v=>!Number.isFinite(v))||k.w<=0||k.h<=0||k.shape!=="rect"||k.rot!==0){couple=true;continue;}
    const rect={x:Math.floor(k.x)-3,y:Math.floor(k.y)-3,w:Math.ceil(k.x+k.w)-Math.floor(k.x)+6,h:Math.ceil(k.y+k.h)-Math.floor(k.y)+6};
    if(overlap(guard,rect))couple=true;
    if(!k.style.keep||!overlap(crop,rect))continue;
    const left=Math.max(crop.x,rect.x), top=Math.max(crop.y,rect.y), right=Math.min(crop.x+crop.w,rect.x+rect.w), bottom=Math.min(crop.y+crop.h,rect.y+rect.h);
    keep.push({x:left-crop.x,y:top-crop.y,width:right-left,height:bottom-top});
   }
   const px=ctx.getImageData(crop.x,crop.y,crop.w,crop.h).data;
   const picked=mod.lineMask({source:px,width:crop.w,height:crop.h,box:{x:fc.x,y:fc.y,width:fc.w,height:fc.h},keep});
   if(!picked.mask){out.selectorAbstained++;continue;}
   out.selectorAccepted++;
   if(couple){out.coupled++;out.notCompared++;continue;}
   if(compared++>=12){out.notCompared++;continue;}
   const modelBarrier=Error("offline-model-blocked");
   const run=async(method,opts)=>{try{return await method(src,[r],opts);}catch(error){if(error!==modelBarrier)throw error;return null;}};
   Object.defineProperty(globalThis,"ort",{configurable:true,get(){throw modelBarrier;}});
   try{
    const base=await run(mod.original);
    if(!base){out.modelRequired++;out.notCompared++;continue;}
    if(base.flat!==1||base.processed!==1||base.skipped!==0||base.reconstructed){out.notCompared++;continue;}
    let trace=null;
    const traced=await run(mod.instrumented,{flatShape(shape,ink){if(trace)stop("trace-multiple");trace={shape,ink:[...ink]};return shape;}});
    if(!trace||!traced||traced.flat!==base.flat||traced.processed!==base.processed||traced.skipped!==base.skipped)stop("trace-drift");
    const baseline=await png(base.canvas);
    if(!same(baseline,await png(traced.canvas)))stop("trace-drift");
    const newShape=runs(picked.mask,crop.w,crop.h,crop.x,crop.y);
    let hits=0;
    const changed=await run(mod.instrumented,{flatShape(_shape,ink){if(++hits!==1||!same(ink,trace.ink))stop("compositor-drift");return newShape;}});
    if(!changed||hits!==1||changed.flat!==base.flat||changed.processed!==base.processed||changed.skipped!==base.skipped)stop("compositor-drift");
    const bMask=inRunsMask(mod.pathShape,trace.shape,w,h), cMask=inRunsMask(mod.pathShape,newShape,w,h);
    const candidate=await png(changed.canvas);
    for(let p=0;p<w*h;p++){
     const [x,y]=[p%w,Math.floor(p/w)];
     const inCrop=x>=crop.x&&x<crop.x+crop.w&&y>=crop.y&&y<crop.y+crop.h;
     const shouldMask=inCrop&&picked.mask[(y-crop.y)*crop.w+x-crop.x]===1;
     if(cMask[p]!==Number(shouldMask))stop("candidate-mask-drift");
     let bc=false,cc=false;
     for(let ch=4*p;ch<4*p+4;ch++){if(baseline[ch]!==originalRGBA[ch])bc=true;if(candidate[ch]!==originalRGBA[ch])cc=true;}
     if(cc&&!shouldMask)stop("outside-mask-write");
     out.baselineMaskPixels+=bMask[p];out.candidateMaskPixels+=cMask[p];out.baselineChangedPixels+=+bc;out.candidateChangedPixels+=+cc;
     out.baselineOnlyChangedPixels+=Number(bc&&!cc);out.candidateOnlyChangedPixels+=Number(cc&&!bc);
    }
    out.comparedFlat++;
   }finally{delete globalThis.ort;}
  }
  if(!same(snap(src),originalRGBA))stop("source-changed");
  return out;
 }finally{bitmap.close();}
}
async function diagnostic(file,mod){
 if(!file||file.size<22||file.size>ARCHIVE_CAP)stop("archive-limit");
 const bytes=new Uint8Array(await file.arrayBuffer());
 const entries=indexZip(bytes);
 const pBytes=await unpack(bytes,entries,"project.json",MANIFEST_CAP);
 let json,manifest;
 try{json=new TextDecoder("utf-8",{fatal:true}).decode(pBytes);}catch{stop("manifest-utf8");}
 try{manifest=JSON.parse(json);}catch{stop("manifest-json");}
 const pages=chosenPages(manifest);
 const result=[];
 for(const p of pages){
  if(p.detail){result.push({...summary(p.page,"page-not-measured"),detail:p.detail});continue;}
  if(p.keep||p.brush){result.push(summary(p.page,p.keep?"keep-page":"brush-edits-not-compared"));continue;}
  try{result.push(await evaluate(p,await unpack(bytes,entries,p.path,IMAGE_CAP),mod));}
  catch(error){
   const detail=archiveDetail(error)??(["png-unsupported","png-dimensions","png-structure"].includes(error?.message)?error.message:null);
   result.push({...summary(p.page,"page-not-measured-input-or-invariant"),reason:diagnosticFailure(error),...(detail?{detail}:{})});
  }
 }
 return result;
}
const chooser=document.getElementById("project"), status=document.getElementById("result");
chooser.addEventListener("change",async()=>{
 const file=chooser.files?.[0];
 chooser.value="";
 if(!file)return;
 chooser.disabled=true;status.textContent="Đang kiểm tra trong bộ nhớ…";
 try{status.textContent=JSON.stringify(await diagnostic(file,await frozenModules()),null,2);}
 catch(error){const reason=diagnosticFailure(error);const detail=archiveDetail(error)??manifestDetail(error);status.textContent="Không đo được: "+failureLabels[reason]+" ("+reason+(detail?": "+detail:"")+"). Không có dữ liệu gửi đi.";}
 finally{chooser.disabled=false;}
});
