"""Actual bridge entrypoint safe output witness, synthetic faults only."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import urllib.error

p=Path(__file__).resolve().with_name("prepare-runtime.py")
spec=importlib.util.spec_from_file_location("runtime",p)
runtime=importlib.util.module_from_spec(spec);spec.loader.exec_module(runtime)
canary="fixture-secret-not-real-123456789"
def need(b):
    if not b: raise RuntimeError("diagnostic receipt mismatch")
def run(phase,category,error,expected):
    def fail(diagnostic):
        diagnostic.mark(phase,category)
        raise error
    lines=[]
    need(runtime.run_bridge(fail,lines.append) is False and len(lines)==1)
    need(canary not in lines[0] and json.loads(lines[0])=={"schema":"manga-release-diagnostic-v1","phase":expected[0],"category":expected[1]})
phases=("HOSTED_CONTEXT","REQUEST","GH_TOOLCHAIN","SOURCE_INVENTORY","PRIOR_PUBLIC_BYTES","PRIOR_ATTESTATION",
        "CANDIDATE_TRANSPORT","CANDIDATE_ATTESTATION","MATERIALIZATION")
for phase in phases:run(phase,"IDENTITY",ValueError(canary),(phase,"IDENTITY"))
run("PRIOR_PUBLIC_BYTES","ASSET_TRANSPORT",urllib.error.HTTPError("https://fixture.invalid/"+canary,403,canary,{},None),("PRIOR_PUBLIC_BYTES","HTTP_4XX"))
run("PRIOR_PUBLIC_BYTES","ASSET_TRANSPORT",urllib.error.HTTPError("https://fixture.invalid/"+canary,503,canary,{},None),("PRIOR_PUBLIC_BYTES","HTTP_5XX"))
run("PRIOR_PUBLIC_BYTES","ASSET_TRANSPORT",urllib.error.URLError(canary),("PRIOR_PUBLIC_BYTES","REQUEST"))
run("REQUEST","IDENTITY",json.JSONDecodeError(canary,canary,0),("REQUEST","MALFORMED_RESPONSE"))
run(canary,canary,ValueError(canary),("HOSTED_CONTEXT","INTERNAL"))
env={"PATH":os.environ.get("PATH",""),"PYTHONDONTWRITEBYTECODE":"1","GH_TOKEN":canary,"CLOUDFLARE_API_TOKEN":canary}
command=[sys.executable,"-B"]+(["-O"] if sys.flags.optimize else [])+[str(p),"--invalid",canary]
for qualified in (False,True):
    if qualified:
        env.update(GITHUB_REPOSITORY="altsun/manga-translator",GITHUB_REPOSITORY_ID="1469579118",GITHUB_EVENT_NAME="push",
            GITHUB_REF="refs/heads/fork-main",GITHUB_REF_PROTECTED="true",GITHUB_RUN_ATTEMPT="1",RUNNER_ENVIRONMENT="github-hosted",
            MANGA_RELEASE_AUTOMATION_ENABLED="true",GITHUB_SHA="a"*40,GITHUB_RUN_ID="1")
    r=subprocess.run(command,env=env,capture_output=True,timeout=15,check=False)
    expected={"schema":"manga-release-diagnostic-v1","phase":"REQUEST" if qualified else "HOSTED_CONTEXT",
              "category":"MALFORMED_RESPONSE" if qualified else "IDENTITY"}
    need(r.returncode==1 and r.stdout==b"" and canary.encode() not in r.stderr and json.loads(r.stderr)==expected)
print(json.dumps({"phases":len(phases),"controls":5,"cli":2},sort_keys=True))
