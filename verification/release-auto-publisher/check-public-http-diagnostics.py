"""Synthetic-only actual reconstruction reader correlation oracle; no network."""
import importlib.util
import json
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace, ModuleType
from unittest.mock import patch
import urllib.error

p=Path(__file__).resolve().with_name("prepare-runtime.py")
spec=importlib.util.spec_from_file_location("runtime",p)
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
canary="fixture-secret-not-real-123456789"
stamp="2026-12-27T00:38:56.123Z"
clock=lambda:datetime(2026,12,27,0,38,56,123000,tzinfo=timezone.utc)
canonical="https://manga-translator-altsun.pages.dev"
immutable="https://abc123.manga-translator-altsun.pages.dev"
id_="12345678-1234-1234-1234-123456789012"
old={"id":id_,"sha":"a"*40,"status":"success","environment":"production"}
imm={**old,"url":immutable}
source=SimpleNamespace(source="a"*40,candidate="b"*40,inventory=lambda:("0.14.110",{"_headers":b"h","index.html":b"i","src/version.js":b"v"},{"vendor/fake.js":"unused"}))
# Independent literal order, not derived from reconstruct() or wrapper.
expected=[(canonical,"index.html"),(immutable,"index.html"),(canonical,"src/version.js"),(immutable,"src/version.js"),(canonical,"vendor/fake.js"),(immutable,"vendor/fake.js")]
def need(ok):
    if not ok: raise RuntimeError("public HTTP diagnostic oracle mismatch")
def response(origin,name,limit):
    return {"url":origin+("/" if name=="index.html" else "/"+name),"status":200,"bytes":{"index.html":b"i","src/version.js":b"v","vendor/fake.js":b"j"}[name],"headers":{"cross-origin-opener-policy":"same-origin","cross-origin-embedder-policy":"require-corp"}}
