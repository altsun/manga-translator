"""Bounded public diagnostic evidence; never returns a security verdict."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

import report

HERE=Path(__file__).resolve().parent
LIMIT=128
ROW_BYTES=65536
# Deliberately narrow recognized public namespace syntax, not a lookup or
# proof that an ID was actually published. Unknown namespaces are hashed.
ID=re.compile(r'(?:GHSA-[23456789cfghjmpqrvwx]{4}-[23456789cfghjmpqrvwx]{4}-[23456789cfghjmpqrvwx]{4}|CVE-[0-9]{4}-[0-9]{4,19})')
HEX=re.compile(r'[0-9a-f]{64}')

def digest(raw):return hashlib.sha256(raw).hexdigest()
def packed(value):return json.dumps(value,sort_keys=True,separators=(',',':')).encode('ascii')
def public_id(value):return isinstance(value,str) and ID.fullmatch(value) is not None

def bounded_rows(rows):
    # Digest includes every row, even if public display is capped.
    ordered=sorted(rows,key=packed)
    shown=[];size=2
    for row in ordered[:LIMIT]:
        n=len(packed(row))+1
        if size+n>ROW_BYTES:break
        shown.append(row);size+=n
    return {'count':len(ordered),'sha256':digest(packed(ordered)),
            'truncated':len(ordered)>len(shown),'rows':shown}

def comparator():
    spec=importlib.util.spec_from_file_location('canonical_coverage',HERE/'npm-coverage.py')
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    return mod

def receipt_evidence(lock_bytes,raw,engine_exit,scope,commit,archive,expected_lock,expected_receipt):
    if (scope not in ('root','uploader') or not re.fullmatch(r'[0-9a-f]{40}',commit) or commit=='0'*40
        or not HEX.fullmatch(archive) or digest(lock_bytes)!=expected_lock or digest(raw)!=expected_receipt):
        raise ValueError('diagnostic identity mismatch')
    pins=report.expected_inventory('package-lock.json',lock_bytes)
    mod=comparator()
    tuples=mod.receipt_matches(raw,pins,engine_exit)
    # Package/version is public and exactly present in the tracked lock.
    # Advisory IDs are only displayed when the closed public syntax passes.
    rows=[{'package':n if len(n)<=214 else None,'version':v if len(v)<=128 else None,
           'tuple_sha256':digest(packed([eco,n,v,a])),
           'id':a if public_id(a) else None,'id_sha256':digest(a.encode('utf-8'))}
           for eco,n,v,a in tuples]
    return {'kind':'scanner-receipt-only-not-advisory-coverage','scope':scope,'commit':commit,
            'archive_sha256':archive,'lock_sha256':expected_lock,'receipt_sha256':expected_receipt,
            'engine_exit':engine_exit,'tuples':bounded_rows(rows)}

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--lock',type=Path,required=True);p.add_argument('--receipt',type=Path,required=True)
    p.add_argument('--engine-exit',type=int,choices=(0,1),required=True)
    p.add_argument('--scope',required=True);p.add_argument('--commit',required=True)
    p.add_argument('--archive-sha256',required=True);p.add_argument('--lock-sha256',required=True)
    p.add_argument('--receipt-sha256',required=True)
    a=p.parse_args()
    try:
        out=receipt_evidence(report.bounded_read(a.lock),report.bounded_read(a.receipt),
            a.engine_exit,a.scope,a.commit,a.archive_sha256,a.lock_sha256,a.receipt_sha256)
    except (OSError,ValueError,UnicodeError,RuntimeError,RecursionError):
        print('SCANNER RECEIPT DIAGNOSTICS UNAVAILABLE')
        return 2
    print(packed(out).decode('ascii'))
    return 0

if __name__=='__main__':raise SystemExit(main())
