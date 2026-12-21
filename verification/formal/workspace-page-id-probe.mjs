// Native Chrome fixture, loaded only by the local ChromeDriver verifier.
import { loadJSZip } from "../../src/browser-deps.js";
import { prepareSavedProject } from "../../src/project-open.js";
import {
  exportWorkspaceProject, importWorkspaceProject, loadProjectById, persistProject, restoreWorkspace,
} from "../../src/workspace.js";

const PNG = [
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==",
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNkYPjPwMDAxMDAwMDAAAALHwEDmIWXfgAAAABJRU5ErkJggg==",
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8//8/AwMDEwMDAwMDAwAkBgMB/DXemwAAAABJRU5ErkJggg==",
].map(s => Uint8Array.from(atob(s), c => c.charCodeAt(0)));
const assert = (truth, label) => { if (!truth) throw new Error(label); };
const same = (a,b,label) => assert(JSON.stringify(a)===JSON.stringify(b),label);
const request = r => new Promise((ok,no) => {
  r.onsuccess=()=>ok(r.result);
  r.onerror=()=>no(r.error);
});
const database = () => request(indexedDB.open("manga-translator-v2", 1));
const hash = async b => b
  ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
      b instanceof Blob ? await b.arrayBuffer() : b)), n => n.toString(16).padStart(2,"0")).join("")
  : null;
const rejectDuplicate = async (operation,label) => {
  try { await operation(); }
  catch (e) { same(e.code,"workspace-duplicate-page-id",label); return; }
  throw new Error(label + ": unexpected success");
};

async function fixture(JSZip, ids) {
  const zip=new JSZip();
  const chapters=[];
  for (const [i,id] of ids.entries()) {
    const n=i+1, chapterFile=`chapters/000${n}.mtproj`, original=`original-${n}.png`;
    const page={id,mime:"image/png",name:original};
    const inner=new JSZip();
    inner.file(original,PNG[i]);
    if (i===0) inner.file("clean.png",PNG[2]);
    inner.file("project.json",JSON.stringify({version:1,activeId:id,pages:[
      {...page,imageFile:original,...(i===0?{cleanFile:"clean.png"}:{})},
    ]}));
    zip.file(chapterFile,await inner.generateAsync({type:"uint8array"}));
    chapters.push({id:`c${n}`,chapterFile,activePageId:id,pages:[page]});
  }
  zip.file("project.json",JSON.stringify({version:2,id:"fixture",activeChapterId:"c2",activeId:ids[1],chapters}));
  return zip.generateAsync({type:"blob"});
}

async function snapshot() {
  // Read records directly, independent of production hydration.
  const db=await database();
  try {
    const tx=db.transaction(["projects","assets","meta"],"readonly");
    const [projects,assets,last]=await Promise.all([
      request(tx.objectStore("projects").getAll()),request(tx.objectStore("assets").getAll()),
      request(tx.objectStore("meta").get("lastProjectId")),
    ]);
    return {projects,last,assets:await Promise.all(assets.map(async r=>({
      key:r.key,pageId:r.pageId,original:await hash(r.imageBlob),clean:await hash(r.cleanBlob),
    })))};
  } finally { db.close(); }
}

async function checkProject(p, ids, expected) {
  same(p.chapters.map(c=>c.id),["c1","c2"],"chapter order");
  same(p.chapters.map(c=>c.pages[0].id),ids,"page IDs");
  same([p.activeChapterId,p.activeId],["c2",ids[1]],"active selection");
  same(await Promise.all(p.chapters.map(c=>hash(c.pages[0].imageBlob))),expected.slice(0,2),"original bytes");
  same(await Promise.all(p.chapters.map(c=>hash(c.pages[0].cleanBlob))),[expected[2],null],"clean bytes");
}

