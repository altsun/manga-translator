"""Local static rollback test. No network outside loopback. Uses independent zipfile/Pillow and direct IndexedDB oracle."""
import asyncio, gzip, hashlib, io, json, os, re, threading, time, zipfile
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlsplit
from PIL import Image, ImageDraw, ImageFont
from playwright.async_api import async_playwright
from path_policy import served_file

ROOT=Path(__file__).resolve().parent.parent
BASE=Path(os.environ.get('OLD_DIST',str(ROOT/'base/.hosting-dist'))).resolve(); HEAD=Path(os.environ.get('ACTIVE_DIST',str(ROOT/'head/.hosting-dist'))).resolve()
if not os.environ.get('RETAINED_DIST'):
    raise SystemExit('RETAINED_DIST must point to the prepared rollback artifact')
RETAINED=Path(os.environ['RETAINED_DIST']).resolve()
if len({BASE, HEAD, RETAINED}) != 3 or any(not (d/'index.html').is_file() for d in (BASE, HEAD, RETAINED)):
    raise SystemExit('OLD_DIST, ACTIVE_DIST and RETAINED_DIST must be distinct static builds')
DEPS=Path(os.environ.get('LOCAL_NODE_MODULES','/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules'))
FIX=Path(os.environ.get('ROLLBACK_FIXTURE_DIR',str(ROOT/'evidence/fixture'))).resolve(); FIX.mkdir(parents=True,exist_ok=True)
if not (FIX/'eng.traineddata.gz').is_file():
    lang=Path(os.environ.get('TESSDATA_ENG','/usr/share/tesseract-ocr/5/tessdata/eng.traineddata'))
    (FIX/'eng.traineddata.gz').write_bytes(gzip.compress(lang.read_bytes(),mtime=0))
I=Image.new('RGB',(640,180),'white'); ImageDraw.Draw(I).text((35,45),'ROLLBACK TEST',font=ImageFont.truetype(os.environ.get('ROLLBACK_FONT_PATH','/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'),55),fill='black'); I.save(FIX/'page.png')
Image.new('RGB',(640,180),'white').save(FIX/'clean.png')
def sha(b):return hashlib.sha256(b).hexdigest()
IMAGE=sha((FIX/'page.png').read_bytes()); CLEAN=sha((FIX/'clean.png').read_bytes())
SEED="""<script type="module">
import {makeProject} from '/src/workspace-model.js';
import {createPageFromBlob} from '/src/project.js';
import {makeRegion} from '/src/regions.js';
import {persistProject} from '/src/workspace.js';
const p=makeProject({id:'rollback-project',name:'Before rollback'});
const page=await createPageFromBlob(await (await fetch('/fixture/page.png')).blob(),'page.png');
page.id='fixture-page'; page.cleanBlob=await (await fetch('/fixture/clean.png')).blob();
const r=makeRegion({box:{x:5,y:5,w:630,h:170},source:'ORIGINAL SOURCE',text:'TRANSLATION SENTINEL'});r.id='fixture-region';
page.regions=[r]; p.pages=[page];p.activeId=page.id;p.chapters[0].activePageId=page.id;
p.settings.autoFont=false;p.settings.autoFontMatch=false;p.settings.transProvider='offline';p.settings.ocrLang='eng';p.settings.ocrMode='region';
await persistProject(p);document.body.dataset.seeded='yes';
</script>"""
ORACLE="""async () => {
const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('manga-translator-v2',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const tx=db.transaction(['meta','projects','assets'],'readonly');
const query=(r)=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
const [last,projects,assets]=await Promise.all([query(tx.objectStore('meta').get('lastProjectId')),query(tx.objectStore('projects').getAll()),query(tx.objectStore('assets').getAll())]); db.close();
const hash=async b=>b?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join(''):null;
return {last,projects:projects.map(p=>({id:p.id,name:p.name,pages:p.chapters.flatMap(c=>c.pages.map(x=>({id:x.id,name:x.name,width:x.width,height:x.height,regions:x.regions.map(r=>({id:r.id,source:r.source,text:r.text}))})))})),assets:await Promise.all(assets.map(async a=>({projectId:a.projectId,pageId:a.pageId,image:await hash(a.imageBlob),clean:await hash(a.cleanBlob)})))};
}"""
class Server(ThreadingHTTPServer):
    mode='head'
    events=[]
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy','same-origin');self.send_header('Cross-Origin-Embedder-Policy','require-corp');self.send_header('Cache-Control','no-store');super().end_headers()
    def translate_path(self,path):
        root={'head':HEAD,'base':BASE,'retained':RETAINED}[self.server.mode]
        target=served_file(path,root,FIX)
        if target is None:raise FileNotFoundError('Not a permitted static file')
        return str(target)
    def send_head(self):
        try:return super().send_head()
        except FileNotFoundError:
            self.send_error(404)
            return None
    def do_GET(self):
        if self.path=='/seed':
            body=SEED.encode();self.send_response(200);self.send_header('Content-Type','text/html');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body);return
        super().do_GET()
    def send_response(self,code,message=None):
        if self.path.startswith('/vendor/'):self.server.events.append({'mode':self.server.mode,'path':self.path,'status':code})
        super().send_response(code,message)
