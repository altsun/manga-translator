"""Synthetic exact untouched receipt ZIP + pinned gh output contract."""
import copy, hashlib, importlib.util, io, json, subprocess, zipfile
from pathlib import Path
from unittest.mock import patch
import builtins, os, types
spec=importlib.util.spec_from_file_location("receipt",Path(__file__).with_name("verify-receipt-transport.py"));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def need(ok):
    if not ok:raise AssertionError("literal independent receipt control")
def zip_bytes(raw,name="served-baseline-receipt.json",extra=False):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,"w",zipfile.ZIP_DEFLATED) as z:
        z.writestr(name,raw)
        if extra:z.writestr("extra",b"x")
    return buf.getvalue()
raw=b'{"synthetic":"fictional"}\n';source="1"*40;run=301
def digest(b):return hashlib.sha256(b).hexdigest()
invocation="https://github.com/altsun/manga-translator/actions/runs/301/attempts/1"
certificate={"runInvocationURI":invocation,"runnerEnvironment":"github-hosted","sourceRepositoryIdentifier":"1469579118","sourceRepositoryDigest":source,"buildSignerDigest":source,
 "sourceRepositoryRef":"refs/heads/fork-main","buildSignerURI":"https://github.com/altsun/manga-translator/.github/workflows/release-attestation.yml@refs/heads/fork-main"}
statement={"predicateType":"https://slsa.dev/provenance/v1","predicate":{"runDetails":{"metadata":{"invocationId":invocation}}},"subject":[{"name":"served-baseline-receipt.json","digest":{"sha256":digest(raw)}}]}
def fixture(change=lambda c,s:None,code=0):
    c,s=copy.deepcopy(certificate),copy.deepcopy(statement);change(c,s)
    def invoke(args):
        need(args[:2]==["attestation","verify"] and Path(args[2]).name=="served-baseline-receipt.json" and Path(args[2]).read_bytes()==raw)
        need(args[3:]==["--hostname","github.com","--repo","altsun/manga-translator","--signer-workflow","altsun/manga-translator/.github/workflows/release-attestation.yml","--signer-digest",source,"--source-ref","refs/heads/fork-main","--source-digest",source,"--cert-oidc-issuer","https://token.actions.githubusercontent.com","--deny-self-hosted-runners","--predicate-type","https://slsa.dev/provenance/v1","--digest-alg","sha256","--format","json"])
        return subprocess.CompletedProcess(args,code,json.dumps([{"verificationResult":{"signature":{"certificate":c},"statement":s}}]).encode(),b"")
    return invoke
def expected(z):return {"sourceSha":source,"runId":run,"receiptTransportSha":digest(z),"receiptSize":len(z)}
z=zip_bytes(raw);b,receipt=m.verify_transport(z,expected(z),fixture())
need(b==raw and receipt=={"result":"verified-exact-served-baseline-attestation","repository":"altsun/manga-translator","workflow":".github/workflows/release-attestation.yml","signerWorkflowDigest":source,"sourceSha":source,"sourceRef":"refs/heads/fork-main","runId":301,"attempt":1,"runnerEnvironment":"github-hosted","subjectName":"served-baseline-receipt.json","subjectSha":digest(raw)})
negative=0
def refusal(fn):
    global negative
    try:fn()
    except ValueError:negative+=1
    else:raise AssertionError("unexpected receipt acceptance")
for bad in (zip_bytes(raw,"manga-static.tar"),zip_bytes(raw,extra=True),zip_bytes(b"x"*4097)):
    refusal(lambda:m.verify_transport(bad,expected(bad),fixture()))
refusal(lambda:m.verify_transport(z,{**expected(z),"receiptTransportSha":"9"*64},fixture()))
refusal(lambda:m.verify_transport(z,expected(z),fixture(code=1)))
for key,value in (("runInvocationURI",invocation.replace("301","302")),("runnerEnvironment","self-hosted"),("sourceRepositoryIdentifier","7"),("sourceRepositoryDigest","2"*40),("buildSignerDigest","2"*40),("sourceRepositoryRef","refs/heads/main"),("buildSignerURI","wrong")):
    refusal(lambda:m.verify_transport(z,expected(z),fixture(lambda c,s:c.update({key:value}))))
for change in (lambda c,s:s.update(predicateType="wrong"),lambda c,s:s["subject"][0].update(name="manga-static.tar"),lambda c,s:s["subject"][0]["digest"].update(sha256="9"*64),lambda c,s:s["subject"].append(s["subject"][0])):
    refusal(lambda:m.verify_transport(z,expected(z),fixture(change)))
