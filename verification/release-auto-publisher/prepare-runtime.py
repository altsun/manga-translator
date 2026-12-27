"""Inert hosted read-only preparation bridge. No deployment or provider API.

The reviewed future publisher supplies only bounded provider observations
captured by its fixed transport. This bridge verifies real GitHub attestations
using the exact pinned official executable, stages only exact candidate bytes,
and emits normalized receipts. No application execution.
"""
import hashlib
from datetime import datetime, timezone
import importlib.util
import json
import os
from pathlib import Path
import re
import resource
import stat
import subprocess
import sys
import tempfile
import urllib.request
import urllib.error
import ssl

spec=importlib.util.spec_from_file_location("release_prepare",Path(__file__).resolve().with_name("prepare-candidate.py"))
prepare=importlib.util.module_from_spec(spec);spec.loader.exec_module(prepare)
prior=prepare.baseline
need=prior.need
# Official release archive pinned in credential-free setup; executable identity
# must additionally be supplied by a reviewed static manifest, not job input.
GH_VERSION="2.108.0"
GH_ARCHIVE_SHA="09e70fd99387e52be0194131aafbac111d3404970ccc0a936f77654bba5f691e"
GH_EXECUTABLE_SHA="2b97bfda7384af0f6015b4dbe90e5179e85d875e0f074d83b29a38c62ac11bba"

def read_bounded(path,size):
    path=Path(path);info=path.lstat()
    need(stat.S_ISREG(info.st_mode) and info.st_nlink==1 and info.st_size<=size and path.resolve()==path,"Invalid bounded file")
    with path.open("rb") as f: data=f.read(size+1)
    need(len(data)==info.st_size,"File changed while read")
    return data

def hosted(env):
    need(env.get("GITHUB_REPOSITORY")=="altsun/manga-translator" and env.get("GITHUB_REPOSITORY_ID")=="1469579118" and
         env.get("GITHUB_EVENT_NAME")=="push" and env.get("GITHUB_REF")=="refs/heads/fork-main" and
         env.get("GITHUB_REF_PROTECTED")=="true" and env.get("GITHUB_RUN_ATTEMPT")=="1" and
         env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("MANGA_RELEASE_AUTOMATION_ENABLED")=="true" and
         prior.oid(env.get("GITHUB_SHA")) and re.fullmatch(r"[1-9][0-9]*",env.get("GITHUB_RUN_ID","")),
         "Unsupported hosted release context")
    need(isinstance(env.get("GH_TOKEN"),str) and 16<=len(env["GH_TOKEN"])<=4096,"Missing read-only GitHub token")
    return int(env["GITHUB_RUN_ID"])

def gh_invoker(env,expected_binary_sha):
    root=Path(env["RUNNER_TEMP"]).resolve()
    executable=root/"manga-release-toolchain"/"gh_2.108.0_linux_amd64"/"bin"/"gh"
    need(expected_binary_sha==GH_EXECUTABLE_SHA and
         hashlib.sha256(read_bounded(executable,100*1024*1024)).hexdigest()==expected_binary_sha,
         "Official gh executable identity not established")
    def limits():
        resource.setrlimit(resource.RLIMIT_FSIZE,(4*1024*1024,4*1024*1024))
    def invoke(args):
        # Strict argv is generated inside prior.verify_attestation; no arbitrary
        # GitHub CLI command, shell, or untrusted response in argv.
        need(args[:2]==["attestation","verify"] and args[3:]==prior.gh_argv(Path(args[2]),args[args.index("--source-digest")+1])[3:],
             "Wrong fixed attestation verification argv")
        need(hashlib.sha256(read_bounded(executable,100*1024*1024)).hexdigest()==expected_binary_sha,"gh executable changed")
        with tempfile.TemporaryDirectory() as d:
            safe_env={"PATH":"/usr/bin:/bin","HOME":d,"GH_CONFIG_DIR":d,"GH_TOKEN":env["GH_TOKEN"],
                      "GH_PROMPT_DISABLED":"1","GH_NO_UPDATE_NOTIFIER":"1","NO_COLOR":"1","LC_ALL":"C"}
            with tempfile.TemporaryFile() as out,tempfile.TemporaryFile() as err:
                process=subprocess.run([str(executable),*args],cwd=d,env=safe_env,stdin=subprocess.DEVNULL,
                    stdout=out,stderr=err,timeout=90,preexec_fn=limits,check=False)
                out.seek(0);data=out.read(4*1024*1024+1)
                need(len(data)<=4*1024*1024,"Official verifier output exceeds bound")
            return subprocess.CompletedProcess(args,process.returncode,data,b"")
    return invoke

