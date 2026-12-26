"""Native Chromium receipt witness using disposable origin + actual editor input.

Run: CHROMIUM_PATH=/usr/bin/chromium python verification/autosave/browser.py
Requires the existing Playwright installation and pinned npm dependencies.
All storage, images, titles and edits are synthetic; no external traffic.
"""
import io
import json
import os
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlsplit
from zipfile import ZipFile
from playwright.sync_api import sync_playwright

if not __debug__:
    raise SystemExit("Run browser verification without Python optimization")
ROOT = Path(os.environ.get("MANGA_AUTOSAVE_TEST_ROOT", Path(__file__).resolve().parents[2])).resolve()
BASELINE = os.environ.get("MANGA_AUTOSAVE_BASELINE") == "1"
SEED = """async()=> {
 const {makeProject,makeChapter}=await import('/src/workspace-model.js');
 const {makeRegion}=await import('/src/regions.js');
 const {persistProject,setLastProjectId}=await import('/src/workspace.js');
 const c=document.createElement('canvas'); c.width=120;c.height=64;
 const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,120,64);
 ctx.fillStyle='black';ctx.fillRect(10,10,30,8);
 const imageBlob=await new Promise(r=>c.toBlob(r,'image/png'));
 for(const id of ['fixture-two','fixture-one']){
   const region=makeRegion({cls:'text_free',box:{x:5,y:5,w:70,h:40}});
   region.text='Original';region.source='';
   const page={id:id+'-page',name:'synthetic.png',width:120,height:64,mime:'image/png',
    imageBlob,cleanBlob:null,sourceUrl:null,brushMask:null,keepOriginal:false,
    thumb:c.toDataURL('image/png'),regions:[region]};
   const chapter=makeChapter({id:id+'-chapter',kind:'manual',title:'Synthetic chapter'});
   chapter.pages=[page];chapter.activePageId=page.id;
   const p=makeProject({id,name:id,chapters:[chapter]});
   await persistProject(p);await setLastProjectId(id);
 }
}"""
RAW_READ = """async(id)=>{
 const db=await new Promise((ok,bad)=>{const r=indexedDB.open('manga-translator-v2');
  r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
 const tx=db.transaction(['projects','assets'],'readonly');
 const read=r=>new Promise((ok,bad)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
 const [p,assets]=await Promise.all([read(tx.objectStore('projects').get(id)),
  read(tx.objectStore('assets').index('projectId').getAll(IDBKeyRange.only(id)))]);
 db.close();
 const image=assets[0].imageBlob;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await image.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
 return {text:p.chapters[0].pages[0].regions[0].text, revision:p.revision, hash};
}"""
# The injected get hook runs after writeProject captures metadata/assets but
# before the real IDB read's success event. Dispatch the actual input event
# at that point, then refuse the second transaction by throwing synthetic
# QuotaExceededError at its ordinary put boundary. Native tx.complete/abort
# events, raw IDB storage and actual app DOM are observed independently.
FAULT = """(options={})=>{
 const oldGet=IDBObjectStore.prototype.get,oldPut=IDBObjectStore.prototype.put;
 const f=window.fixture={armed:true,captured:false,committed:false,aborted:false,
  atEdit:null,atCommit:null,abortText:null};
 const ui=()=>document.querySelector('.workspace-save')?.dataset.state||null;
 IDBObjectStore.prototype.get=function(key){
  const req=oldGet.call(this,key);
  if(f.armed && !f.captured && this.name==='projects' && key==='fixture-one' &&
    this.transaction.mode==='readwrite'){
    f.captured=true;
    const tx=this.transaction;
    const field=document.getElementById('fldText');field.value=options.text||'Edit B';
    field.dispatchEvent(new Event('input',{bubbles:true}));
    f.atEdit=ui();
    tx.addEventListener('complete',()=>{
      f.committed=true;
      queueMicrotask(()=>{f.atCommit=ui()});
    },{once:true});
  }
  return req;
 };
 IDBObjectStore.prototype.put=function(value,...args){
  if(options.fail!==false && f.armed && f.committed && !f.aborted && this.name==='projects' && value.id==='fixture-one'){
    f.abortText=value.chapters[0].pages[0].regions[0].text;
    this.transaction.addEventListener('abort',()=>{f.aborted=true;},{once:true});
    throw new DOMException('Synthetic quota refusal','QuotaExceededError');
  }
  return oldPut.call(this,value,...args);
 };
 f.restore=()=>{f.armed=false;IDBObjectStore.prototype.get=oldGet;IDBObjectStore.prototype.put=oldPut};
}"""

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/probe":
            content, media = b"<!doctype html><title>Fixture seed</title>", "text/html"
        elif path == "/":
            content, media = (ROOT / "index.html").read_bytes(), "text/html"
        elif path == "/vendor/jszip-3.10.2-jszip.min.js":
            content = (ROOT / "node_modules/jszip/dist/jszip.min.js").read_bytes()
            media = "text/javascript"
        elif path.startswith("/src/") and path.count("/") == 2 and path.endswith((".js", ".css")):
            file = (ROOT / path.lstrip("/")).resolve()
            if file.parent != ROOT / "src" or not file.is_file():
                self.send_error(404)
                return
            content, media = file.read_bytes(), "text/css" if file.suffix == ".css" else "text/javascript"
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", media)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