export async function runWorkspacePageIdProbe() {
  const JSZip=await loadJSZip();
  same(JSZip.version,"3.10.2","pinned JSZip");
  const expected=await Promise.all(PNG.map(hash));
  assert(new Set(expected).size===3,"fixture bytes must differ");
  const valid=await fixture(JSZip,["a","b"]), bad=await fixture(JSZip,["a","a"]);
  const project=await importWorkspaceProject(valid,undefined,{forLocalStorage:true});
  await persistProject(project);
  await checkProject(await loadProjectById(project.id),["a","b"],expected);
  const before=await snapshot();
  same(before.assets.map(a=>a.original),expected.slice(0,2),"distinct raw IndexedDB records");
  same(before.assets.map(a=>a.clean),[expected[2],null],"raw IndexedDB clean bytes");

  const backup=await exportWorkspaceProject(project);
  await checkProject(await importWorkspaceProject(backup,undefined,{forLocalStorage:true}),["a","b"],expected);
  const raw=await importWorkspaceProject(bad);
  await checkProject(raw,["a","a"],expected);
  await checkProject(await importWorkspaceProject(await exportWorkspaceProject(raw)),["a","a"],expected);

  // Native storage/import pipeline probe. The exact editor call site and the
  // mutation dropping its real opt-in are exercised by check-workspace-page-ids.mjs.
  let checkpoint=0,write=0,decode=0;
  await rejectDuplicate(()=>prepareSavedProject(bad, file=>importWorkspaceProject(file,async()=>{
    decode++; throw new Error("unexpected decode");
  },{forLocalStorage:true}), async p=>{write++;await persistProject(p);},
  async()=>{checkpoint++;await persistProject(project);}),"duplicate local-storage import pipeline");
  same([checkpoint,write,decode],[0,0,0],"duplicate open stops before checkpoint, save or decode");
  await rejectDuplicate(()=>persistProject(raw),"duplicate persist");
  const updated=await loadProjectById(project.id);
  updated.chapters[1].pages[0]={id:"a",pending:true};
  await rejectDuplicate(()=>persistProject(updated),"pending/complete collision");
  same(await snapshot(),before,"rejected operations mutated stored state");

  const sibling=await loadProjectById(project.id);
  sibling.chapters[1].pages[0].cleanBlob=new Blob([PNG[0]],{type:"image/png"});
  await persistProject(sibling);
  const siblingAssets=(await snapshot()).assets;
  same(siblingAssets[0],before.assets[0],"sibling-only edit changed chapter 1");
  same(siblingAssets[1],{...before.assets[1],clean:expected[0]},"sibling clean image update");

  // Seed the shape left by a pre-patch save, directly, in the disposable
  // browser profile only: two same-ID rows and only the later asset bytes.
  const db=await database();
  try {
    const tx=db.transaction(["projects","assets"],"readwrite");
    const complete=new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error);});
    const row=structuredClone(before.projects[0]);
    const projectId=row.id;
    row.chapters[1].pages[0].id="a";
    const assets=tx.objectStore("assets");
    assets.delete(`${projectId}::b`);
    assets.put({key:`${projectId}::a`,projectId,pageId:"a",imageBlob:new Blob([PNG[1]],{type:"image/png"})});
    tx.objectStore("projects").put(row);
    await complete;
  } finally { db.close(); }
  const legacy=await snapshot();
  same(legacy.assets.map(a=>a.original),[expected[1]],"legacy setup really lost the first image");
  await rejectDuplicate(()=>loadProjectById(project.id),"ambiguous old storage read");
  same(await snapshot(),legacy,"ambiguous read mutated old storage");

  // Leave a good last-project pointer for the separate native page reload.
  await persistProject(await importWorkspaceProject(valid,undefined,{forLocalStorage:true}));
  return {positives:["native save/load", "valid ZIP round-trip", "lossless portable duplicate ZIP",
    "sibling clean update isolates assets"],
    negatives:["duplicate UI open before checkpoint", "duplicate save", "pending/complete collision",
      "ambiguous pre-existing storage read"], unchanged:true};
}

export async function verifyWorkspacePageIdReload() {
  await checkProject(await restoreWorkspace(),["a","b"],await Promise.all(PNG.map(hash)));
  return "restored both original images after actual page reload";
}
