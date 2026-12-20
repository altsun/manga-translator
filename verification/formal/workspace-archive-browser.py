"""Offline browser/IndexedDB check for legacy ID-less workspace backups.

Use three isolated local builds: pre-PR31, unpatched main, and candidate.
Requires existing Playwright + Pillow (as used by verification/rollback).
No user archive, profile or non-loopback requests.
"""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlsplit
from zipfile import ZipFile, ZIP_DEFLATED
from PIL import Image
from playwright.sync_api import sync_playwright

ROOTS = {k: Path(os.environ[v]).resolve() for k, v in
         [('old', 'OLD_DIST'), ('base', 'BASE_DIST'), ('new', 'ACTIVE_DIST')]}
assert len(set(ROOTS.values())) == 3 and all((p / 'src/workspace.js').is_file() for p in ROOTS.values())

def png(color):
    out = io.BytesIO()
    Image.new('RGB', (12, 16), color).save(out, format='PNG')
    return out.getvalue()

ORIGINAL = {'page-A': png('red'), 'page-B': png('blue'),
            'legacy-pending:1:2': png('green')}
CLEAN = png('white')
FILL = png('purple')
COLLISION = 'legacy-pending:1:2'
GAP = COLLISION + ':2'
REGION = {'id': 'region-a', 'x': 1, 'y': 2, 'w': 5, 'h': 7, 'source': 'source A', 'text': 'translation A'}
OLD_IDS = [['page-A', None, 'page-B'], [COLLISION, COLLISION + ':1'], [None, '']]
NEW_IDS = [['page-A', GAP, 'page-B'], [COLLISION, COLLISION + ':1'],
           ['legacy-pending:3:1', 'legacy-pending:3:2']]
PENDING = [[False, True, False], [False, True], [True, True]]
CHAPTERS = ['c1', 'c2', 'c3']
GLOSSARY = [{'src': 'fixture-source', 'dst': 'fixture-translation'}]
TM = [{'src': 'fixture-memory', 'dst': 'fixture-target'}]

def archive(manifest, entries):
    out = io.BytesIO()
    with ZipFile(out, 'w', ZIP_DEFLATED) as z:
        z.writestr('project.json', json.dumps(manifest))
        for path, data in entries.items():
            z.writestr(path, data)
    return out.getvalue()

def old_chapter(ids, active):
    pages, entries = [], {}
    for ident in ids:
        original_path = f'images/{ident}.png'
        clean_path = f'images/{ident}.clean.png' if ident == 'page-A' else None
        entries[original_path] = ORIGINAL[ident]
        if clean_path:
            entries[clean_path] = CLEAN
        pages.append({'id': ident, 'name': ident+'.png', 'mime': 'image/png',
                      'imageFile': original_path, 'cleanFile': clean_path,
                      'regions': [REGION] if ident == 'page-A' else [],
                      'keepOriginal': ident == 'page-A'})
    return archive({'version': 1, 'app': 'manga-translator', 'activeId': active, 'pages': pages}, entries)

MANIFEST = {'version': 2, 'app': 'manga-translator', 'id': 'synthetic-source',
            'name': 'Synthetic legacy archive', 'activeChapterId': 'c1', 'activeId': 'page-B',
            'glossary': GLOSSARY, 'tm': TM,
            'chapters': [
                {'id': 'c1', 'kind': 'reader', 'chapterFile': 'chapters/0001.mtproj',
                 'readerPageIds': ['reader-a', 'reader-gap', 'reader-b'], 'activePageId': 'page-B',
                 'pages': [{'id': 'page-A', 'pending': False, 'readerPageId': 'reader-a', 'readerIndex': 0},
                           {'pending': 'false', 'readerPageId': 'reader-gap', 'readerIndex': 1},
                           {'id': 'page-B', 'pending': False, 'readerPageId': 'reader-b', 'readerIndex': 2}]},
                {'id': 'c2', 'chapterFile': 'chapters/0002.mtproj', 'activePageId': COLLISION,
                 'pages': [{'id': COLLISION, 'pending': False}, {'id': COLLISION+':1', 'pending': True}]},
                {'id': 'c3', 'chapterFile': None, 'pages': [{'id': None, 'pending': True}, {'id': '', 'pending': True}]}
            ]}
FIXTURES = {'legacy.mtproj': archive(MANIFEST, {
    'chapters/0001.mtproj': old_chapter(['page-A', 'page-B'], 'page-B'),
    'chapters/0002.mtproj': old_chapter([COLLISION], COLLISION)}), 'fill.png': FILL}

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_GET(self):
        path = urlsplit(self.path).path
        parts = path.strip('/').split('/')
        if len(parts) == 2 and parts[0] == 'fixture' and parts[1] in FIXTURES:
            body = FIXTURES[parts[1]]
            self.send_response(200)
            self.send_header('Content-Type', 'image/png' if parts[1].endswith('.png') else 'application/octet-stream')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if len(parts) == 2 and parts[0] in ROOTS and parts[1] == 'probe':
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.end_headers()
            self.wfile.write(b'<!doctype html><title>Synthetic archive probe</title>')
            return
        super().do_GET()

    def translate_path(self, path):
        parts = urlsplit(path).path.strip('/').split('/')
        if len(parts) == 3 and parts[0] in ROOTS and parts[1] in ('src', 'vendor'):
            file = (ROOTS[parts[0]] / parts[1] / parts[2]).resolve()
            if file.parent == ROOTS[parts[0]] / parts[1] and file.is_file():
                return str(file)
        return str(ROOTS['new'] / 'not-served')

