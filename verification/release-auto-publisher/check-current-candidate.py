"""Actual retained ZIP/current subject admission test; no production or credentials."""
import argparse
import importlib.util
import io
import json
from pathlib import Path
from types import SimpleNamespace
import tempfile
import tarfile
import zipfile

spec=importlib.util.spec_from_file_location("prepare",Path(__file__).resolve().with_name("prepare-candidate.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
args=argparse.ArgumentParser()
args.add_argument("--root",type=Path,default=Path.cwd())
args.add_argument("--source",required=True);args.add_argument("--stage",type=Path,required=True)
a=args.parse_args()
source=m.baseline.Source(a.root,a.source)
rows={str(p.relative_to(a.stage)).replace("\\","/"):p.read_bytes()
      for p in a.stage.rglob("*") if p.is_file()}
version=rows["src/version.js"].decode().split('"')[1]
def tar(entries):
    b=io.BytesIO()
    with tarfile.open(fileobj=b,mode="w:",format=tarfile.USTAR_FORMAT) as z:
        for name in sorted(entries):
            d=entries[name];info=tarfile.TarInfo(name);info.mode=0o644;info.size=len(d)
            info.uid=info.gid=info.mtime=0;z.addfile(info,io.BytesIO(d))
    return b.getvalue()
def zip_bytes(raw,extra=False):
    b=io.BytesIO()
    with zipfile.ZipFile(b,"w",compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("manga-static.tar",raw)
        if extra:z.writestr("extra.txt",b"x")
    return b.getvalue()
expected=tar(rows);expected_sha=m.sha(expected)
def check(ok,msg):
    if not ok:raise RuntimeError(msg)
def run(case):
    altered=dict(rows)
    if case=="wrong-source-bytes":altered["index.html"]+=b"x"
    if case=="missing-member":del altered["index.html"]
    if case=="extra-member":altered["src/unexpected.js"]=b"x"
    raw=tar(altered);transport=zip_bytes(raw,case=="zip-extra")
    calls=[]
    def verify(argv):
        calls.append(argv)
        invocation="https://github.com/altsun/manga-translator/actions/runs/123456/attempts/1"
        if case=="wrong-run":invocation=invocation.replace("123456","123457")
        actual=Path(argv[2]).read_bytes()
        result={"verificationResult":{"signature":{"certificate":{"runnerEnvironment":"github-hosted",
          "sourceRepositoryIdentifier":"1469579118","sourceRepositoryDigest":a.source,"buildSignerDigest":a.source,
          "sourceRepositoryRef":"refs/heads/fork-main","runInvocationURI":invocation,
          "buildSignerURI":"https://github.com/altsun/manga-translator/.github/workflows/release-attestation.yml@refs/heads/fork-main"}},
          "statement":{"predicateType":"https://slsa.dev/provenance/v1","subject":[{"name":"manga-static.tar","digest":{"sha256":m.sha(actual)}}],
          "predicate":{"runDetails":{"metadata":{"invocationId":invocation}}}}}}
        return SimpleNamespace(returncode=0 if actual==expected and case!="verifier-failure" else 1,stdout=json.dumps([result]).encode())
    with tempfile.TemporaryDirectory() as d:
        stage=Path(d)/"checked-static"
        try:
            receipt=m.prepare_candidate(source,123456,
                "0"*40 if case=="wrong-tree" else source.tree,
                "0.0.0" if case=="wrong-version" else version,transport,
                "0"*64 if case=="wrong-transport" else m.sha(transport),
                "0"*64 if case=="wrong-subject" else m.sha(raw),stage,verify)
        except (ValueError,zipfile.BadZipFile,tarfile.TarError):
            check(not stage.exists(),"Rejected candidate materialized bytes")
            if case=="positive":raise
            return
        check(case=="positive","Negative candidate accepted: "+case)
        check(len(calls)==1 and receipt["manifest"]=={k:m.sha(v) for k,v in rows.items()} and receipt["subjectSha"]==expected_sha and
              receipt["publicationApproved"] is False and receipt["runId"]==123456,"Exact current receipt mismatch")
        observed={str(p.relative_to(stage)).replace("\\","/"):p.read_bytes() for p in stage.rglob("*") if p.is_file()}
        check(observed==rows,"Independent materialized stage mismatch")
controls=["wrong-source-bytes","missing-member","extra-member","zip-extra","wrong-run","verifier-failure","wrong-tree","wrong-version","wrong-transport","wrong-subject"]
run("positive")
for case in controls:run(case)
print(json.dumps({"result":"exact-current-subject-fixture-only","members":len(rows),"positive":1,"negativeControls":len(controls),
    "source":a.source,"subjectSha":expected_sha,"actualCryptographicVerification":False,"publicationApproved":False},sort_keys=True))
