"""Synthetic exact untouched receipt ZIP + pinned gh output contract."""
import copy, hashlib, importlib.util, io, json, subprocess, zipfile
from pathlib import Path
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
print(json.dumps({"positive":1,"negative":negative,"mutants":mutants,"sourceAttestationJobClaim":False,"actualGh":"NOT RUN","providerCalls":0},sort_keys=True))
