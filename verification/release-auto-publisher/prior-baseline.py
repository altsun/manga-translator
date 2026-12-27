"""Reconstruct an attested prior static subject without a per-release pin.

Only exact local Git object reads and bounded externally supplied read observations.
No provider mutation, network request or credential acquisition here.
"""
import ast
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

spec = importlib.util.spec_from_file_location("release_pack", Path(__file__).resolve().parent.parent / "release-attestation-workflow" / "pack.py")
pack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pack)
WORKFLOW = "altsun/manga-translator/.github/workflows/release-attestation.yml"
ORIGIN = "https://manga-translator-altsun.pages.dev"
HEADERS = b"/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n"
oid = lambda value: isinstance(value, str) and re.fullmatch(r"[a-f0-9]{40}", value) is not None
digest = lambda data: hashlib.sha256(data).hexdigest()
need = pack.demand


class Source:
    """Exact committed objects; no checkout, source execution or dependency fetch."""
    def __init__(self, root, source, candidate=None):
        need(oid(source) and (candidate is None or oid(candidate) and source != candidate), "Full commit identities required")
        self.root = Path(root).resolve()
        self.source = source
        self.candidate = candidate
        need(self.git("rev-parse", source+"^{commit}").strip().decode() == source, "Wrong source commit identity")
        if candidate is not None:
            need(self.git("rev-parse", candidate+"^{commit}").strip().decode() == candidate, "Wrong candidate commit identity")
            self.git("merge-base", "--is-ancestor", source, candidate)
        self.tree = self.git("rev-parse", source+"^{tree}").strip().decode()
        need(oid(self.tree), "Invalid tree")

    def git(self, *args):
        with tempfile.TemporaryDirectory() as tmp:
            empty = Path(tmp) / "config"
            empty.touch(mode=0o600)
            env = {"PATH": "/usr/bin:/bin", "HOME": tmp, "LC_ALL": "C", "GIT_CONFIG_GLOBAL": str(empty),
                   "GIT_CONFIG_NOSYSTEM": "1", "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0"}
            return subprocess.check_output(["/usr/bin/git", "--no-replace-objects", "--no-optional-locks",
                "-c", "core.fsmonitor=false", "-C", str(self.root), *args], env=env, timeout=10, stderr=subprocess.DEVNULL)

    def blob(self, key):
        size = int(self.git("cat-file", "-s", key))
        need(0 <= size <= pack.MAX_FILE and self.git("cat-file", "-t", key).strip()==b"blob", "Invalid committed blob")
        data = self.git("cat-file", "blob", key)
        need(len(data) == size, "Committed byte count changed")
        return data

    def inventory(self):
        # The historical pack algorithm is required to be precisely the
        # supported algorithm. Treat historical VENDOR as literal data only.
        old_pack = self.blob(self.source+":verification/release-attestation-workflow/pack.py")
        current_pack = Path(pack.__file__).read_bytes()
        old_ast, current_ast = ast.parse(old_pack), ast.parse(current_pack)
        def projection(nodes):
            kept = []
            vendor = None
            for node in nodes.body:
                if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id=="VENDOR" for t in node.targets):
                    need(vendor is None and len(node.targets)==1 and isinstance(node.value,ast.Dict), "Ambiguous historic vendor inventory")
                    vendor = ast.literal_eval(node.value)
                    need(len(vendor)==len(node.value.keys), "Duplicate vendor key")
                else:
                    kept.append(ast.dump(node,include_attributes=False))
            need(type(vendor) is dict and 0<len(vendor)<=64, "Unsupported historic vendor inventory")
            return kept, vendor
        old_code, vendor = projection(old_ast)
        current_code, _ = projection(current_ast)
        need(old_code==current_code, "Unknown historic archive algorithm")
        need(all(type(k) is str and type(v) is str and re.fullmatch(r"vendor/[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}",k) and
                 re.fullmatch(r"[a-z0-9.-]+/[A-Za-z0-9_./-]+",v) and not any(p in ("",".","..") for p in v.split("/"))
                 for k,v in vendor.items()), "Invalid historic vendor data")
        rows={}
        for record in filter(None,self.git("ls-tree","-r","-z","--full-tree",self.source,"--","index.html","hosting/_headers","src/").split(b"\0")):
            meta, name = record.split(b"\t",1)
            mode, kind, object_id = meta.split(b" ")
            name=name.decode("utf-8")
            if name in ("index.html","hosting/_headers") or re.fullmatch(r"src/[a-z][a-z0-9.-]*\.(js|css)",name):
                need(mode in (b"100644",b"100755") and kind==b"blob" and oid(object_id.decode()),"Nonregular committed asset")
                if name=="src/build-info.js": continue
                dest="_headers" if name=="hosting/_headers" else name
                need(dest not in rows,"Duplicate committed asset")
                rows[dest]=self.blob(object_id.decode())
        version=json.loads(self.blob(self.source+":package.json")).get("version")
        lock=json.loads(self.blob(self.source+":package-lock.json"))
        need(type(version) is str and re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)",version) and
            lock.get("version")==version and lock.get("packages",{}).get("",{}).get("version")==version,"Inconsistent exact release version")
        need({"index.html","_headers","src/version.js"}<=rows.keys() and rows["_headers"]==HEADERS and
            rows["src/version.js"]==f'export const APP_VERSION = "{version}";\n'.encode(),"Unsupported committed static configuration")
        rows["src/build-info.js"]=f'export const BUILD_COMMIT = "{self.source}";\n'.encode()
        need(not set(vendor)&rows.keys() and len(rows)+len(vendor)<=128,"Invalid complete inventory")
        need(sum(len(x) for x in rows.values())<=pack.MAX_TOTAL,"Committed inventory exceeds bound")
        return version,rows,tuple(sorted(vendor))