# Cloudflare Pages recommends a truthful application identity instead of
# the library default. This is not a browser identity or alternate route.
PUBLIC_READER_USER_AGENT="MangaTranslator-ReleaseVerifier/1.0"

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("Public asset redirected")

def public_reader(origin,name,limit):
    # Python never receives a Pages token. Explicitly ignore proxies and do
    # not send cookies, auth, redirects, or arbitrary URLs.
    need(origin==prior.ORIGIN or re.fullmatch(r"https://[a-f0-9]+\.manga-translator-altsun\.pages\.dev",origin),
         "Unknown public origin")
    need(name=="index.html" or re.fullmatch(r"(src|vendor)/[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}",name),
         "Unknown asset path")
    target=origin+("/" if name=="index.html" else "/"+name)
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect(),
                                      urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    request=urllib.request.Request(target,method="GET",headers={"Accept-Encoding":"identity","Cache-Control":"no-cache","User-Agent":PUBLIC_READER_USER_AGENT})
    with opener.open(request,timeout=8) as response:
        need(response.status==200 and response.geturl()==target,"Public asset observation failed")
        length=response.headers.get("Content-Length")
        need(length is None or re.fullmatch(r"[0-9]+",length) and int(length)<=limit,"Public asset response exceeds bound")
        data=response.read(limit+1)
        need(len(data)<=limit,"Public asset response exceeds bound")
        return {"url":target,"status":response.status,"bytes":data,"headers":{
            "cross-origin-opener-policy":response.headers.get("Cross-Origin-Opener-Policy"),
            "cross-origin-embedder-policy":response.headers.get("Cross-Origin-Embedder-Policy")}}

# Fixed bridge phase/category vocabulary mirrored by diagnostics.mjs. No
# exception string, stack, response, path, argument, env or subprocess output
# is included. Unknown/untrusted values reduce to a fixed internal category.
BRIDGE_PHASES=frozenset(("HOSTED_CONTEXT","REQUEST","GH_TOOLCHAIN","SOURCE_INVENTORY",
    "PRIOR_PUBLIC_BYTES","PRIOR_ATTESTATION","CANDIDATE_TRANSPORT","CANDIDATE_ATTESTATION","MATERIALIZATION"))
CATEGORIES=frozenset(("IDENTITY","REQUEST","HTTP_4XX","HTTP_5XX","HTTP_OTHER","MALFORMED_RESPONSE",
    "PROVIDER_REJECTED","MISSING_SET_NONEMPTY","ASSET_TRANSPORT","TOOLCHAIN","ATTESTATION","MATERIALIZATION","INTERNAL"))