def state(page):
    return page.locator(".workspace-save").get_attribute("data-state")

def wait_state(page, expected):
    page.wait_for_function("(s)=>document.querySelector('.workspace-save').dataset.state===s", arg=expected)

def select_region(page):
    page.locator("#regionList .region-item").first.click()
    page.locator("#fldText").wait_for()

def open_saved(page, name):
    page.locator("#btnLibrary").click()
    card = page.locator(".library-card").filter(has_text=name)
    card.locator("button.open").click()
    page.locator("#libraryModal").wait_for(state="hidden")
    page.wait_for_function("(n)=>document.getElementById('projectName').value===n",arg=name)
    select_region(page)

def export_blob(page):
    page.locator("#btnMenu").click()
    with page.expect_download() as result:
        page.locator("#btnExportProject").click()
    with ZipFile(result.value.path()) as outer:
        manifest = json.loads(outer.read("project.json"))
        chapter_file = manifest["chapters"][0]["chapterFile"]
        with ZipFile(io.BytesIO(outer.read(chapter_file))) as chapter:
            return json.loads(chapter.read("project.json"))["pages"][0]["regions"][0]["text"]

server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
Thread(target=server.serve_forever, daemon=True).start()
origin = f"http://127.0.0.1:{server.server_port}"
try:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"),
            headless=True,
            args=["--no-sandbox","--disable-background-networking","--disable-component-update",
                  "--disable-sync","--no-first-run","--disable-dev-shm-usage"],
        )
        context=browser.new_context(viewport={"width":1200,"height":850},accept_downloads=True)
        context.route("**/*",lambda route: route.continue_() if route.request.url.startswith(origin+"/") else route.abort())
        page=context.new_page()
        page.goto(origin+"/probe")
        page.evaluate(SEED)
        before=page.evaluate(RAW_READ,"fixture-one")
        page.goto(origin+"/")
        page.wait_for_function("document.getElementById('pageImg').naturalWidth===120")
        select_region(page)
        page.evaluate(FAULT,{})
        page.locator("#fldText").fill("Edit A")
        page.wait_for_function("fixture.committed && fixture.aborted")
        stored=page.evaluate(RAW_READ,"fixture-one")
        report=page.evaluate("({atEdit:fixture.atEdit,atCommit:fixture.atCommit,abortText:fixture.abortText})")
        if BASELINE:
            assert report["abortText"] == "Edit B"
            assert page.locator("#workspaceSaveState").count()==0
            assert page.locator("#fldText").input_value()=="Edit B"
            assert stored["text"]=="Edit B",stored # shallow region alias before IDB put
            assert stored["hash"]==before["hash"]
            print("BASELINE REPRO: Edit A's transaction captured mutable B; later B abort invisible in editor")
            browser.close()
            raise SystemExit(0)
        wait_state(page,"failed")
        assert report=={"atEdit":"saving","atCommit":"dirty","abortText":"Edit B"},report
        assert stored["text"]=="Edit A",stored
        assert stored["hash"]==before["hash"] and stored["revision"]!=before["revision"]
        assert page.locator("#fldText").input_value()=="Edit B"
        assert page.locator("#workspaceSaveState").inner_text()=="Thay đổi chưa lưu"
        assert page.locator("#workspaceSaveState").get_attribute("role")=="status"
        assert page.locator("#btnRetrySave").is_visible()
        # Export captures the newer in-memory edit but never acknowledges local save.
        assert export_blob(page)=="Edit B"
        assert page.evaluate(RAW_READ,"fixture-one")==stored
        assert state(page)=="failed"
        # Explicit save retry succeeds on the same editor and keeps original pixels.
        page.evaluate("fixture.restore()")
        page.locator("#btnRetrySave").click()
        wait_state(page,"saved")
        retried=page.evaluate(RAW_READ,"fixture-one")
        assert retried["text"]=="Edit B" and retried["hash"]==before["hash"]
        assert retried["revision"]!=stored["revision"]
        # A newer edit during a library checkpoint must not be abandoned
        # when the older checkpoint completes. Trigger the actual field
        # callback at the real transaction boundary while the modal is open.
        page.evaluate(FAULT,{"fail":False,"text":"Handoff newer"})
        page.locator("#btnLibrary").click()
        page.locator(".library-card").filter(has_text="fixture-two").locator("button.open").click()
        page.wait_for_function("document.getElementById('libraryStatus').textContent.includes('chờ lưu')")
        assert page.locator("#projectName").input_value()=="fixture-one"
        assert page.locator("#fldText").input_value()=="Handoff newer"
        page.evaluate("fixture.restore()")
        wait_state(page,"saved")
        page.locator("#libraryClose").click()
        assert page.evaluate(RAW_READ,"fixture-one")["text"]=="Handoff newer"
        open_saved(page,"fixture-two")
        assert page.locator("#fldText").input_value()=="Original"
        open_saved(page,"fixture-one")
        assert page.locator("#fldText").input_value()=="Handoff newer"
        # A burst of actual input events is coalesced without dropping final bytes.
        page.evaluate("""()=>{const field=document.getElementById('fldText');
          for(let i=0;i<60;i++){field.value='Burst '+i;field.dispatchEvent(new Event('input',{bubbles:true}));}}""")
        wait_state(page,"saved")
        burst=page.evaluate(RAW_READ,"fixture-one")
        assert burst["text"]=="Burst 59" and burst["hash"]==before["hash"],burst
        # Native separate tab changes the same workspace. The first editor's
        # stale revision must not overwrite it; its own edit remains visible.
        other=context.new_page()
        other.goto(origin+"/probe")
        other.evaluate("""async()=>{const w=await import('/src/workspace.js');
          const p=await w.loadProjectById('fixture-one');p.pages[0].regions[0].text='External';
          await w.persistProject(p);}""")
        external=other.evaluate(RAW_READ,"fixture-one")
        page.locator("#fldText").fill("Local unsaved")
        wait_state(page,"failed")
        assert page.locator("#fldText").input_value()=="Local unsaved"
        assert page.evaluate(RAW_READ,"fixture-one")==external
        assert "tab khác" in page.locator("#workspaceSaveState").get_attribute("title")
        page.set_viewport_size({"width":390,"height":740})
        box=page.locator("#btnRetrySave").bounding_box()
        assert box and box["x"]>=0 and box["x"]+box["width"]<=390,box
        # A retry still cannot bypass conflict.
        page.locator("#btnRetrySave").click()
        page.wait_for_function("document.querySelector('.workspace-save').dataset.state==='failed' && !document.getElementById('btnRetrySave').hidden")
        assert page.evaluate(RAW_READ,"fixture-one")==external
        print("PASS native Chromium",browser.version,"A snapshot/B abort, export isolation, retry, dirty-checkpoint refusal/reopen, 60 edits, external revision conflict, narrow viewport")
        browser.close()
finally:
    server.shutdown()
    server.server_close()
