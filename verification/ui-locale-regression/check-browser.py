"""Offline actual UI locale interaction; only a synthetic 64x32 PNG."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import struct
import subprocess
import zlib

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
BASE = "2102bc9257867769345f4a108a4928fb448a0814"
MERGE_BASE = "7cc568877ea9926a908c583ffe0ef16f7d46d9d2"
TREES = {MERGE_BASE: "d2b070a64b297432a3b889b8d2549046f3e253c3",
         BASE: "4ddb31dc4fbff3ca042c14832829ed430f594cb9"}
ORIGIN = "http://mt-fixture.invalid/"
def need(ok, why):
    if not ok:
        raise RuntimeError(why)

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def png():
    def chunk(tag, data):
        return struct.pack(">I",len(data))+tag+data+struct.pack(">I", zlib.crc32(tag+data))
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",64,32,8,2,0,0,0))+chunk(b"IDAT",zlib.compress((b"\0"+bytes((224,232,240))*64)*32))+chunk(b"IEND",b"")

def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT,
                                   env={**os.environ, "GIT_NO_LAZY_FETCH": "1"})

def source(revision):
    if revision:
        need(git("rev-parse", revision+"^{tree}").decode().strip() == TREES[revision],
             "exact historical source tree unavailable")
        files = git("ls-tree", "-r", "--name-only", "-z", revision, "--", "src", "index.html")
    else:
        files = git("ls-files", "-z", "--", "src", "index.html")
    names = files.decode().strip("\0").split("\0")
    data = {}
    for name in names:
        if not name.endswith((".js",".css",".html",".svg",".json")):
            continue
        data[name] = git("show", (revision or "")+":"+name)
        if not revision:
            need((ROOT/name).read_bytes()==data[name], "candidate worktree/index drift")
    raw = {name: sha(body) for name,body in sorted(data.items())}
    # Existing closed fixture projection; no external fonts/CDN scripts.
    data["index.html"] = subprocess.check_output(["node","--input-type=module","-e",
        "import {projectFixtureHtml} from './verification/fixture-html.mjs';import {readFileSync} from 'node:fs';process.stdout.write(projectFixtureHtml(readFileSync(0,'utf8')).html);"],
        input=data["index.html"],cwd=ROOT)
    return data, raw

def snapshot(page):
    return page.evaluate("""async()=>{
      const result=[];
      async function canonical(x){
        if(x instanceof Blob)return {type:x.type,bytes:Array.from(new Uint8Array(await x.arrayBuffer()))};
        if(Array.isArray(x))return Promise.all(x.map(canonical));
        if(x&&typeof x==='object'){const out={};for(const k of Object.keys(x).sort())out[k]=await canonical(x[k]);return out;}
        return x;
      }
      for(const info of await indexedDB.databases()){
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(info.name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        for(const name of [...db.objectStoreNames].sort()){
          const tx=db.transaction(name,'readonly'),s=tx.objectStore(name);
          const rows=await new Promise((resolve,reject)=>{const r=s.getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
          result.push([info.name,name,await canonical(rows)]);
        }
        db.close();
      }
      return result;
    }""")

def main():
    p=argparse.ArgumentParser();p.add_argument("--chromium",required=True,type=Path);p.add_argument("--capture-dir",required=True,type=Path);a=p.parse_args()
    need(a.chromium.is_file() and not a.capture_dir.exists(),"installed browser/fresh directory")
    # Load and verify every exact source before browser launch, never fetch.
    sources={revision:source(revision) for revision in (MERGE_BASE,BASE,None)}
    a.capture_dir.mkdir(parents=True)
    rows=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=str(a.chromium),headless=True,chromium_sandbox=True,
           args=["--disable-background-networking","--disable-sync","--disable-component-update","--no-first-run",
                 "--host-resolver-rules=MAP * ~NOTFOUND","--no-proxy-server"])
        for viewport in ((1280,900),(390,844)):
            for revision, language in ((MERGE_BASE,"vi"),(BASE,"vi"),(None,"vi"),
                                       (BASE,"en"),(None,"en")):
                baseline=revision is not None
                data, raw=sources[revision];blocked=[];errors=[]
                ctx=browser.new_context(viewport={"width":viewport[0],"height":viewport[1]},service_workers="block")
                def route(r):
                    u=r.request.url
                    name=u[len(ORIGIN):] if u.startswith(ORIGIN) else None
                    if name=="":name="index.html"
                    if name not in data:
                        blocked.append("outside-fixture");r.abort();return
                    ext=name.rsplit(".",1)[1]
                    c={"js":"text/javascript","css":"text/css","html":"text/html","svg":"image/svg+xml","json":"application/json"}[ext]
                    r.fulfill(status=200,content_type=c+"; charset=utf-8",body=data[name])
                ctx.route("**/*",route)
                page=ctx.new_page();page.on("pageerror",lambda _: errors.append("pageerror"))
                page.goto(ORIGIN)
                page.locator("#fileInput").set_input_files({"name":"synthetic.png","mimeType":"image/png","buffer":png()})
                page.wait_for_function("document.querySelector('#pageImg').naturalWidth===64")
                page.wait_for_function("document.querySelector('#pageImg').naturalHeight===32 && document.querySelector('#chapterSelectMain').selectedOptions.length===1")
                page.wait_for_timeout(1200) # settle pre-existing synthetic autosave
                project=page.locator("#projectName"); need(project.input_value()=="synthetic","synthetic import name")
                page.wait_for_timeout(1200)
                before_db=snapshot(page)
                page.evaluate("""()=>{window.__localeWrites=[];const set=Storage.prototype.setItem;
                    Storage.prototype.setItem=function(k,v){window.__localeWrites.push([k,v]);return set.call(this,k,v);};
                    window.__dbWrites=[];for(const method of ['put','add','delete','clear']){
                      const original=IDBObjectStore.prototype[method];IDBObjectStore.prototype[method]=function(...args){
                        window.__dbWrites.push(method);return original.apply(this,args);};}
                }""")
                if revision==MERGE_BASE:
                    need(page.locator("#uiLocale").count()==0,"merge base unexpectedly supports locale")
                    # The historical app has no locale selector; VI-only visual comparator.
                    path=a.capture_dir/f"merge-base-{viewport[0]}x{viewport[1]}-vi.png"
                    page.screenshot(path=str(path),full_page=True,animations="disabled")
                    rows.append({"file":path.name,"sha256":sha(path.read_bytes()),"viewport":list(viewport),
                                 "language":"vi","revision":revision,"source":raw})
                    need(not blocked and not errors,"unexpected historical route or page error")
                    ctx.close()
                    continue
                # Both original and candidate receive identical real language transitions.
                # For VI, first switch to EN, then observe the VI transition separately.
                if language=="vi":
                    page.locator("#uiLocale").select_option("en")
                    page.wait_for_timeout(300)
                    page.evaluate("window.__localeWrites=[];window.__dbWrites=[]")
                page.locator("#uiLocale").select_option(language)
                page.wait_for_timeout(300)
                labels=page.evaluate("""()=>({lang:document.documentElement.lang,
                  keep:document.querySelector('#btnKeepPageLabel').textContent,
                  chapter:document.querySelector('#chapterStatus').textContent,
                  info:document.querySelector('#pageInfo').textContent,
                  zoom:document.querySelector('#zoomSelect option[value="fit"]').textContent,
                  selected:document.querySelector('#chapterSelectMain').value,
                  ocr:document.querySelector('#ocrLang').value,
                  dir:document.querySelector('#transDir').value,
                  writes:window.__localeWrites, db:window.__dbWrites})""")
                expected=({"lang":"en","keep":"Keep page as is","chapter":"1 pages","info":"64×32px · 0 regions · 0/1 pages translated","zoom":"Fit to frame"}
                          if language=="en" else
                          {"lang":"vi","keep":"Giữ nguyên trang","chapter":"1 trang","info":"64×32px · 0 vùng · 0/1 trang đã dịch","zoom":"Vừa khung"})
                if not baseline:
                    for key,value in expected.items():need(labels[key]==value,f"locale {key}: {labels[key]!r}")
                    need(labels["writes"]==[["mt-ui-locale",language]] and not labels["db"],"locale writes")
                    need(snapshot(page)==before_db,"project database changed")
                    need(project.input_value()=="synthetic","project input changed")
                else:
                    need(any(row[0]=="mt-theme" for row in labels["writes"]),"baseline theme write not witnessed")
                    if language=="en":
                        need(labels["chapter"]!="1 pages","baseline stale chapter not witnessed")
                path=a.capture_dir/f"{'original-pr' if baseline else 'candidate'}-{viewport[0]}x{viewport[1]}-{language}.png"
                page.screenshot(path=str(path),full_page=True,animations="disabled")
                rows.append({"file":path.name,"sha256":sha(path.read_bytes()),"viewport":list(viewport),"labels":labels,"language":language,"revision":revision,"source":raw})
                if not baseline and language=="en":
                    page.evaluate("window.__localeWrites=[];window.__dbWrites=[]")
                    page.locator("#uiLocale").select_option("vi")
                    need(page.locator("#chapterStatus").inner_text()=="1 trang","VI chapter")
                    need(page.locator("#btnKeepPageLabel").inner_text()=="Giữ nguyên trang","VI keep")
                    need(page.evaluate("window.__localeWrites")==[["mt-ui-locale","vi"]],"VI writes")
                    need(snapshot(page)==before_db,"VI project changed")
                need(not blocked and not errors,"unexpected route or page error")
                ctx.close()
        version=browser.version;browser.close()
    (a.capture_dir/"receipt.json").write_text(json.dumps({"browser":version,"base":BASE,"mergeBase":MERGE_BASE,"candidateTree":git("write-tree").decode().strip(),"screenshots":rows},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print("PASS 2 viewport matched merge-base/original-PR/candidate comparisons, exact locale writes and synthetic project identity")
if __name__=="__main__":main()
