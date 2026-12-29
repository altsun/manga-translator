// Optional OCR geometry provenance only. No cleanup/paint or model authority.
const HEADER = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
const SHA = /^[a-f0-9]{64}$/;
const MAX_DIMENSION = 65535;
const MAX_TSV_ROWS = 32768;
const MAX_TSV_BYTES = 2_000_000;
const MAX_WORDS = 1024;
const MAX_SOURCE_BYTES = 64 * 1024 * 1024;
const MAX_TEXT_BYTES = 1_000_000;
const boundsKeys = ["x","y","w","h"];
const isRecord = value => !!value && typeof value === "object" && !Array.isArray(value);
const keys = (value, wanted) => isRecord(value) &&
  Object.keys(value).length === wanted.length && wanted.every(key => Object.hasOwn(value,key));
const sameFields = (left,right,names) => keys(left,names) && keys(right,names) &&
  names.every(key=>left[key]===right[key]);
const integer = n => Number.isSafeInteger(n) && n >= 0;
const dimension = n => integer(n) && n > 0 && n <= MAX_DIMENSION;
const decimal = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;
const digits = /^\d+$/;
const confidence = v => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

function parseRow(line) {
  const fields=line.split("\t");
  if(fields.length < 12 || !fields.slice(0,10).every(value=>digits.test(value)) ||
      !decimal.test(fields[10])) return null;
  const nums=fields.slice(0,10).map(Number);
  if(!nums.every(integer))return null;
  const [level,page,,,,,x,y,w,h]=nums;
  const conf=Number(fields[10]),text=fields.slice(11).join("\t").trim();
  if(level<1||level>5||page<1||!Number.isFinite(conf)||conf>100)return null;
  if(level!==5) return conf===-1 && !text ? {level} : null;
  if(conf<0||!text||w<=0||h<=0||!Number.isSafeInteger(x+w)||!Number.isSafeInteger(y+h))
    return null;
  return {level,word:{text,conf:conf/100,x,y,w,h}};
}

// Tesseract.js forwards its GetTSVText string. Accept the canonical named
// schema (BOM/CRLF normalized) or a structurally valid headerless first row,
// including a first word; never infer schema from arbitrary first-line text.
export function parseOcrTsv(tsv) {
  const invalid=()=>({status:"invalid",words:[]});
  if(tsv==null||tsv==="")return {status:"absent",words:[]};
  if(typeof tsv!=="string"||tsv.length>MAX_TSV_BYTES||new TextEncoder().encode(tsv).length>MAX_TSV_BYTES)return invalid();
  const normalized=tsv.replace(/^\uFEFF/,"");
  const lines=normalized.split(/\r?\n/);
  if(lines.length>MAX_TSV_ROWS)return invalid();
  while(lines.at(-1)==="")lines.pop();
  if(!lines.length)return invalid();
  const start=lines[0]===HEADER?1:0;
  const words=[];
  for(let index=start;index<lines.length;index++){
    const row=parseRow(lines[index]);
    if(!row)return invalid();
    if(row.word)words.push(row.word);
  }
  return {status:"valid",words};
}

// Preserve the previous best-effort word-to-text lane if any row is invalid.
// Only the strict whole-document decision can authorize optional geometry.
// The fallback deliberately keeps the old first-row skip and numeric
// coercions; these words are for the pre-existing source-text assignment,
// not evidence. Valid headerless input still retains its first word.
export function parseOcrRecognitionTsv(tsv) {
  const strict=parseOcrTsv(tsv);
  if(strict.status!=="invalid"||typeof tsv!=="string")
    return {words:strict.words,wordStatus:strict.status};
  const words=[];
  for(const row of tsv.split("\n").slice(1)){
    const cols=row.split("\t");
    if(cols.length<12||Number(cols[0])!==5)continue;
    const conf=Number(cols[10]),text=cols.slice(11).join("\t").trim();
    if(!text||conf<0)continue;
    words.push({text,conf:conf/100,x:Number(cols[6]),y:Number(cols[7]),w:Number(cols[8]),h:Number(cols[9])});
  }
  return {words,wordStatus:"invalid"};
}

