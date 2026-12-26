"""Install only the pinned official gh binary into fresh private scratch.

This setup has no provider/GitHub token or application execution. Local
--archive is the offline witness; default fetch is only the exact approved
official GitHub release asset in a later hosted workflow.
"""
import argparse
import hashlib
import io
import os
from pathlib import Path
import re
import ssl
import tarfile
import urllib.request
from urllib.parse import urlsplit

URL="https://github.com/cli/cli/releases/download/v2.108.0/gh_2.108.0_linux_amd64.tar.gz"
SIZE=15257291
ARCHIVE_SHA="09e70fd99387e52be0194131aafbac111d3404970ccc0a936f77654bba5f691e"
BINARY_SHA="2b97bfda7384af0f6015b4dbe90e5179e85d875e0f074d83b29a38c62ac11bba"
MEMBER="gh_2.108.0_linux_amd64/bin/gh"
MAX_BINARY=100*1024*1024

def need(ok,reason):
    if not ok:raise RuntimeError(reason)
def sha(data):return hashlib.sha256(data).hexdigest()
class OfficialRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections=2
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        u=urlsplit(newurl)
        need(u.scheme=="https" and u.hostname=="release-assets.githubusercontent.com" and
             u.port is None and not u.username and not u.password and not u.fragment,"Unexpected official asset redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)
def download():
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),OfficialRedirect(),
        urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    with opener.open(urllib.request.Request(URL,method="GET"),timeout=60) as r:
        need(r.status==200 and urlsplit(r.geturl()).hostname in ("github.com","release-assets.githubusercontent.com"),"Wrong official asset response")
        return r.read(SIZE+1)
def install(data,target):
    need(type(data) is bytes and len(data)==SIZE and sha(data)==ARCHIVE_SHA,"Official archive identity mismatch")
    with tarfile.open(fileobj=io.BytesIO(data),mode="r:gz") as archive:
        matches=[]
        for entry in archive:
            if entry.name==MEMBER:
                need(entry.type==tarfile.REGTYPE and 0<entry.size<=MAX_BINARY,"Invalid executable member")
                matches.append(entry)
        need(len(matches)==1,"Missing or duplicate executable member")
        with archive.extractfile(matches[0]) as f: binary=f.read(MAX_BINARY+1)
    need(len(binary)==matches[0].size and sha(binary)==BINARY_SHA,"Official executable identity mismatch")
    target.mkdir(mode=0o700)
    dest=target/MEMBER;dest.parent.mkdir(parents=True,mode=0o700)
    with dest.open("xb") as f:f.write(binary)
    dest.chmod(0o700)
    return dest

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--archive",type=Path)
    p.add_argument("--target",type=Path,required=True)
    a=p.parse_args()
    need(not any(os.environ.get(k) for k in ("GH_TOKEN","GITHUB_TOKEN","CLOUDFLARE_API_TOKEN")),"Credential-free setup required")
    if a.archive:
        with a.archive.open("rb") as f:data=f.read(SIZE+1)
    else:data=download()
    dest=install(data,a.target)
    print("Pinned official gh executable installed; SHA256 "+sha(dest.read_bytes()))
if __name__=="__main__":main()
