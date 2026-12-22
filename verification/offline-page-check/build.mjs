
import {createHash} from "node:crypto";
import {readFileSync as read,writeFileSync as write} from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
const sha="ff54c5c5c6ec8f2c33f99110f9c7a78c423d5bba";
const root=process.env.MANGA_DIAGNOSTIC_REPO;
if(!root)throw Error("Set MANGA_DIAGNOSTIC_REPO to the repository worktree");
const paths=[
  "src/inpaint.js",
  "src/cleanup-policy.js",
  "verification/cleanup-baseline/line-mask.mjs",
  "verification/cleanup-baseline/instrument-inpaint.mjs",
  "src/browser-deps.js",
  "src/detector.js",
  "src/regions.js",
  "src/ink-mask.js",
  "src/flat-paper.js",
  "src/reconstruct-cleanup.js",
  "src/inpaint-texture.js",
  "src/util.js",
  "src/text-case.js",
  "src/typography-policy.js"
];
const pinnedFile=name=>execFileSync("git",["-C",root,"show",sha+":"+name],{encoding:"utf8",maxBuffer:1024*1024});
const sources=Object.fromEntries(paths.map(name=>[name,pinnedFile(name)]));
// Separate source receipt used only by the synthetic native exporter test.
// It is not bundled into, imported by, or visible to the diagnostic HTML.
write("synthetic-native-export-source.json",JSON.stringify({
 sha, project:pinnedFile("src/project.js"), keep:pinnedFile("src/page-policy.js"),
 profile:pinnedFile("src/translation-profile.js"),
}));
const instrumentKey="verification/cleanup-baseline/instrument-inpaint.mjs";
const {instrumentInpaint}=await import("data:text/javascript,"+encodeURIComponent(sources[instrumentKey]));
delete sources[instrumentKey];
sources["src/diagnostic-inpaint-variant.js"]=instrumentInpaint(sources["src/inpaint.js"]);
const graph={};
for(const [key,source] of Object.entries(sources)){
 const deps=[];
 const body=source.replace(/(\bfrom\s+|\bimport\s*)(["'])(\.\/[^"']+)\2/g,(_match,prefix,_q,spec)=>{
   const dest=path.posix.normalize(path.posix.join(path.posix.dirname(key),spec));
   if(!Object.hasOwn(sources,dest))throw Error("unbundled dependency "+dest);
   const i=deps.push(dest)-1;
   return prefix+JSON.stringify("MANA_BUNDLED_IMPORT_"+i+"_END");
 });
 graph[key]={deps,body};
}
const encoded=JSON.stringify(graph).replaceAll("<","\\u003c");
const init="const graph="+encoded+";\n"+String.raw`
async function frozenModules(){
 const loaded=new Map(), visiting=new Set(), urls=[];
 function get(key){
  if(loaded.has(key))return loaded.get(key);
  if(visiting.has(key)||!graph[key])stop("module-graph");
  visiting.add(key);const {deps,body}=graph[key];
  const content=body.replace(/MANA_BUNDLED_IMPORT_(\d+)_END/g,(_,i)=>get(deps[Number(i)]));
  const url=URL.createObjectURL(new Blob([content],{type:"text/javascript"}));
  urls.push(url);loaded.set(key,url);visiting.delete(key);return url;
 }
 try{
  const [a,b,c,d,e]=await Promise.all([
    import(get("src/inpaint.js")),import(get("src/diagnostic-inpaint-variant.js")),
    import(get("src/cleanup-policy.js")),import(get("src/regions.js")),
    import(get("verification/cleanup-baseline/line-mask.mjs"))]);
  return {original:a.inpaintImage,instrumented:b.inpaintImage,cleanupCrop:c.cleanupCrop,pathShape:d.pathShape,lineMask:e.lineMask};
 }finally{for(const url of urls)URL.revokeObjectURL(url);}
}
`;
const script=[init,read("core.js","utf8"),read("diagnostic.js","utf8")].join("\n");
if(/<\/script/i.test(script))throw Error("script boundary");
const hash=createHash("sha256").update(script).digest("base64");
const csp="default-src 'none'; script-src 'sha256-"+hash+"' blob:; connect-src 'none'; img-src 'none'; style-src 'none'; object-src 'none'; worker-src 'none'; child-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
write("manga-origins-local-check.html","<!doctype html><html lang=vi><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\""+csp+"\"><title>Kiểm tra Manga Translator ngoại tuyến</title><h1>Kiểm tra trang 13–14 (chỉ đọc, ngoại tuyến)</h1><p>Mở file HTML này trong Chrome. Cậu có thể ngắt Wi-Fi để yên tâm hơn, nhưng không bắt buộc. Chọn file .mtproj đang có; không cần xuất file mới. Không tải ảnh lên, lưu sửa đổi, hay gọi AI.</p><p>Kết quả chỉ là số đo mặt nạ và tái tạo phẳng ở từng vùng độc lập. Không đánh giá khỏi lem/chất lượng thật khi thiếu nhãn độc lập; không đo ảnh JPEG/WebP, vùng chồng, lớp cọ hoặc đường chạy model.</p><label>File dự án <input id=project type=file accept=.mtproj></label><pre id=result role=status></pre><p>Mã nguồn Manga Translator cố định tại "+sha+"</p><script>"+script+"</script></html>");