export function ocrCanvasMap(width,height,crop,padding=6) {
  const x=Math.max(0,crop.x-padding), y=Math.max(0,crop.y-padding);
  const w=Math.min(width,crop.x+crop.w+padding)-x;
  const h=Math.min(height,crop.y+crop.h+padding)-y;
  const scale=Math.max(1.5,Math.min(4,620/Math.max(1,Math.max(w,h))));
  return {kind:"region",x,y,w,h,cw:Math.max(1,Math.round(w*scale)),
    ch:Math.max(1,Math.round(h*scale)),padding,rotation:0};
}
const mapKeys=["kind","x","y","w","h","cw","ch","padding","rotation"];
const regionKeys=["id","x","y","w","h"];
function inside(box,container) {
  return box.x>=container.x&&box.y>=container.y&&box.x+box.w<=container.x+container.w&&
    box.y+box.h<=container.y+container.h;
}
function boxValid(box) {
  return keys(box,boundsKeys)&&integer(box.x)&&integer(box.y)&&dimension(box.w)&&dimension(box.h)&&
    Number.isSafeInteger(box.x+box.w)&&Number.isSafeInteger(box.y+box.h);
}
function axisRegion(region,width,height) {
  if(!region||typeof region.id!=="string"||!region.id||region.id.length>256||
      (region.shape!=null&&region.shape!=="rect")||(region.rot!=null&&region.rot!==0)||region.quad!=null)
    return null;
  const box={x:region.x,y:region.y,w:region.w,h:region.h};
  if(!boxValid(box)||!inside(box,{x:0,y:0,w:width,h:height}))return null;
  return {id:region.id,...box};
}
function config(settings) {
  const mode=settings?.ocrMode??"region",lang=settings?.ocrLang??"jpn";
  if(!["region","page"].includes(mode)||typeof lang!=="string"||!/^[a-zA-Z0-9_+.-]{1,64}$/.test(lang))
    return null;
  return {mode,lang};
}
export function pageOcrMap(width,height) {
  return {kind:"page",x:0,y:0,w:width,h:height,cw:width,ch:height,padding:0,rotation:0};
}
function expectedMap(context) {
  return context.mode==="region"?ocrCanvasMap(context.width,context.height,context.region,8)
    :pageOcrMap(context.width,context.height);
}

// Crop is a page-aligned rectangle. Any unsupported rotation/quad, invalid
// page dimensions or mapping mismatch is declined, not guessed.
export function mapOcrBox(input,map,region) {
  if(!boxValid(input)||!keys(map,mapKeys)||map.rotation!==0||
      !integer(map.x)||!integer(map.y)||!dimension(map.w)||!dimension(map.h)||
      !integer(map.cw)||!integer(map.ch)||map.cw<=0||map.ch<=0||
      map.cw>4*MAX_DIMENSION||map.ch>4*MAX_DIMENSION||
      input.x+input.w>map.cw||input.y+input.h>map.ch)return null;
  const x=map.x+Math.floor(input.x*map.w/map.cw);
  const y=map.y+Math.floor(input.y*map.h/map.ch);
  const right=map.x+Math.ceil((input.x+input.w)*map.w/map.cw);
  const bottom=map.y+Math.ceil((input.y+input.h)*map.h/map.ch);
  const output={x,y,w:right-x,h:bottom-y};
  return boxValid(output)&&inside(output,region)?output:null;
}

function pageLayout(page) {
  if (!Array.isArray(page.regions) || page.regions.length > 1024) return null;
  const rows=[]; const ids=new Set();
  for (const item of page.regions) {
    const rect=axisRegion(item,page.width,page.height);
    // Refuse page-mode geometry whenever assignment includes a shape whose
    // exact coordinate contract is not implemented.
    if (!rect || ids.has(rect.id)) return null;
    ids.add(rect.id);rows.push(rect);
  }
  return JSON.stringify(rows);
}
export function captureOcrContext(page,region,settings) {
  const cfg=config(settings),width=page?.width,height=page?.height;
  if(!cfg||!dimension(width)||!dimension(height)||typeof page.id!=="string"||!page.id||page.id.length>256||
      !(page.imageBlob instanceof Blob)||page.imageBlob.size===0||page.imageBlob.size>MAX_SOURCE_BYTES||
      page.pending||typeof region?.source!=="string"||region.style?.keep===true)return null;
  const geometry=axisRegion(region,width,height);
  if(!geometry)return null;
  // Page OCR assignment depends on the complete current region map. The
  // layout digest is verified on restore; region OCR only binds its crop.
  const layout = cfg.mode === "page" ? pageLayout(page) : null;
  if (cfg.mode === "page" && layout === null) return null;
  return Object.freeze({blob:page.imageBlob,pageId:page.id,width,height,
    region:Object.freeze(geometry),...cfg,layout,source:region.source});
}

