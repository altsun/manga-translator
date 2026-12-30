"""Staged bounded immutable receipt download verification; no app re-sign."""
import hashlib, importlib.util, io, json, os, re, stat, subprocess, sys, tempfile, zipfile
from pathlib import Path
REPO="altsun/manga-translator"
WORKFLOW=REPO+"/.github/workflows/release-attestation.yml"
SUBJECT="served-baseline-receipt.json"
PIN="2b97bfda7384af0f6015b4dbe90e5179e85d875e0f074d83b29a38c62ac11bba"
def need(ok):
    if not ok:raise ValueError("SERVED_BASELINE_ATTESTATION_HOLD")
def sha(b):return hashlib.sha256(b).hexdigest()
def oid(s):return type(s) is str and re.fullmatch(r"(?!0{40}$)[a-f0-9]{40}",s) is not None
def bounded(path,limit):
    path=Path(path);a=path.lstat()
    need(stat.S_ISREG(a.st_mode) and a.st_nlink==1 and path.resolve()==path and 0<a.st_size<=limit)
    with path.open("rb") as f:b=f.read(limit+1)
    need(len(b)==a.st_size);return b
def argv(subject,source):
    need(oid(source) and Path(subject).is_absolute() and Path(subject).name==SUBJECT)
    return ["attestation","verify",str(subject),"--hostname","github.com","--repo",REPO,
        "--signer-workflow",WORKFLOW,"--signer-digest",source,"--source-ref","refs/heads/fork-main",
        "--source-digest",source,"--cert-oidc-issuer","https://token.actions.githubusercontent.com",
        "--deny-self-hosted-runners","--predicate-type","https://slsa.dev/provenance/v1",
        "--digest-alg","sha256","--format","json"]
def verify_transport(transport,expected,invoke):
    need(type(transport) is bytes and 0<len(transport)<=64*1024 and
        sha(transport)==expected["receiptTransportSha"] and len(transport)==expected["receiptSize"])
    source=expected["sourceSha"];run=expected["runId"]
    need(oid(source) and type(run) is int and 0<run<=9007199254740991 and callable(invoke))
    with zipfile.ZipFile(io.BytesIO(transport)) as z:
        entries=z.infolist();need(len(entries)==1)
        info=entries[0];need(info.filename==SUBJECT and not info.is_dir() and
            0<info.file_size<=4096 and (info.external_attr>>16&0o170000) in (0,stat.S_IFREG))
        with z.open(info) as f:raw=f.read(4097)
        need(len(raw)==info.file_size)
    with tempfile.TemporaryDirectory() as d:
        subject=Path(d)/SUBJECT
        with subject.open("xb") as file:file.write(raw)
        result=invoke(argv(subject,source))
        need(result.returncode==0 and type(result.stdout) is bytes and 0<len(result.stdout)<=4*1024*1024 and subject.read_bytes()==raw)
    data=json.loads(result.stdout);need(type(data) is list and len(data)==1)
    verified=data[0].get("verificationResult",{});cert=verified.get("signature",{}).get("certificate",{});statement=verified.get("statement",{})
    invocation=f"https://github.com/{REPO}/actions/runs/{run}/attempts/1"
    need(cert.get("runInvocationURI")==invocation and cert.get("runnerEnvironment")=="github-hosted" and
         cert.get("sourceRepositoryIdentifier")=="1469579118" and cert.get("sourceRepositoryDigest")==source and
         cert.get("buildSignerDigest")==source and cert.get("sourceRepositoryRef")=="refs/heads/fork-main" and
         cert.get("buildSignerURI")=="https://github.com/"+WORKFLOW+"@refs/heads/fork-main" and
         statement.get("predicate",{}).get("runDetails",{}).get("metadata",{}).get("invocationId")==invocation)
    subjects=statement.get("subject")
    need(statement.get("predicateType")=="https://slsa.dev/provenance/v1" and type(subjects) is list and len(subjects)==1 and
         subjects[0].get("name")==SUBJECT and subjects[0].get("digest",{}).get("sha256")==sha(raw))
    return raw,{"result":"verified-exact-served-baseline-attestation","repository":REPO,
      "workflow":".github/workflows/release-attestation.yml","signerWorkflowDigest":source,"sourceSha":source,
      "sourceRef":"refs/heads/fork-main","runId":run,"attempt":1,"runnerEnvironment":"github-hosted",
      "subjectName":SUBJECT,"subjectSha":sha(raw)}
