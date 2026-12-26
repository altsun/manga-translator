"""Actual historical Git object/stage replay with an independent fixture verifier.

Run with an existing exact local stage; never downloads or queries production.
"""
import argparse
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tarfile
from types import SimpleNamespace

spec=importlib.util.spec_from_file_location("prior",Path(__file__).resolve().with_name("prior-baseline.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
args=argparse.ArgumentParser()
args.add_argument("--root",type=Path,default=Path.cwd())
args.add_argument("--source",required=True);args.add_argument("--candidate",required=True)
args.add_argument("--stage",type=Path,required=True)
a=args.parse_args()
source=m.Source(a.root,a.source,a.candidate)
# Oracle inventory is independently enumerated from the fixture stage, not from
# the implementation's Git projection, and canonical tar uses separate code.
rows={str(p.relative_to(a.stage)).replace("\\","/"):p.read_bytes()
      for p in a.stage.rglob("*") if p.is_file()}
def need(ok,reason):
    if not ok: raise RuntimeError(reason)
need(len(rows)>4 and "_headers" in rows and "src/build-info.js" in rows,"Nonvacuous independent stage")
buf=io.BytesIO()
with tarfile.open(fileobj=buf,mode="w:",format=tarfile.USTAR_FORMAT) as archive:
    for name in sorted(rows):
        item=tarfile.TarInfo(name);item.size=len(rows[name]);item.mode=0o644
        item.uid=item.gid=item.mtime=0
        archive.addfile(item,io.BytesIO(rows[name]))
expected=hashlib.sha256(buf.getvalue()).hexdigest()
old_id="12345678-1234-1234-1234-123456789012"
old={"id":old_id,"sha":a.source,"status":"success","environment":"production",
     "url":"https://abc123.manga-translator-altsun.pages.dev"}
expected_args=["--hostname","github.com","--repo","altsun/manga-translator",
    "--signer-workflow","altsun/manga-translator/.github/workflows/release-attestation.yml",
    "--signer-digest",a.source,"--source-ref","refs/heads/fork-main","--source-digest",a.source,
    "--cert-oidc-issuer","https://token.actions.githubusercontent.com","--deny-self-hosted-runners",
    "--predicate-type","https://slsa.dev/provenance/v1","--digest-alg","sha256","--format","json"]
calls=[]
def run(mode):
    calls.clear()
    def asset(origin,name,limit):
        calls.append((origin,name))
        data=rows[name]
        headers={"cross-origin-opener-policy":"same-origin","cross-origin-embedder-policy":"require-corp"}
        if mode=="changed-source" and name=="index.html": data+=b"x"
        if mode=="changed-vendor-both" and name.startswith("vendor/"): data+=b"x"
        if mode=="changed-immutable" and name=="index.html" and origin==old["url"]: data+=b"x"
        if mode=="missing-header" and name=="index.html": headers.pop("cross-origin-opener-policy")
        return {"url":origin+("/" if name=="index.html" else "/"+name)+("x" if mode=="redirect" else ""), "status":404 if mode=="missing" else 200,
                "headers":headers,"bytes":data}
    verified=[]
    def invoke(argv):
        need(argv[:2]==["attestation","verify"] and argv[3:]==expected_args,"CLI identity mismatch")
        data=Path(argv[2]).read_bytes();actual=hashlib.sha256(data).hexdigest()
        verified.append(actual)
        invocation="https://github.com/altsun/manga-translator/actions/runs/123456/attempts/1"
        certificate={"runnerEnvironment":"github-hosted","sourceRepositoryIdentifier":"1469579118",
            "sourceRepositoryDigest":a.source,"buildSignerDigest":a.source,"sourceRepositoryRef":"refs/heads/fork-main",
            "buildSignerURI":"https://github.com/altsun/manga-translator/.github/workflows/release-attestation.yml@refs/heads/fork-main",
            "runInvocationURI":invocation}
        row={"verificationResult":{"statement":{"predicateType":"https://slsa.dev/provenance/v1",
            "subject":[{"name":"manga-static.tar","digest":{"sha256":expected}}],
            "predicate":{"runDetails":{"metadata":{"invocationId":invocation}}}},
            "signature":{"certificate":certificate}}}
        if mode=="wrong-run": certificate["runInvocationURI"]=invocation.replace("attempts/1","attempts/2")
        if mode=="wrong-repo-id": certificate["sourceRepositoryIdentifier"]="1"
        if mode=="wrong-signer": certificate["buildSignerDigest"]="0"*40
        if mode=="wrong-invocation": row["verificationResult"]["statement"]["predicate"]["runDetails"]["metadata"]["invocationId"]="other"
        if mode=="wrong-statement": row["verificationResult"]["statement"]["subject"][0]["digest"]["sha256"]="0"*64
        output=[row,row] if mode=="duplicate-attestation" else [row]
        return SimpleNamespace(returncode=1 if actual!=expected or mode=="verifier-failed" else 0,
                               stdout=json.dumps(output).encode())
    canonical=dict(old)
    if mode=="bad-canonical": canonical["id"]="other"
    result=m.reconstruct(source,canonical,old,asset,
                         lambda: {**old,"sha":"0"*40} if mode=="changed-current" else dict(old),invoke)
    expected_reads={(origin,name) for origin in (m.ORIGIN,old["url"]) for name in rows if name!="_headers"}
    need(len(calls)==len(expected_reads) and set(calls)==expected_reads,"Independent served inventory mismatch")
    need(verified==[expected] and result["subjectSha"]==expected and result["attestedRunId"]==123456 and result["publicationApproved"] is False,
         "Exact reconstructed subject mismatch")
    return result
result=run("positive")
controls=("changed-source","changed-vendor-both","changed-immutable","missing-header","redirect","missing",
          "wrong-statement","duplicate-attestation","verifier-failed","bad-canonical","changed-current",
          "wrong-run","wrong-repo-id","wrong-signer","wrong-invocation")
for control in controls:
    try: run(control)
    except (ValueError,KeyError): continue
    raise RuntimeError("Negative accepted: "+control)
print(json.dumps({"result":"offline-stage-reconstruction-fixture-only","source":a.source,"candidate":a.candidate,
                  "tree":result["tree"],"version":result["version"],"subjectSha":result["subjectSha"],
                  "servedDigest":result["servedDigest"],"members":result["members"],"publicMembers":result["publicMembers"],
                  "positive":1,"negativeControls":len(controls),"actualCryptographicVerification":False,
                  "productionAccess":False},sort_keys=True))
