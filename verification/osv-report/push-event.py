# Exact public push authority: standalone CLI and identical pre-checkout body.
import json
import os
from pathlib import Path
import re
import sys

MAX_EVENT=4*1024*1024

def unique(pairs):
    out={}
    for k,v in pairs:
        if k in out:raise ValueError('duplicate key')
        out[k]=v
    return out

def reject_constant(value):
    raise ValueError('non-JSON constant')

def admitted(env,event):
    sha=env.get('GITHUB_SHA','')
    if (env.get('GITHUB_REPOSITORY')!='altsun/manga-translator' or
        env.get('GITHUB_REF')!='refs/heads/fork-main' or
        env.get('GITHUB_EVENT_NAME')!='push' or
        not re.fullmatch(r'[0-9a-f]{40}',sha) or sha=='0'*40 or
        not isinstance(event,dict)):return False
    repo=event.get('repository')
    if not isinstance(repo,dict):return False
    owner=repo.get('owner')
    return (event.get('ref')=='refs/heads/fork-main' and event.get('after')==sha and
            event.get('deleted') is False and event.get('forced') is False and
            repo.get('full_name')=='altsun/manga-translator' and
            type(repo.get('id')) is int and repo['id']==1469579118 and
            repo.get('private') is False and repo.get('visibility','public')=='public' and
            repo.get('fork') is True and isinstance(owner,dict) and
            owner.get('login')=='altsun' and type(owner.get('id')) is int and owner['id']==23631165)

def main():
    try:
        with Path(os.environ['GITHUB_EVENT_PATH']).open('rb') as f:
            raw=f.read(MAX_EVENT+1)
        if not 0<len(raw)<=MAX_EVENT:raise ValueError('event size')
        event=json.loads(raw.decode('utf-8'),object_pairs_hook=unique,parse_constant=reject_constant)
        if not admitted(os.environ,event):raise ValueError('event identity')
    except (OSError,KeyError,ValueError,UnicodeError,RecursionError):
        print('NOT SCANNED (invalid public push event)')
        return 2
    return 0

if __name__=='__main__':sys.exit(main())