def gh_argv(subject,source):
    need(oid(source) and Path(subject).name=="manga-static.tar" and Path(subject).is_absolute(),"Invalid exact attestation subject")
    return ["attestation","verify",str(subject),"--hostname","github.com","--repo","altsun/manga-translator",
            "--signer-workflow",WORKFLOW,"--signer-digest",source,"--source-ref","refs/heads/fork-main",
            "--source-digest",source,"--cert-oidc-issuer","https://token.actions.githubusercontent.com",
            "--deny-self-hosted-runners","--predicate-type","https://slsa.dev/provenance/v1",
            "--digest-alg","sha256","--format","json"]


def verify_attestation(subject,source,invoke,expected_run=None):
    # invoke is the reviewed executable boundary. A nonzero exit, unsupported
    # CLI or ambiguous output is a HOLD. No fallback or alternate signer.
    before=Path(subject).read_bytes()
    result=invoke(gh_argv(subject,source))
    need(result.returncode==0 and type(result.stdout) is bytes and 0<len(result.stdout)<=4*1024*1024,
         "Official attestation verification did not succeed")
    need(Path(subject).read_bytes()==before,"Attested subject changed")
    data=json.loads(result.stdout)
    need(type(data) is list and len(data)==1,"Ambiguous verified attestation")
    verification=data[0].get("verificationResult",{})
    certificate=verification.get("signature",{}).get("certificate",{})
    statement=verification.get("statement",{})
    invocation=certificate.get("runInvocationURI","")
    run=re.fullmatch(r"https://github\.com/altsun/manga-translator/actions/runs/([1-9][0-9]{0,15})/attempts/1",invocation)
    need(run is not None and int(run[1])<=9007199254740991 and
         (expected_run is None or type(expected_run) is int and int(run[1])==expected_run) and
         certificate.get("runnerEnvironment")=="github-hosted" and
         certificate.get("sourceRepositoryIdentifier")=="1469579118" and
         certificate.get("sourceRepositoryDigest")==source and certificate.get("buildSignerDigest")==source and
         certificate.get("sourceRepositoryRef")=="refs/heads/fork-main" and
         certificate.get("buildSignerURI")=="https://github.com/"+WORKFLOW+"@refs/heads/fork-main" and
         statement.get("predicate",{}).get("runDetails",{}).get("metadata",{}).get("invocationId")==invocation,
         "Verified certificate invocation identity mismatch")
    subjects=statement.get("subject")
    need(statement.get("predicateType")=="https://slsa.dev/provenance/v1" and type(subjects) is list and len(subjects)==1 and
        subjects[0].get("name")=="manga-static.tar" and subjects[0].get("digest",{}).get("sha256")==digest(before),
        "Verified statement subject mismatch")
    return digest(before),int(run[1])