S=Server(('127.0.0.1',0),Handler);threading.Thread(target=S.serve_forever,daemon=True).start()
ORIGIN='http://127.0.0.1:'+str(S.server_port)
OUT=[]
def log(case,**kw):
    row={'case':case,**kw};OUT.append(row);print(json.dumps(row),flush=True)
    (FIX/'browser-results.json').write_text(json.dumps(OUT,ensure_ascii=False,indent=2),encoding='utf-8')
def assert_data(d,name,source='ORIGINAL SOURCE',id='rollback-project'):
    p=next(p for p in d['projects'] if p['id']==id)
    assert p['name']==name,p
    assert p['pages']==[{'id':'fixture-page','name':'page.png','width':640,'height':180,'regions':[{'id':'fixture-region','source':source,'text':'TRANSLATION SENTINEL'}]}],p
    assets=[a for a in d['assets'] if a['projectId']==id]
    assert assets==[{'projectId':id,'pageId':'fixture-page','image':IMAGE,'clean':CLEAN}],assets
async def data(page):return await page.evaluate(ORACLE)
async def saved(page,name,source='ORIGINAL SOURCE',id='rollback-project'):
    end=time.monotonic()+6
    while True:
        d=await data(page)
        try: assert_data(d,name,source,id);return d
        except (AssertionError,StopIteration):
            if time.monotonic()>end:raise
            await asyncio.sleep(.1)
async def setup(browser):
    S.mode='head'; S.events=[]
    ctx=await browser.new_context(service_workers='block',accept_downloads=True)
    external=[]
    async def ext(route):
        url=urlsplit(route.request.url);p=url.path;name=p.rsplit('/',1)[-1];external.append(route.request.url)
        headers={'access-control-allow-origin':'*','cross-origin-resource-policy':'cross-origin'}
        if url.hostname=='127.0.0.1':return await route.continue_()
        if name=='lucide.min.js':return await route.fulfill(content_type='text/javascript',headers=headers,body='globalThis.lucide={createIcons(){}};')
        if name=='ort.webgpu.min.js':return await route.fulfill(content_type='text/javascript',headers=headers,body='globalThis.ort={env:{wasm:{}}};')
        if name=='jszip.min.js':return await route.fulfill(content_type='text/javascript',headers=headers,path=HEAD/'vendor/jszip-3.10.2-jszip.min.js')
        if name in ('tesseract.min.js','worker.min.js'):return await route.fulfill(content_type='text/javascript',headers=headers,path=DEPS/'tesseract.js/dist'/name)
        if name.endswith('.traineddata.gz') and name=='eng.traineddata.gz':return await route.fulfill(content_type='application/gzip',headers=headers,path=FIX/name)
        if name.startswith('tesseract-core-') and (DEPS/'tesseract.js-core'/name).is_file():return await route.fulfill(content_type='application/wasm' if name.endswith('.wasm') else 'text/javascript',headers=headers,path=DEPS/'tesseract.js-core'/name)
        if url.hostname=='fonts.googleapis.com':return await route.fulfill(content_type='text/css',headers=headers,body='')
        return await route.abort()
    # Exclude local requests from interception, preserving real static HTTP statuses.
    await ctx.route(re.compile(r'^https?://(?!127\.0\.0\.1:)'),ext)
    page=await ctx.new_page();page.on('dialog',lambda dialog:dialog.accept()); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    downloads=[];page.on('download',lambda d:downloads.append(d.suggested_filename))
    await page.goto(ORIGIN+'/seed');await page.wait_for_function("document.body.dataset.seeded==='yes'")
    await page.goto(ORIGIN);await ready(page);await saved(page,'Before rollback')
    assert not S.events,S.events
    return ctx,page,downloads,errors,external
async def ready(page):
    await page.wait_for_function("document.querySelector('#pageImg')?.naturalWidth === 640 && typeof globalThis.__mtUseWebGPU === 'boolean'")
    assert await page.evaluate('crossOriginIsolated')