function sameContext(left,right,includeSource=true) {
  return !!left&&!!right&&left.blob===right.blob&&left.pageId===right.pageId&&
    left.width===right.width&&left.height===right.height&&left.mode===right.mode&&left.lang===right.lang&&left.layout===right.layout&&
    sameFields(left.region,right.region,regionKeys)&&(!includeSource||left.source===right.source);
}

const imageHashes=new WeakMap();
async function shaBytes(bytes) {
  try {
    if(!globalThis.crypto?.subtle)return null;
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),
      value=>value.toString(16).padStart(2,"0")).join("");
  }catch{return null;}
}
function imageHash(blob) {
  if(!imageHashes.has(blob)){
    imageHashes.set(blob,Promise.resolve().then(()=>blob.arrayBuffer()).then(shaBytes,()=>null));
  }
  return imageHashes.get(blob);
}
async function sourceHash(source) {
  if(typeof source!=="string"||source.length>MAX_TEXT_BYTES||/[\uD800-\uDFFF]/u.test(source))return null;
  const bytes=new TextEncoder().encode(source);
  if(bytes.length>MAX_TEXT_BYTES)return null;
  return shaBytes(bytes);
}
const evidenceKeys=["version","imageSha256","sourceSha256","pageId","width","height","region","mode","lang","layoutSha256","map","boxes"];
function mappedWords(words,map,context) {
  if(!Array.isArray(words)||!words.length||words.length>MAX_WORDS)return null;
  const boxes=[];
  for(const word of words){
    if(!isRecord(word)||!confidence(word.conf))return null;
    const input={x:word.x,y:word.y,w:word.w,h:word.h};
    const page=mapOcrBox(input,map,context.region);
    if(!page)return null;
    boxes.push({input,page,conf:word.conf});
  }
  return boxes;
}
function freezeEvidence(value) {
  Object.freeze(value.region);Object.freeze(value.map);
  for(const box of value.boxes){Object.freeze(box.input);Object.freeze(box.page);Object.freeze(box);}
  Object.freeze(value.boxes);return Object.freeze(value);
}
function exactStructure(raw,context) {
  if(!context||!keys(raw,evidenceKeys)||raw.version!==1||
      typeof raw.imageSha256!=="string"||!SHA.test(raw.imageSha256)||
      typeof raw.sourceSha256!=="string"||!SHA.test(raw.sourceSha256)||
      raw.pageId!==context.pageId||raw.width!==context.width||raw.height!==context.height||
      raw.mode!==context.mode||raw.lang!==context.lang||
      (context.mode==="page"?(typeof raw.layoutSha256!=="string"||!SHA.test(raw.layoutSha256)):raw.layoutSha256!==null)||!sameFields(raw.region,context.region,regionKeys)||
      !sameFields(raw.map,expectedMap(context),mapKeys)||!Array.isArray(raw.boxes)||
      !raw.boxes.length||raw.boxes.length>MAX_WORDS)return null;
  const boxes=[];
  for(const box of raw.boxes){
    if(!keys(box,["input","page","conf"])||!confidence(box.conf))return null;
    const projected=mapOcrBox(box.input,raw.map,context.region);
    if(!projected||!sameFields(projected,box.page,boundsKeys))return null;
    boxes.push({input:{...box.input},page:projected,conf:box.conf});
  }
  return freezeEvidence({...raw,region:{...context.region},map:{...raw.map},boxes});
}

// Evidence prepared from current OCR is not transferable until publication
// checks that all captured pre-OCR identities still agree.
const prepared=new WeakMap(),bindings=new WeakMap();
export async function prepareOcrEvidence(context,source,result) {
  if(!context||!result||result.wordStatus!=="valid"||
      !sameFields(result.map,expectedMap(context),mapKeys))return null;
  const boxes=mappedWords(result.words,result.map,context);
  if(!boxes)return null;
  const [imageSha256,sourceSha256,layoutSha256]=await Promise.all([imageHash(context.blob),sourceHash(source),
    context.layout===null?null:sourceHash(context.layout)]);
  if(!imageSha256||!sourceSha256||(context.layout!==null&&!layoutSha256))return null;
  const evidence=freezeEvidence({version:1,imageSha256,sourceSha256,pageId:context.pageId,width:context.width,
    height:context.height,region:{...context.region},mode:context.mode,lang:context.lang,layoutSha256,
    map:{...result.map},boxes});
  prepared.set(evidence,{context,source});return evidence;
}
export function publishOcrSource(page,region,settings,context,source,evidence) {
  const live=captureOcrContext(page,region,settings);
  const proof=prepared.get(evidence);
  const admissible=sameContext(context,live)&&sameContext(proof?.context,context)&&proof.source===source;
  delete region.ocrEvidence;
  region.source=source;
  if(!admissible)return false;
  const current=captureOcrContext(page,region,settings);
  if(!current)return false;
  region.ocrEvidence=evidence;bindings.set(evidence,current);prepared.delete(evidence);
  return true;
}