class BridgeDiagnostic:
    def __init__(self):
        self.phase="HOSTED_CONTEXT";self.category="IDENTITY"
        self.public_http=None
    def mark(self,phase,category="INTERNAL"):
        self.public_http=None
        self.phase=phase if phase in BRIDGE_PHASES else "HOSTED_CONTEXT"
        self.category=category if phase in BRIDGE_PHASES and category in CATEGORIES else "INTERNAL"
    def correlate_public_reader(self, reader, clock=lambda: datetime.now(timezone.utc)):
        # The existing reconstruct() reads each sorted public path once at
        # canonical then immutable origin (maximum 127 public members).
        # Correlation is observation-only; never retry, read error bodies or
        # headers, or change the reader's exception/admission behavior.
        calls=0
        def observed(origin,name,limit):
            nonlocal calls
            ordinal=calls;calls+=1
            try:
                return reader(origin,name,limit)
            except urllib.error.HTTPError as error:
                try:
                    label="canonical" if origin==prior.ORIGIN else "immutable" if re.fullmatch(r"https://[a-f0-9]+\.manga-translator-altsun\.pages\.dev",origin) else None
                    if self.phase=="PRIOR_PUBLIC_BYTES" and ordinal<254 and label==("canonical" if ordinal%2==0 else "immutable") and type(error.code) is int and 100<=error.code<=599:
                        instant=clock()
                        if isinstance(instant,datetime) and instant.utcoffset()==timezone.utc.utcoffset(None):
                            stamp=instant.isoformat(timespec="milliseconds").replace("+00:00","Z")
                            self.public_http=(error,{"at":stamp,"inventoryIndex":ordinal//2,"origin":label,"status":error.code})
                except Exception:
                    pass  # Diagnostic failure cannot replace the original refusal.
                raise
        return observed
    def hold(self,error):
        category=self.category
        if isinstance(error,urllib.error.HTTPError):
            code=error.code
            category="HTTP_4XX" if type(code) is int and 400<=code<500 else "HTTP_5XX" if type(code) is int and 500<=code<600 else "HTTP_OTHER"
        elif isinstance(error,(urllib.error.URLError,TimeoutError)):
            category="REQUEST"
        elif isinstance(error,json.JSONDecodeError):
            category="MALFORMED_RESPONSE"
        receipt={"schema":"manga-release-diagnostic-v1","phase":self.phase,"category":category}
        if self.public_http is not None and self.public_http[0] is error and self.phase=="PRIOR_PUBLIC_BYTES":
            receipt.update(schema="manga-release-diagnostic-v2",http=self.public_http[1])
        return receipt

def main(diagnostic):
    # No actual invocation in this repository; this entrypoint deliberately
    # refuses outside the exact reviewed hosted job context.
    diagnostic.mark("HOSTED_CONTEXT","IDENTITY")
    env=os.environ;run=hosted(env)
    diagnostic.mark("REQUEST","MALFORMED_RESPONSE")
    from argparse import ArgumentParser
    class QuietParser(ArgumentParser):
        def error(self,_message):raise ValueError("Invalid fixed bridge arguments")
    parser=QuietParser(add_help=False)
    parser.add_argument("--mode",choices=("candidate","prior"),required=True)
    parser.add_argument("--request",type=Path,required=True)
    parser.add_argument("--binary-sha",required=True)
    args=parser.parse_args()
    runner=Path(env["RUNNER_TEMP"]).resolve()
    request_path=args.request.resolve()
    need(request_path.is_relative_to(runner),"Preparation request outside runner scratch")
    request=json.loads(read_bounded(request_path,512*1024))
    diagnostic.mark("GH_TOOLCHAIN","TOOLCHAIN")
    invoke=gh_invoker(env,args.binary_sha)
    diagnostic.mark("SOURCE_INVENTORY","IDENTITY")
    source=prior.Source(Path.cwd(),env["GITHUB_SHA"])
    need(source.tree==request["sourceTree"] and request["runId"]==run,"Exact current run handoff differs")
    if args.mode=="candidate":
        diagnostic.mark("CANDIDATE_TRANSPORT","ASSET_TRANSPORT")
        stage=Path(request["stage"]).resolve()
        zip_path=Path(request["transportPath"]).resolve()
        need(stage.is_relative_to(runner) and zip_path.is_relative_to(runner),"Candidate material outside runner scratch")
        receipt=prepare.prepare_candidate(source,run,request["sourceTree"],request["version"],
            read_bounded(zip_path,34*1024*1024),request["transportSha"],request["subjectSha"],stage,invoke,diagnostic.mark)
    else:
        diagnostic.mark("SOURCE_INVENTORY","IDENTITY")
        previous=prior.Source(Path.cwd(),request["baselineSha"],env["GITHUB_SHA"])
        receipt=prior.reconstruct(previous,request["canonical"],request["immutable"],diagnostic.correlate_public_reader(public_reader),None,invoke,diagnostic.mark)
        need(receipt["version"]==request["baselineVersion"],"Proposed baseline version differs")
        # Provider canonical recheck is performed in the token-bearing JS
        # boundary; this subprocess has no Cloudflare token and cannot fake it.
        need(receipt["providerRecheckRequired"] is True,"Unexpected provider authority")
    print(json.dumps(receipt,sort_keys=True))

def run_bridge(run=main,emit=lambda text:print(text,file=sys.stderr)):
    diagnostic=BridgeDiagnostic()
    try:
        run(diagnostic)
        return True
    except Exception as error:
        emit(json.dumps(diagnostic.hold(error),separators=(",",":"),sort_keys=True))
        return False

if __name__=="__main__":
    sys.exit(0 if run_bridge() else 1)