async def status(page,pattern,timeout=10000):
    await page.wait_for_function("p=>new RegExp(p).test(document.querySelector('#status').textContent+' '+document.querySelector('#status').title)",arg=pattern,timeout=timeout)
    return await page.locator('#status').text_content()
async def click_menu(page,button):
    if not await page.locator(button).is_visible():await page.locator('#btnMenu').click()
    await page.locator(button).click()
async def export(page,button,path):
    async with page.expect_download(timeout=12000) as d:await click_menu(page,button)
    dl=await d.value;await dl.save_as(path);return Path(path)
def image_zip_oracle(path):
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None
        files=[n for n in z.namelist() if not n.endswith('/')]
        assert files==['001_page.png'],files
        with Image.open(io.BytesIO(z.read(files[0]))) as im:assert im.size==(640,180);im.load()
def project_zip_oracle(path,name,source):
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None
        outer=json.loads(z.read('project.json'))
        assert outer['version']==2 and outer['name']==name and len(outer['chapters'])==1
        chapter=outer['chapters'][0]
        with zipfile.ZipFile(io.BytesIO(z.read(chapter['chapterFile']))) as inner:
            assert inner.testzip() is None
            meta=json.loads(inner.read('project.json')); assert meta['version']==1 and len(meta['pages'])==1
            page=meta['pages'][0];assert page['id']=='fixture-page'
            assert sha(inner.read(page['imageFile']))==IMAGE
            assert sha(inner.read(page['cleanFile']))==CLEAN
            r=page['regions'][0];assert (r['source'],r['text'])==(source,'TRANSLATION SENTINEL')
async def ocr(page,name,id='rollback-project'):
    await page.locator('#btnOcr').click()
    result=await status(page,'OCR xong|OCR lỗi|Lỗi OCR',timeout=18000)
    if 'OCR xong' not in result:raise AssertionError(result)
    await saved(page,name,'ROLLBACK TEST',id)
    return result
async def attempt_case(browser,case,fn):
    try:await fn(browser)
    except Exception as e:log(case,result='FAIL',error=repr(e),vendor=S.events)
async def positive(browser):
    ctx,p,downloads,errors,ext=await setup(browser)
    try:
        await p.locator('#projectName').fill('Saved edit')
        await saved(p,'Saved edit')
        path=await export(p,'#btnExportProject',FIX/'positive.mtproj');project_zip_oracle(path,'Saved edit','ORIGINAL SOURCE')
        expected_version='3.10.2'
        assert await p.evaluate('globalThis.JSZip.version') == expected_version
        for b in ['#btnExportZip','#btnExportZipAll']:image_zip_oracle(await export(p,b,FIX/(b[1:]+'.zip')))
        await p.locator('#projectInput').set_input_files(path);await status(p,'Đã mở 1 trang')
        d=await data(p);assert d['last']!='rollback-project';assert_data(d,'Saved edit',id=d['last'])
        log('head-archive-positive',result='PASS',vendor=S.events,downloads=downloads)
        try:log('head-ocr-positive',result='PASS',status=await ocr(p,'Saved edit',d['last']),vendor=S.events,external=ext)
        except Exception as e:log('head-ocr-positive',result='FAIL',error=repr(e),vendor=S.events,external=ext,errors=errors)
    finally:await ctx.close()
async def cold(browser):
    ctx,p,downloads,errors,ext=await setup(browser)
    try:
        S.mode='base'
        await p.locator('#projectName').fill('Edited after rollback');await saved(p,'Edited after rollback')
        for b,pattern in [('#btnExportZip','Lỗi xuất ZIP'),('#btnExportZipAll','Lỗi xuất ZIP'),('#btnExportProject','Lỗi:')]:
            n=len(S.events);await click_menu(p,b);
            for _ in range(100):
                if len(S.events)>n:break
                await asyncio.sleep(.05)
            await status(p,pattern);await p.wait_for_function("!document.querySelector('#btnExportZip').disabled")
            assert any(x['status']==404 and 'jszip' in x['path'] for x in S.events[n:]),S.events
            assert not downloads;await saved(p,'Edited after rollback')
        n=len(S.events);await p.locator('#projectInput').set_input_files(FIX/'positive.mtproj');await status(p,'Lỗi mở project')
        assert any(x['status']==404 and 'jszip' in x['path'] for x in S.events[n:]);d=await saved(p,'Edited after rollback');assert d['last']=='rollback-project' and len(d['projects'])==1
        await p.locator('#btnOcr').click();ocr_status=await status(p,'OCR lỗi|Lỗi OCR')
        await saved(p,'Edited after rollback');assert any(x['status']==404 and 'tesseract.min' in x['path'] for x in S.events)
        log('cold-rollback-negative',result='PASS',ocr_status=ocr_status,vendor=S.events,downloads=downloads,db=d)
        await p.reload();await ready(p);assert await p.locator('#projectName').input_value()=='Edited after rollback';await saved(p,'Edited after rollback')
        project_zip_oracle(await export(p,'#btnExportProject',FIX/'reloaded.mtproj'),'Edited after rollback','ORIGINAL SOURCE')
        image_zip_oracle(await export(p,'#btnExportZip',FIX/'reloaded.zip'))
        log('fresh-base-recovery',result='PASS',db=await data(p),downloads=downloads)
        try:log('base-ocr-positive',result='PASS',status=await ocr(p,'Edited after rollback'),external=ext)
        except Exception as e:log('base-ocr-positive',result='FAIL',error=repr(e),external=ext,errors=errors)
    finally:await ctx.close()