def reconstruct(source,canonical,immutable,read_asset,observe_current,invoke,mark=lambda *_:None):
    """Use two origins' exact bytes, then require official verifier boundary.

    The caller independently authenticates the canonical and immutable provider
    deployment metadata. A changed canonical during observation is refused.
    Test only with fixture adapters; no live adapter enabled.
    """
    mark("SOURCE_INVENTORY","IDENTITY")
    need(oid(source.candidate) and source.source!=source.candidate,"Prior baseline requires distinct descendant")
    need(canonical.get("id")==immutable.get("id") and canonical.get("sha")==source.source and
        immutable.get("sha")==source.source and canonical.get("status")==immutable.get("status")=="success" and
        canonical.get("environment")==immutable.get("environment")=="production","Unverified rollback baseline identity")
    need(re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}",canonical["id"]) is not None and
        re.fullmatch(r"https://[a-f0-9]+\.manga-translator-altsun\.pages\.dev",immutable.get("url","")) is not None,
        "Wrong immutable baseline origin")
    version,committed,vendor=source.inventory()
    mark("PRIOR_PUBLIC_BYTES","ASSET_TRANSPORT")
    rows={"_headers":committed["_headers"]}
    paths=sorted(set(committed)|set(vendor))
    total=len(rows["_headers"])
    for name in paths:
        if name=="_headers": continue
        first=read_asset(ORIGIN,name,pack.MAX_FILE)
        second=read_asset(immutable["url"],name,pack.MAX_FILE)
        for response,origin in ((first,ORIGIN),(second,immutable["url"])):
            need(response.get("url")==origin+("/" if name=="index.html" else "/"+name) and response.get("status")==200 and
                (name!="index.html" or (response.get("headers",{}).get("cross-origin-opener-policy")=="same-origin" and
                response.get("headers",{}).get("cross-origin-embedder-policy")=="require-corp")) and
                type(response.get("bytes")) is bytes and len(response["bytes"])<=pack.MAX_FILE,"Asset identity, bound or headers mismatch")
        need(first["bytes"]==second["bytes"] and (name not in committed or first["bytes"]==committed[name]),"Served bytes differ")
        rows[name]=first["bytes"]
        total+=len(rows[name]);need(total<=pack.MAX_TOTAL,"Aggregate asset bound")
    subject=pack.pack(rows)
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/"manga-static.tar"
        with path.open("xb") as f: f.write(subject)
        mark("PRIOR_ATTESTATION","ATTESTATION")
        verified,run_id=verify_attestation(path,source.source,invoke)
    if observe_current is not None:
        need(observe_current()==canonical,"Canonical changed during baseline verification")
    served=hashlib.sha256(b"manga-public-served-v1\n")
    for name in sorted(rows):
        if name=="_headers": continue
        data=rows[name]
        served.update(f"{len(name)}:{name}:{len(data)}:".encode("ascii"));served.update(data)
    return {"id":canonical["id"],"sha":source.source,"tree":source.tree,"version":version,
            "subjectSha":verified,"attestedRunId":run_id,"servedDigest":served.hexdigest(),"members":len(rows),
            "publicMembers":len(rows)-1,"manifest":{k:digest(v) for k,v in sorted(rows.items())},
            "publicPaths":sorted(k for k in rows if k!="_headers"),"providerRecheckRequired":observe_current is None,
            "baselineEvidence":"reconstructed-subject-verifier-boundary",
            "publicationApproved":False}