# Portable parser import and execution do not require the POSIX limiter.
# Real gh invoker must refuse on unsupported OS or missing module *before*
# reading input paths/credentials or invoking a subprocess.
with patch.object(m.os, "name", "nt"), patch.object(m.subprocess, "run", side_effect=AssertionError("must not spawn")):
    refusal(lambda:m.fixed_invoker({},source))
if os.name=="posix":
    original_import=builtins.__import__
    def no_resource(name,*args,**kwargs):
        if name=="resource":raise ImportError("synthetic missing POSIX resource")
        return original_import(name,*args,**kwargs)
    with patch("builtins.__import__",side_effect=no_resource), patch.object(m.subprocess,"run",side_effect=AssertionError("must not spawn")):
        refusal(lambda:m.fixed_invoker({},source))
else:
    # Native non-POSIX check above is the relevant refusal. Do not claim to
    # execute a POSIX-only limiter on Windows.
    refusal(lambda:m.fixed_invoker({},source))
# Actual hosted main entry, with a valid synthetic hosted context and
# forbidden path/read/spawn sentinels. No provider, credentials or files.
entry_env={"GITHUB_REPOSITORY":"altsun/manga-translator","GITHUB_REPOSITORY_ID":"1469579118",
 "GITHUB_EVENT_NAME":"workflow_run","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_RUN_ATTEMPT":"1",
 "GITHUB_JOB":"prepare","MANGA_RELEASE_GITHUB_RELEASE_ENABLED":"true",
 "GITHUB_WORKFLOW_REF":"altsun/manga-translator/.github/workflows/release-github-release.yml@refs/heads/fork-main",
 "RUNNER_TEMP":"synthetic-path","SOURCE_SHA":source,"ORIGINAL_RUN_ID":str(run)}
real_import=builtins.__import__
def limiter_import(kind):
    def resolve(name,*args,**kwargs):
        if name=="resource":
            if kind=="missing":raise ImportError("fictional absent resource")
            if kind=="incomplete":return types.SimpleNamespace()
            return types.SimpleNamespace(setrlimit=lambda *args:None,RLIMIT_FSIZE=1)
        return real_import(name,*args,**kwargs)
    return resolve
def entry_probe(namespace,platform,kind,expected_hold):
    # If execution reaches paths this sentinel records the event even if
    # production code unexpectedly catches its exception.
    seen=[]
    def forbidden(*args,**kwargs):
        seen.append("path/read/spawn")
        raise RuntimeError("synthetic forbidden operation")
    with patch.object(m.os,"name",platform),patch.object(m.os,"environ",entry_env),patch.object(m.sys,"argv",["verify","synthetic-request"]),patch("builtins.__import__",side_effect=limiter_import(kind)),patch.dict(namespace,{"Path":forbidden,"bounded":forbidden}),patch.object(m.subprocess,"run",side_effect=forbidden):
        if expected_hold:
            refusal(namespace["main"]);need(seen==[])
        else:
            try:namespace["main"]()
            except RuntimeError:need(seen==["path/read/spawn"])
            else:raise AssertionError("positive control did not reach path seam")
for platform,kind in [("nt","present"),("posix","missing"),("posix","incomplete")]:
    entry_probe(m.__dict__,platform,kind,True)
entry_probe(m.__dict__,"posix","present",False)
# Actual source mutants against independent fixture.
source_text=Path(m.__file__).read_text()
mutants=0
for before,after,change in [
 ('cert.get("runInvocationURI")==invocation','True',lambda c,s:c.update(runInvocationURI=invocation.replace("301","302"))),
 ('subjects[0].get("digest",{}).get("sha256")==sha(raw)','True',lambda c,s:s["subject"][0]["digest"].update(sha256="9"*64)),
 ('cert.get("buildSignerDigest")==source','True',lambda c,s:c.update(buildSignerDigest="2"*40)),
]:
    need(source_text.count(before)==1)
    namespace={"__name__":"mutant"};exec(compile(source_text.replace(before,after),"<mutant>","exec"),namespace)
    need(namespace["verify_transport"](z,expected(z),fixture(change))[0]==raw);mutants+=1
# Actual omission of the early entry gate must reach the forbidden path.
before="    require_hosted_limiter()\n    root=Path(env[\"RUNNER_TEMP\"]).resolve();request="
need(source_text.count(before)==1)
namespace={"__name__":"mutant"}
exec(compile(source_text.replace(before,'    root=Path(env["RUNNER_TEMP"]).resolve();request='),"<entry-mutant>","exec"),namespace)
entry_probe(namespace,"nt","present",False);mutants+=1
print(json.dumps({"positive":1,"negative":negative,"mutants":mutants,"sourceAttestationJobClaim":False,"unsupportedHostedLimiterRefused":True,"entryNegatives":3,"entryPositivePathSeam":1,"entryOmissionMutant":1,"actualGh":"NOT RUN","providerCalls":0},sort_keys=True))