worlds=0
for fail in range(len(expected)):
    for status,category in [(302,"HTTP_OTHER"),(401,"HTTP_4XX"),(403,"HTTP_4XX"),(404,"HTTP_4XX"),(429,"HTTP_4XX"),(503,"HTTP_5XX")]:
        calls=[]; lines=[]; err=urllib.error.HTTPError("https://fixture.invalid/"+canary,status,canary,{"CF-Ray":canary,"Authorization":canary},None)
        def reader(origin,name,limit):
            calls.append((origin,name))
            if len(calls)==fail+1: raise err
            return response(origin,name,limit)
        def run(d):
            m.prior.reconstruct(source,old,imm,d.correlate_public_reader(reader,clock),None,lambda _:need(False),d.mark)
        need(m.run_bridge(run,lines.append) is False and calls==expected[:fail+1] and len(lines)==1)
        oracle={"schema":"manga-release-diagnostic-v2","phase":"PRIOR_PUBLIC_BYTES","category":category,
                "http":{"at":stamp,"inventoryIndex":fail//2,"origin":"canonical" if fail%2==0 else "immutable","status":status}}
        need(json.loads(lines[0])==oracle and canary not in lines[0])
        worlds+=1

# The actual public_reader opens once and preserves the original error object;
# fake transport is injected, never a live opener.
for status in (403,404):
    error=urllib.error.HTTPError("https://fixture.invalid/"+canary,status,canary,{"Authorization":canary},None)
    opener=SimpleNamespace(open=lambda *_a,**_k:(_ for _ in ()).throw(error))
    d=m.BridgeDiagnostic();d.mark("PRIOR_PUBLIC_BYTES","ASSET_TRANSPORT")
    with patch.object(m.urllib.request,"build_opener",return_value=opener) as build:
        try:d.correlate_public_reader(m.public_reader,clock)(canonical,"index.html",100)
        except urllib.error.HTTPError as actual:
            need(actual is error and d.hold(actual)["http"]["status"]==status and build.call_count==1)
        else:need(False)

# Bound, wrong phase/origin/order/status, broken clock and unrelated throwable
# must retain a generic refusal; return identity for successful reads.
controls=0
for phase,origin,ordinal,status,now in [
    ("PRIOR_PUBLIC_BYTES",canonical,254,403,clock),
    ("CANDIDATE_TRANSPORT",canonical,0,403,clock),
    ("PRIOR_PUBLIC_BYTES","https://fixture.invalid",0,403,clock),
    ("PRIOR_PUBLIC_BYTES",immutable,0,403,clock),
    ("PRIOR_PUBLIC_BYTES",canonical,0,600,clock),
    ("PRIOR_PUBLIC_BYTES",canonical,0,403,lambda:datetime(2026,12,27)),
    ("PRIOR_PUBLIC_BYTES",canonical,0,403,lambda:(_ for _ in ()).throw(ValueError(canary)))]:
    d=m.BridgeDiagnostic();d.mark(phase,"ASSET_TRANSPORT")
    count=0; token=object()
    error=urllib.error.HTTPError("https://fixture.invalid/"+canary,status,canary,{},None)
    def adapter(*_):
        global count
        count+=1
        if count==ordinal+1:raise error
        return token
    read=d.correlate_public_reader(adapter,now)
    for i in range(ordinal):need(read(canonical if i%2==0 else immutable,"index.html",100) is token)
    try:read(origin,"index.html",100)
    except urllib.error.HTTPError as actual:need(actual is error and "http" not in d.hold(actual))
    else:need(False)
    controls+=1

# Positive at the highest legitimate pair; a subsequent unrelated error or
# phase transition must not inherit the detail.
d=m.BridgeDiagnostic();d.mark("PRIOR_PUBLIC_BYTES","ASSET_TRANSPORT")
token=object();n=0
error=urllib.error.HTTPError("https://fixture.invalid/"+canary,403,canary,{},None)
def adapter(*_):
    global n
    n+=1
    if n==254:raise error
    return token
read=d.correlate_public_reader(adapter,clock)
for i in range(253):need(read(canonical if i%2==0 else immutable,"index.html",100) is token)
try:read(immutable,"index.html",100)
except urllib.error.HTTPError as actual:
    need(d.hold(actual)["http"]["inventoryIndex"]==126 and "http" not in d.hold(ValueError(canary)))
    d.mark("PRIOR_ATTESTATION","ATTESTATION");need("http" not in d.hold(actual))
else:need(False)
# Exercise actual Python wrapper guard mutations in memory; original path
# identity is retained for imports, no filesystem or transport is involved.
raw=p.read_text()
mutants=0
for from_,to,mode in [
    ('"inventoryIndex":ordinal//2','"inventoryIndex":ordinal','index'),
    ('self.phase=="PRIOR_PUBLIC_BYTES" and ordinal<254','self.phase=="PRIOR_PUBLIC_BYTES" and ordinal<255','bound'),
    ('self.public_http[0] is error and self.phase','self.phase','stale')]:
    need(raw.count(from_)==1)
    mod=ModuleType("fixture_mutant");mod.__file__=str(p)
    exec(compile(raw.replace(from_,to),str(p),"exec"),mod.__dict__)
    def witness(module):
        diag=module.BridgeDiagnostic();diag.mark("PRIOR_PUBLIC_BYTES","ASSET_TRANSPORT")
        limit=2 if mode=="index" else 254 if mode=="bound" else 0
        count=0
        def read(*_):
            nonlocal count
            if count==limit:raise error
            count+=1
            return token
        wrapped=diag.correlate_public_reader(read,clock)
        for i in range(limit):need(wrapped(canonical if i%2==0 else immutable,"index.html",100) is token)
        try:wrapped(canonical,"index.html",100)
        except urllib.error.HTTPError as actual:
            result=diag.hold(ValueError(canary) if mode=="stale" else actual)
            return result.get("http",{}).get("inventoryIndex") if mode=="index" else "http" in result
        need(False)
    expected=1 if mode=="index" else False
    need(witness(m)==expected and witness(mod)!=expected)
    mutants+=1
print(json.dumps({"reconstructWorlds":worlds,"actualReaderControls":2,"negativeControls":controls,"maxIndexAndStaleControls":3,"pythonMutantsKilled":mutants},sort_keys=True))
