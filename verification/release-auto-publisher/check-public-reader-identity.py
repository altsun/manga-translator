"""Synthetic-only fixed application identity and original public reader guards."""
import importlib.util
import json
from pathlib import Path
from types import ModuleType
from unittest.mock import patch
import urllib.error

p=Path(__file__).resolve().with_name("prepare-runtime.py")
spec=importlib.util.spec_from_file_location("runtime",p)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
origin="https://manga-translator-altsun.pages.dev"
immutable="https://573d8a62.manga-translator-altsun.pages.dev"
identity="MangaTranslator-ReleaseVerifier/1.0"
canary="fixture-secret-not-real-123456789"
def need(ok):
    if not ok: raise RuntimeError("public reader identity oracle mismatch")
class Response:
    status=200
    headers={"Content-Length":"2","Cross-Origin-Opener-Policy":"same-origin","Cross-Origin-Embedder-Policy":"require-corp"}
    def __init__(self,url): self.url=url
    def geturl(self): return self.url
    def read(self,_): return b"OK"
    def __enter__(self): return self
    def __exit__(self,*_): pass
def exercise(module,host,name,error=None):
    target=host+("/" if name=="index.html" else "/"+name)
    calls=[]; builders=[]
    class Opener:
        def open(self,req,timeout):
            calls.append((req.full_url,req.get_method(),dict(req.header_items()),timeout))
            need(calls[-1]==(target,"GET",{"Accept-encoding":"identity","Cache-control":"no-cache","User-agent":identity},8))
            if error is not None: raise error
            return Response(target)
    def build(*handlers):
        builders.append(handlers)
        need(len(handlers)==3 and isinstance(handlers[0],module.urllib.request.ProxyHandler) and
             handlers[0].proxies=={} and isinstance(handlers[1],module.NoRedirect) and
             isinstance(handlers[2],module.urllib.request.HTTPSHandler))
        return Opener()
    with patch.object(module.urllib.request,"build_opener",side_effect=build):
        diagnostic=module.BridgeDiagnostic();diagnostic.mark("PRIOR_PUBLIC_BYTES","ASSET_TRANSPORT")
        try: result=diagnostic.correlate_public_reader(module.public_reader)(host,name,10)
        except urllib.error.HTTPError as actual:
            need(actual is error and actual.code in (403,404))
            receipt=diagnostic.hold(actual)
            need(receipt["category"]=="HTTP_4XX" and receipt["http"]["status"]==actual.code and canary not in json.dumps(receipt))
        else:
            need(error is None and result["bytes"]==b"OK" and result["status"]==200 and result["url"]==target)
        need(len(calls)==len(builders)==1)

positives=0
for host in (origin,immutable):
    for name in ("index.html","src/version.js","vendor/fixture.min.js"):
        exercise(m,host,name);positives+=1
for status in (403,404):
    exercise(m,origin,"index.html",urllib.error.HTTPError(origin,status,canary,{"Authorization":canary},None))
invalid=[("http://manga-translator-altsun.pages.dev","index.html"),
         ("https://manga-translator-altsun.pages.dev.fixture.invalid","index.html"),
         ("https://fixture.invalid","index.html"),(origin+":443","index.html"),
         (origin+"?x","index.html"),(origin,"index.html?x"),(origin,"src/../index.html"),
         (origin,"/index.html"),(origin,"src/sub/file.js"),(origin,"other/file.js")]
for host,name in invalid:
    with patch.object(m.urllib.request,"build_opener") as build:
        try:m.public_reader(host,name,10)
        except ValueError:need(build.call_count==0)
        else:need(False)
try:m.NoRedirect().redirect_request(None,None,302,"test",{},origin)
except ValueError:pass
else:need(False)

raw=p.read_text();killed=0
for old,new in [
    (',"User-Agent":PUBLIC_READER_USER_AGENT',''),
    ('PUBLIC_READER_USER_AGENT="MangaTranslator-ReleaseVerifier/1.0"','PUBLIC_READER_USER_AGENT="fixture-wrong-identity"'),
    ('"User-Agent":PUBLIC_READER_USER_AGENT','"User-Agent":PUBLIC_READER_USER_AGENT,"Authorization":"fixture-secret-not-real-123456789"')]:
    need(raw.count(old)==1)
    mod=ModuleType("fixture_identity_mutant");mod.__file__=str(p)
    exec(compile(raw.replace(old,new),str(p),"exec"),mod.__dict__)
    try:exercise(mod,origin,"index.html")
    except RuntimeError as err:need(str(err)=="public reader identity oracle mismatch");killed+=1
    else:need(False)
print(json.dumps({"positive":positives,"httpHolds":2,"destinationNegatives":len(invalid),"redirectNegative":1,"mutantsKilled":killed,"networkCalls":0},sort_keys=True))