def require_hosted_limiter():
    # Windows synthetic verification needs no POSIX resource module. The
    # real pinned subprocess verifier does: fail closed before file/token
    # use or invoking gh if the exact POSIX limiter is unavailable.
    need(os.name == "posix")
    try:
        import resource
    except ImportError:
        need(False)
    need(callable(getattr(resource,"setrlimit",None)) and hasattr(resource,"RLIMIT_FSIZE"))
    return resource
def fixed_invoker(env,source):
    # Separate staged invoker: existing pinned tar verifier is intentionally
    # unchanged and refuses any non-tar subject. This path is JSON-only.
    resource=require_hosted_limiter()
    root=Path(env["RUNNER_TEMP"]).resolve()
    executable=root/"manga-release-toolchain"/"gh_2.108.0_linux_amd64"/"bin"/"gh"
    need(sha(bounded(executable,100*1024*1024))==PIN and 16<=len(env.get("GH_TOKEN",""))<=4096)
    def limits():resource.setrlimit(resource.RLIMIT_FSIZE,(4*1024*1024,4*1024*1024))
    def invoke(args):
        need(args==argv(Path(args[2]),source) and sha(bounded(executable,100*1024*1024))==PIN)
        with tempfile.TemporaryDirectory() as d:
            safe={"PATH":"/usr/bin:/bin","HOME":d,"GH_CONFIG_DIR":d,"GH_TOKEN":env["GH_TOKEN"],
                  "GH_PROMPT_DISABLED":"1","GH_NO_UPDATE_NOTIFIER":"1","NO_COLOR":"1","LC_ALL":"C"}
            with tempfile.TemporaryFile() as out,tempfile.TemporaryFile() as err:
                proc=subprocess.run([str(executable),*args],cwd=d,env=safe,stdin=subprocess.DEVNULL,stdout=out,stderr=err,timeout=90,preexec_fn=limits,check=False)
                out.seek(0);data=out.read(4*1024*1024+1);need(len(data)<=4*1024*1024)
            return subprocess.CompletedProcess(args,proc.returncode,data,b"")
    return invoke
def owner_context(env):
    return (env.get("GITHUB_EVENT_NAME") == "workflow_run" and env.get("GITHUB_REF") == "refs/heads/fork-main" and
            env.get("GITHUB_JOB") == "owner-observe" and
            env.get("GITHUB_WORKFLOW_REF") == REPO+"/.github/workflows/release-owner-observation.yml@refs/heads/fork-main" and
            env.get("MANGA_RELEASE_OWNER_OBSERVATION_ENABLED") == "true" and env.get("MANGA_RELEASE_RECEIPT_ENABLED") == "true" and
            env.get("MANGA_RELEASE_GITHUB_RELEASE_ENABLED") != "true")


def main():
    env=os.environ;need(len(sys.argv)==2 and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")=="1469579118" and
        env.get("GITHUB_EVENT_NAME")=="workflow_run" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and
        env.get("GITHUB_RUN_ATTEMPT")=="1" and (
        (env.get("GITHUB_JOB") in ("prepare","publish") and env.get("MANGA_RELEASE_GITHUB_RELEASE_ENABLED")=="true" and
        env.get("GITHUB_WORKFLOW_REF")==REPO+"/.github/workflows/release-github-release.yml@refs/heads/fork-main") or owner_context(env)))
    require_hosted_limiter()
    root=Path(env["RUNNER_TEMP"]).resolve();request=Path(sys.argv[1]).resolve();need(request.is_relative_to(root))
    expected=json.loads(bounded(request,4096).decode("utf8"))
    need(expected["sourceSha"]==env.get("SOURCE_SHA") and str(expected["runId"])==env.get("ORIGINAL_RUN_ID"))
    transport=Path(expected["transportPath"]).resolve();need(transport.is_relative_to(root))
    raw,authority=verify_transport(bounded(transport,64*1024),expected,fixed_invoker(env,expected["sourceSha"]))
    # Local bounded JSON pipe, never log raw receipt or credential.
    import base64
    print(json.dumps({"receipt":base64.b64encode(raw).decode(),"authority":authority},separators=(",",":")))
if __name__=="__main__":
    try:main()
    except Exception:print("SERVED_BASELINE_ATTESTATION_HOLD",file=sys.stderr);sys.exit(1)