# Raw IndexedDB, independent of application hydration and storage helpers.
READ_DB = """async () => {
 const db=await new Promise((ok,fail)=>{const r=indexedDB.open('manga-translator-v2',1);
   r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)});
 const tx=db.transaction(['meta','projects','assets'],'readonly');
 const read=r=>new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)});
 const [last,projects,assets]=await Promise.all([
   read(tx.objectStore('meta').get('lastProjectId')),
   read(tx.objectStore('projects').getAll()),read(tx.objectStore('assets').getAll())]);
 db.close();
 const digest=async b=>b?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
   await b.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join(''):null;
 return {last,projects,assets:await Promise.all(assets.map(async a=>({
  key:a.key,projectId:a.projectId,pageId:a.pageId,image:await digest(a.imageBlob),
  clean:await digest(a.cleanBlob)})))};
}"""

def sha(data):
    return hashlib.sha256(data).hexdigest()

def verify_project(db, ident, ids, filled=False):
    project = next(p for p in db['projects'] if p['id'] == ident)
    assert [c['id'] for c in project['chapters']] == CHAPTERS
    assert [[p.get('id') for p in c['pages']] for c in project['chapters']] == ids
    expected_pending = [[False, not filled, False], [False, True], [True, True]]
    assert [[bool(p.get('pending')) for p in c['pages']] for c in project['chapters']] == expected_pending
    assert project['activeId'] == 'page-B' and project['activeChapterId'] == 'c1'
    assert [c['activePageId'] for c in project['chapters']] == ['page-B', COLLISION, None]
    assert project['chapters'][0]['readerPageIds'] == ['reader-a', 'reader-gap', 'reader-b']
    assert project['glossary'] == GLOSSARY and project['tm'] == TM
    gap = project['chapters'][0]['pages'][1]
    assert (gap['readerPageId'], gap['readerIndex']) == ('reader-gap', 1)
    region = project['chapters'][0]['pages'][0]['regions'][0]
    assert all(region[k] == REGION[k] for k in REGION)
    originals = {**ORIGINAL, **({GAP: FILL} if filled else {})}
    actual = {a['pageId']: (a['key'], a['image'], a['clean'])
              for a in db['assets'] if a['projectId'] == ident}
    expected = {k: (ident+'::'+k, sha(v), sha(CLEAN) if k == 'page-A' else None)
                for k, v in originals.items()}
    assert actual == expected, (actual, expected)

def verify_zip(data):
    # stdlib ZIP parser + independently constructed PNG bytes, not JSZip.
    with ZipFile(io.BytesIO(data)) as outer:
        assert outer.testzip() is None
        meta = json.loads(outer.read('project.json'))
        assert (meta['version'], meta['app']) == (2, 'manga-translator')
        assert [[p['id'] for p in c['pages']] for c in meta['chapters']] == NEW_IDS
        assert [[p['pending'] for p in c['pages']] for c in meta['chapters']] == PENDING
        assert meta['activeId'] == 'page-B' and meta['activeChapterId'] == 'c1'
        assert meta['glossary'] == GLOSSARY and meta['tm'] == TM
        assert [c['chapterFile'] for c in meta['chapters']] == ['chapters/0001.mtproj','chapters/0002.mtproj',None]
        found = []
        for c in meta['chapters'][:2]:
            with ZipFile(io.BytesIO(outer.read(c['chapterFile']))) as inner:
                assert inner.testzip() is None
                manifest = json.loads(inner.read('project.json'))
                assert manifest['version'] == 1
                expected = [p['id'] for p in c['pages'] if not p['pending']]
                assert [p['id'] for p in manifest['pages']] == expected
                for p in manifest['pages']:
                    found.append(p['id'])
                    assert inner.read(p['imageFile']) == ORIGINAL[p['id']]
                    if p['id'] == 'page-A':
                        assert p['imageFile'] != p['cleanFile']
                        assert inner.read(p['cleanFile']) == CLEAN
                    else:
                        assert p['cleanFile'] is None
        assert found == ['page-A','page-B',COLLISION]