export function currentOcrEvidence(page,region,settings) {
  const evidence=region?.ocrEvidence;
  return evidence&&sameContext(bindings.get(evidence),captureOcrContext(page,region,settings))?evidence:null;
}
export function clearOcrEvidence(region) {
  if(isRecord(region))delete region.ocrEvidence;
}
export function clearProjectOcrEvidence(project) {
  const pages=Array.isArray(project?.chapters)?project.chapters.flatMap(chapter=>chapter.pages||[]):project?.pages||[];
  for(const page of pages)for(const region of page.regions||[])clearOcrEvidence(region);
}
export function prunePageOcrEvidence(page,settings) {
  for(const region of page?.regions||[]){
    if(region?.ocrEvidence&&!currentOcrEvidence(page,region,settings))clearOcrEvidence(region);
  }
}

// A snapshot keeps only locally bound evidence. Copy the private binding
// across trusted snapshots, never from JSON/IndexedDB. No extra OCR text.
export function snapshotOcrRegions(page,settings) {
  if(!Array.isArray(page?.regions))return page?.regions;
  return page.regions.map(region=>{
    if(!isRecord(region))return structuredClone(region);
    const {ocrEvidence,...rest}=region;
    const copy=structuredClone(rest),valid=currentOcrEvidence(page,region,settings);
    if(valid){
      const cloned=freezeEvidence(structuredClone(valid));
      copy.ocrEvidence=cloned;bindings.set(cloned,captureOcrContext(page,copy,settings));
    }
    return copy;
  });
}

// Archive/DB evidence is optional and untrusted until exact original bytes,
// source text, geometry and mapping have been independently revalidated.
export async function admitPageOcrEvidence(page,settings) {
  for(const region of page?.regions||[]){
    if(!isRecord(region)||!Object.hasOwn(region,"ocrEvidence"))continue;
    const context=captureOcrContext(page,region,settings),raw=region.ocrEvidence;
    delete region.ocrEvidence;
    const evidence=exactStructure(raw,context);
    if(!evidence)continue;
    const [imageSha256,sourceSha256,layoutSha256]=await Promise.all([imageHash(context.blob),sourceHash(context.source),
      context.layout===null?null:sourceHash(context.layout)]);
    const current=captureOcrContext(page,region,settings);
    if(imageSha256!==evidence.imageSha256||sourceSha256!==evidence.sourceSha256||layoutSha256!==evidence.layoutSha256||
        !sameContext(context,current)||region.ocrEvidence!=null)continue;
    region.ocrEvidence=evidence;bindings.set(evidence,current);
  }
}
export async function admitProjectOcrEvidence(project) {
  const pages=Array.isArray(project?.chapters)?project.chapters.flatMap(chapter=>chapter.pages||[]):project?.pages||[];
  for(const page of pages)await admitPageOcrEvidence(page,project.settings);
}

function sameEvidence(a,b) {
  return keys(a,evidenceKeys)&&keys(b,evidenceKeys)&&
    ["version","imageSha256","sourceSha256","pageId","width","height","mode","lang","layoutSha256"].every(key=>a[key]===b[key])&&
    sameFields(a.region,b.region,regionKeys)&&sameFields(a.map,b.map,mapKeys)&&
    Array.isArray(a.boxes)&&Array.isArray(b.boxes)&&a.boxes.length<=MAX_WORDS&&a.boxes.length===b.boxes.length&&
    a.boxes.every((box,index)=>{
      const other=b.boxes[index];
      return keys(box,["input","page","conf"])&&keys(other,["input","page","conf"])&&box.conf===other.conf&&
        sameFields(box.input,other.input,boundsKeys)&&sameFields(box.page,other.page,boundsKeys);
    });
}

// Workspace v3 carries outer metadata and nested legacy data. Do not choose
// between independently inconsistent copies; absence or disagreement drops
// only optional OCR geometry, preserving original/clean/regions.
export function reconcileWorkspaceOcrEvidence(regions,outerRegions) {
  const byId=new Map((outerRegions||[]).map(region=>[region?.id,region]));
  for(const region of regions||[]){
    if(region?.ocrEvidence&&!sameEvidence(region.ocrEvidence,byId.get(region.id)?.ocrEvidence))
      clearOcrEvidence(region);
  }
}