async def worker(browser):
    ctx,p,downloads,errors,ext=await setup(browser)
    try:
        await p.evaluate("import('/src/browser-deps.js').then(m=>m.loadTesseract())");assert await p.evaluate('!!globalThis.Tesseract')
        S.mode='base';await p.locator('#btnOcr').click()
        try:result=await status(p,'OCR lỗi|Lỗi OCR',timeout=5000)
        except Exception:result='NO COMPLETION within 5s'
        assert any(x['status']==404 and 'worker.min.js' in x['path'] for x in S.events),S.events
        d=await saved(p,'Before rollback');log('warm-launcher-missing-worker-negative',result='PASS',ocr_status=result,busy=await p.locator('#btnOcr').is_disabled(),vendor=S.events,errors=errors,db=d)
    finally:await ctx.close()
async def retained(browser):
    ctx,p,downloads,errors,ext=await setup(browser)
    try:
        S.mode='retained';await p.locator('#projectName').fill('Retained assets edit');await saved(p,'Retained assets edit')
        path=await export(p,'#btnExportProject',FIX/'retained.mtproj');project_zip_oracle(path,'Retained assets edit','ORIGINAL SOURCE')
        for b in ['#btnExportZip','#btnExportZipAll']:image_zip_oracle(await export(p,b,FIX/('retained-'+b[1:]+'.zip')))
        await p.locator('#projectInput').set_input_files(path);await status(p,'Đã mở 1 trang')
        d=await data(p);assert d['last']!='rollback-project';assert_data(d,'Retained assets edit',id=d['last'])
        assert any(x['mode']=='retained' and x['status']==200 and 'jszip-3.10.2' in x['path'] for x in S.events), S.events
        log('retained-rollback-archives-positive',result='PASS',vendor=S.events,db=d)
        bad=FIX/'invalid.mtproj';bad.write_bytes(b'not a valid project archive')
        await p.locator('#projectInput').set_input_files(bad);await status(p,'Lỗi mở project')
        assert await data(p)==d
        log('retained-invalid-import-negative',result='PASS')
        imported_id=d['last']
        log('retained-rollback-ocr-positive',result='PASS',status=await ocr(p,'Retained assets edit',imported_id),vendor=S.events,external=ext)
        await p.reload();await ready(p)
        assert await p.locator('#projectName').input_value()=='Retained assets edit'
        await saved(p,'Retained assets edit','ROLLBACK TEST',imported_id)
        log('retained-native-indexeddb-reload',result='PASS')
    finally:await ctx.close()
async def retained_worker(browser):
    ctx,p,downloads,errors,ext=await setup(browser)
    try:
        await p.evaluate("import('/src/browser-deps.js').then(m=>m.loadTesseract())")
        assert any('tesseract.min.js' in x['path'] and x['status']==200 and x['mode']=='head' for x in S.events),S.events
        assert not any('worker.min.js' in x['path'] for x in S.events),S.events
        S.mode='retained'
        result=await ocr(p,'Before rollback')
        assert any('worker.min.js' in x['path'] and x['status']==200 and x['mode']=='retained' for x in S.events),S.events
        log('retained-warm-launcher-cold-worker',result='PASS',status=result,vendor=S.events)
    finally:await ctx.close()
async def main():
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--disable-background-networking','--no-sandbox','--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=127.0.0.1'])
        try:
            for name,fn in [('positive',positive),('cold',cold),('worker',worker),('retained',retained),('retained-worker',retained_worker)]:await attempt_case(browser,name,fn)
        finally:await browser.close()
    S.shutdown()
    if any(x['result']!='PASS' for x in OUT) or len(OUT)!=11: raise SystemExit(1)
if __name__=='__main__':asyncio.run(main())
