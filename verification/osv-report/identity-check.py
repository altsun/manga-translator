"""Fail-closed npm name/PURL identity guard; no matching or scanner execution."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import unquote
import zipfile

import report
import diagnostic

LOCKS={'root':'package-lock.json','uploader':'verification/release-auto-publisher/uploader/package-lock.json'}
MAX_ZIP=512*1024*1024
HEX=re.compile(r'[0-9a-f]{64}')
# Fixed, deliberately incomplete list of distinct OSV ecosystems. Unknown
# spellings are not evidence of irrelevance to npm.
FOREIGN_PURL_TYPES={'Maven':'maven','PyPI':'pypi','Go':'golang','NuGet':'nuget',
                    'RubyGems':'gem','crates.io':'cargo','Packagist':'composer'}
def require(ok,reason):
    if not ok:raise ValueError(reason)
def sha(data):return hashlib.sha256(data).hexdigest()

def decode_purl(value):
    require(isinstance(value,str) and value.startswith('pkg:npm/'),'not an exact npm PURL')
    raw=value[len('pkg:npm/'):]
    require(not re.search(r'%(?![0-9a-fA-F]{2})',raw) and not any(x in raw for x in '?#'),'PURL escape or qualifier')
    name=unquote(raw,encoding='utf-8',errors='strict')
    require(report.NPM_NAME.fullmatch(name) is not None,'noncanonical decoded PURL')
    return name

def classify_identity(record,by_scope):
    require(isinstance(record,dict),'malformed record')
    aid=record.get('id')
    require(isinstance(aid,str) and bool(aid.strip()) and report._osv_timestamp(record.get('modified')),'malformed advisory identity')
    now=dt.datetime.now(dt.timezone.utc)
    require(dt.datetime.fromisoformat(record['modified'])<=now,'future advisory modification')
    if 'withdrawn' in record:
        require(report._osv_timestamp(record['withdrawn']) and
                dt.datetime.fromisoformat(record['withdrawn'])<=now,'malformed or future withdrawal')
    affected=record.get('affected')
    require(isinstance(affected,list) and bool(affected),'unclassifiable affected entries')
    if 'withdrawn' in record:
        return set(),True
    names={scope:{n for n,v in pins} for scope,pins in by_scope.items()}
    folded={scope:{n.casefold() for n in values} for scope,values in names.items()}
    findings=set()
    for entry in affected:
        require(isinstance(entry,dict),'malformed affected entry')
        pkg=entry.get('package')
        if pkg is None:
            # A repository-only entry cannot be mapped to an npm lock. Never
            # infer irrelevance merely because another affected entry has a name.
            findings.add(('both','unscoped-affected-entry'))
            continue
        require(isinstance(pkg,dict),'malformed package')
        eco=pkg.get('ecosystem');name=pkg.get('name')
        require(isinstance(eco,str) and bool(eco) and isinstance(name,str) and bool(name),'unclassifiable package identity')
        purl=pkg.get('purl')
        if eco!='npm':
            if eco not in FOREIGN_PURL_TYPES:
                findings.add(('both','nonexact-npm-ecosystem'))
            if 'purl' in pkg:
                # Only a canonical matching foreign type and name can exclude
                # the entry; unknown type, npm, malformed escapes, qualifiers
                # or conflicting names are not silently dropped.
                kind=FOREIGN_PURL_TYPES.get(eco)
                prefix='pkg:'+kind+'/' if kind else ''
                foreign_name=name.replace(':','/',1) if eco=='Maven' else name
                try:
                    valid=(bool(prefix) and isinstance(purl,str) and purl.startswith(prefix)
                           and not re.search(r'%(?![0-9a-fA-F]{2})',purl)
                           and not any(c in purl for c in '?#')
                           and unquote(purl[len(prefix):],encoding='utf-8',errors='strict')==foreign_name)
                except UnicodeError:
                    valid=False
                if not valid:findings.add(('both','contradictory-ecosystem-purl'))
            continue
        target_scopes={scope for scope,values in folded.items() if name.casefold() in values}
        if report.NPM_NAME.fullmatch(name) is None:
            if target_scopes:
                for scope in target_scopes:findings.add((scope,'nonexact-npm-name'))
            else:
                findings.add(('both','unclassifiable-npm-name'))
        for scope in target_scopes:
            if name not in names[scope]:findings.add((scope,'casefold-alias'))
        if 'purl' in pkg:
            try:decoded=decode_purl(purl)
            except (ValueError,UnicodeError):
                findings.add(('both','unclassifiable-npm-purl'))
                continue
            purl_scopes={scope for scope,values in folded.items() if decoded.casefold() in values}
            if decoded!=name:
                # With conflicting identities, do not guess which is authoritative.
                for scope in target_scopes|purl_scopes or {'both'}:
                    findings.add((scope,'name-purl-conflict'))
    return findings,False

def evaluate(archive,by_scope,diagnostics=None):
    require(set(by_scope)==set(LOCKS) and all(by_scope.values()),'both nonempty lock inventories required')
    counts={'records':0,'withdrawn':0,'unresolved_records':0,'members':0}
    ids=set();reasons={}
    with zipfile.ZipFile(archive) as z:
        infos=z.infolist()
        require(0<len(infos)<=report.MAX_DB_MEMBERS and
                sum(i.file_size for i in infos)<=report.MAX_DB_EXPANDED and
                len({i.filename for i in infos})==len(infos),'invalid archive inventory')
        counts['members']=len(infos)
        for info in infos:
            name=info.filename
            require(not name.startswith(('/', '\\')) and '\\' not in name and ':' not in name
                    and all(x not in ('','.', '..') for x in name.rstrip('/').split('/')),
                    'unsafe archive member identity')
            if info.is_dir():continue
            require(info.filename.endswith('.json') and 0<info.file_size<=report.MAX_ADVISORY,
                    'unclassifiable archive member')
            with z.open(info) as f:raw=f.read(report.MAX_ADVISORY+1)
            require(len(raw)==info.file_size,'advisory byte count mismatch')
            record=json.loads(raw.decode('utf-8'),object_pairs_hook=report._unique_object,parse_constant=report._reject_constant)
            findings,withdrawn=classify_identity(record,by_scope)
            aid=record['id']
            require(aid not in ids,'duplicate advisory identity')
            ids.add(aid);counts['records']+=1
            counts['withdrawn']+=int(withdrawn)
            if findings:
                counts['unresolved_records']+=1
                if diagnostics is not None:
                    diagnostics.append({'id':aid if diagnostic.public_id(aid) else None,
                        'id_sha256':sha(aid.encode('utf-8')),'record_sha256':sha(raw),
                        'reasons':sorted(scope+':'+reason for scope,reason in findings)})
                for scope,reason in findings:
                    key=scope+':'+reason
                    reasons[key]=reasons.get(key,0)+1
    require(counts['records']>0,'empty archive records')
    return counts,dict(sorted(reasons.items()))
def run(commit,archive,expected,diagnostic_file=None):
    require(re.fullmatch(r'[0-9a-f]{40}',commit) is not None and commit!='0'*40 and HEX.fullmatch(expected),'invalid identity input')
    require(subprocess.check_output(['git','rev-parse','HEAD']).decode().strip()==commit,'checkout mismatch')
    pins={};lock_hashes={}
    for scope,path in LOCKS.items():
        mode=subprocess.check_output(['git','ls-tree',commit,'--',path]).split()
        require(bool(mode) and mode[0]==b'100644','tracked mode mismatch')
        raw=subprocess.check_output(['git','show',commit+':'+path])
        require(0<len(raw)<=report.MAX_RECEIPT,'invalid lock byte count')
        pins[scope]=report.expected_inventory('package-lock.json',raw)
        lock_hashes[scope]=sha(raw)
    with Path(archive).open('rb') as f:
        f.seek(0,2);require(0<f.tell()<=MAX_ZIP,'archive byte cap')
        f.seek(0);require(hashlib.file_digest(f,'sha256').hexdigest()==expected,'archive digest mismatch')
        diagnostics=[]
        f.seek(0);counts,reasons=evaluate(f,pins,diagnostics)
    if diagnostic_file is not None:
        evidence={'kind':'unresolved-identity-only','commit':commit,'archive_sha256':expected,
                  'lock_sha256':lock_hashes,'records':counts['records'],
                  'unresolved':diagnostic.bounded_rows(diagnostics)}
        with Path(diagnostic_file).open('xb') as out:out.write(diagnostic.packed(evidence)+b'\n')
    state='IDENTITY GUARD HOLD' if reasons else 'IDENTITY GUARD PASS'
    return (f"{state}; commit={commit}; archive-sha256={expected}; root-lock-sha256={lock_hashes['root']}; "
            f"uploader-lock-sha256={lock_hashes['uploader']}; root-pairs={len(pins['root'])}; "
            f"uploader-pairs={len(pins['uploader'])}; records={counts['records']}; "
            f"unresolved={counts['unresolved_records']}; reasons={json.dumps(reasons,sort_keys=True,separators=(',',':'))}"),2 if reasons else 0
def main():
    p=argparse.ArgumentParser()
    p.add_argument('--commit',required=True);p.add_argument('--archive',required=True);p.add_argument('--archive-sha256',required=True)
    p.add_argument('--diagnostic-file',type=Path)
    a=p.parse_args()
    try:message,code=run(a.commit,a.archive,a.archive_sha256,a.diagnostic_file)
    except (OSError,ValueError,UnicodeError,RuntimeError,RecursionError,zipfile.BadZipFile,subprocess.CalledProcessError):
        message,code='IDENTITY GUARD HOLD (invalid or incomplete input)',2
    print(message)
    return code
if __name__=='__main__':sys.exit(main())