SERVER = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
Thread(target=SERVER.serve_forever, daemon=True).start()
ORIGIN = f'http://127.0.0.1:{SERVER.server_port}'
try:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),
                                             args=['--no-sandbox', '--disable-dev-shm-usage'])
        context = browser.new_context(service_workers='block')
        blocked = []
        def route(r):
            if r.request.url.startswith(ORIGIN+'/'):
                r.continue_()
            else:
                blocked.append(r.request.url)
                r.abort()
        context.route('**/*', route)
        page = context.new_page()
        def open_version(version):
            page.goto(ORIGIN+'/'+version+'/probe')
            page.evaluate("""async () => {window.workspace=await import('./src/workspace.js');
             window.model=await import('./src/workspace-model.js');
             window.project=await import('./src/project.js')}""")
        def db():
            return page.evaluate(READ_DB)
        def load_fixture(name):
            return page.evaluate("""async name=>{
              const candidate=await workspace.importWorkspaceProject(await (await fetch('/fixture/'+name)).blob());
              await workspace.persistProject(candidate);return candidate.id;
            }""", name)

        open_version('old')
        source = load_fixture('legacy.mtproj')
        before = db()
        verify_project(before, source, OLD_IDS)
        original_row = next(p for p in before['projects'] if p['id'] == source)['chapters'][0]['pages'][1]
        assert 'id' not in original_row and original_row['pending'] == 'false'
        open_version('old')
        assert page.evaluate("(async()=> (await workspace.restoreWorkspace()).id)()") == source
        assert db() == before
        print('PASS old reader imports, persists and reloads ID-less fixture')

        open_version('base')
        result = page.evaluate("""async()=>{const p=await workspace.restoreWorkspace();
         try{await workspace.exportWorkspaceProject(p);return 'unexpected-success'}catch(e){return e.code}}""")
        assert result == 'export-page-id', result
        assert db() == before
        print('PASS unpatched main refuses same DB with exact error, no mutation')

        open_version('new')
        result = page.evaluate("""async()=>{const p=await workspace.restoreWorkspace();
         const b=await workspace.exportWorkspaceProject(p);
         const a=new Uint8Array(await b.arrayBuffer());
         return btoa(Array.from(a,x=>String.fromCharCode(x)).join(''))}""")
        FIXTURES['patched.mtproj'] = base64.b64decode(result)
        verify_zip(FIXTURES['patched.mtproj'])
        assert db() == before
        print('PASS patched export of historical DB; independent ZIP CRC, bytes, order, ID and read-only checks')

        controls = page.evaluate("""async()=>{const results=[];
         for(const change of [
          p=>{p.chapters[1].pages[0].imageBlob=null},
          p=>{p.chapters[1].pages[0].id=''},
          p=>{p.chapters[0].pages[1].imageBlob=new Blob(['unexpected'])},
          p=>{p.chapters[1].pages[1].id=p.chapters[1].pages[0].id},
         ]) {
          const p=await workspace.restoreWorkspace();change(p);
          try{await workspace.exportWorkspaceProject(p);results.push('unexpected-success')}
          catch(e){results.push(e.code)}
         }return results;}""")
        assert controls == ['export-original-blob','export-page-id','export-page-id','export-page-id'], controls
        assert db() == before
        print('PASS four browser negative controls reject and leave IndexedDB unchanged')

        dest = load_fixture('patched.mtproj')
        assert dest != source
        verify_project(db(), dest, NEW_IDS)
        open_version('new')
        assert page.evaluate("(async()=> (await workspace.restoreWorkspace()).id)()") == dest
        verify_project(db(), dest, NEW_IDS)
        # Resume one pending page; the new ID must survive actual storage.
        page.evaluate("""async()=>{const p=await workspace.restoreWorkspace();
         const b=await (await fetch('/fixture/fill.png')).blob();
         model.fillReaderPage(p.chapters[0],1,await project.createPageFromBlob(b,'filled.png'));
         await workspace.persistProject(p);}""")
        open_version('new')
        verify_project(db(), dest, NEW_IDS, filled=True)
        print('PASS patched reader import/save/reload and filling repaired slot preserves its ID and all original assets')

        open_version('old')
        old_dest = load_fixture('patched.mtproj')
        assert old_dest not in (source,dest)
        open_version('old')
        assert page.evaluate("(async()=> (await workspace.restoreWorkspace()).id)()") == old_dest
        final = db()
        verify_project(final, old_dest, NEW_IDS)
        verify_project(final, source, OLD_IDS)
        verify_project(final, dest, NEW_IDS, filled=True)
        assert not blocked, blocked
        print('PASS unchanged historical reader import/save/reload; source and both copies intact')
        print('Chromium', browser.version, '; all requests loopback; six scenarios passed')
        evidence_path = os.environ.get('MANGA_ARCHIVE_EVIDENCE_DIR')
        if evidence_path:
            evidence = Path(evidence_path)
            evidence.mkdir(parents=True, exist_ok=True)
            for name, data in FIXTURES.items():
                (evidence / name).write_bytes(data)
        context.close()
        browser.close()
finally:
    SERVER.shutdown()
    SERVER.server_close()
