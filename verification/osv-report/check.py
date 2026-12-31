"""Offline fixed two-lock routing and coverage integration proof; no scanner."""
import hashlib
import copy
import textwrap
import importlib.util
import itertools
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import zipfile
import warnings

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
WF=ROOT/'.github/workflows/osv-dependency-report.yml'
RUN=HERE/'run-main.sh'
BASE_LOCKS={
 'root':'package-lock.json',
 'uploader':'verification/release-auto-publisher/uploader/package-lock.json',
}
PATHS=tuple(BASE_LOCKS.values())+('.github/workflows/osv-dependency-report.yml',
 'verification/osv-report/run-main.sh','verification/osv-report/check.py','verification/osv-report/push-event.py',
 'verification/osv-report/report.py','verification/osv-report/npm-coverage.py',
 'verification/osv-report/identity-check.py','verification/osv-report/diagnostic.py',
 'verification/osv-report/test-npm-coverage.py')
PINS={
 'report.py':'0937370bf9bb5bc9a8dd8a38ed41308838a83a0cfac4bcf376043500c10aca25',
 'npm-coverage.py':'f5982da407d8aa92cc691e66fb54384495bd327ada76bcdc6f43c42e572afea9',
 'test-npm-coverage.py':'35a6fcf4fdce2ed64d15130eafdd47447e963252fda3d6650fca68aef7a97c81',
 'UPSTREAM-LICENSE':'71b002e637e5e4cecc0cad3e2582217cf3f584135d1507b89dcb78e254531d28',
}
IMAGE='ghcr.io/google/osv-scanner:v2.8.0@sha256:50fc3820dc8119bb4475c8d2ae4a0c9483b66335595a9e0efa4dad230faa5b90'
NO='NO MATCHES (ADVISORY MATCH COVERAGE UNVERIFIED)'
AGREE='TUPLE AGREEMENT FOR SUPPLIED SNAPSHOT; commit=synthetic'
def need(test,reason):
    if not test:raise ValueError(reason)
def count_once(s,x):
    need(s.count(x)==1,'missing or repeated anchor: '+x)
def section(s,name):
    start='# '+name+'_BEGIN\n';end='# '+name+'_END\n'
    count_once(s,start);count_once(s,end)
    return s.split(start,1)[1].split(end,1)[0]
def verify_sources(w,r):
    # Routing paths: exact literal list for both events; no schedule/manual.
    on=w.split('permissions:\n',1)[0]
    expected='name: OSV npm dependency report (advisory)\non:\n'
    for event in ('pull_request','push'):
        expected+=f'  {event}:\n    branches: [fork-main]\n    paths:\n'
        expected+=''.join(f"      - '{p}'\n" for p in PATHS)
    need(on==expected,'event/path widening or missing scope')
    count_once(w,'permissions:\n  contents: read\n')
    count_once(w,"if: github.repository == 'altsun/manga-translator' && github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository")
    count_once(w,"if: github.repository == 'altsun/manga-translator' && github.event_name == 'push' && github.ref == 'refs/heads/fork-main'")
    count_once(w,'cancel-in-progress: false')
    count_once(w,'runs-on: ubuntu-24.04\n    timeout-minutes: 20')
    need(w.count('uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1')==2 and w.count('persist-credentials: false')==2,'checkout provenance')
    count_once(w,'ref: ${{ github.sha }}')
    start="          python3 -B - <<'PY'\n";end='          PY\n'
    count_once(w,start);count_once(w,end)
    embedded=textwrap.dedent(w.split(start,1)[1].split(end,1)[0])
    need(embedded==(HERE/'push-event.py').read_text(encoding='utf-8'),'event guard source mismatch')
    count_once(r,'python3 -B verification/osv-report/push-event.py || exit 2')
    need(r.index('python3 -B verification/osv-report/push-event.py')<r.index('commit=$(git rev-parse HEAD)'),'event check before effects')
    report=w.split('\n  report:\n',1)[1]
    need(report.index('Require exact fork-main push before checkout')<report.index('actions/checkout@')<report.index('run: bash verification/osv-report/run-main.sh'),'precheckout/runner order')
    need(w.count('python3 -B verification/osv-report/check.py')==2 and w.count('python3 -B verification/osv-report/test-npm-coverage.py')==2,'fixture proof omitted')
    count_once(w,'run: bash verification/osv-report/run-main.sh')
    need('run-main.sh' not in w.split('\n  report:\n',1)[0].split('\n  fixture:\n',1)[1],'live scanner in fixture')
    need(not any(x in w for x in ('secrets.','id-token:','pull_request_target','upload-artifact','workflow_dispatch','schedule:')),'unapproved workflow capabilities')
    need(r.startswith('#!/usr/bin/env bash\nset -euo pipefail\numask 077\n'),'runtime safety')
    need(r.index('# ADMISSION_END')<r.index('commit=$(git rev-parse HEAD)')<r.index('temp=$(mktemp -d)')<r.index('curl -q'),'admission before effects')
    for x in (f"image='{IMAGE}'",'https://osv-vulnerabilities.storage.googleapis.com/npm/all.zip',
      '--proto \'=https\' --max-time 180','--max-filesize 536870912',
      'timeout 120s python3 -B verification/osv-report/report.py db "$headers" "$db" npm',
      'timeout 120s python3 -B verification/osv-report/identity-check.py',
      '--commit "$commit" --archive "$db" --archive-sha256 "$db_sha" --diagnostic-file "$temp/identity.json"',
      'identity_scope_ok "$identity_status" "$identity" "$scope" "$commit" "$db_sha" "$lock_sha"',
      "coverage='NOT VERIFIED (npm advisory identity guard incomplete)'",
      'timeout 180s docker pull --platform=linux/amd64 "$image"',
      'timeout 180s docker run --rm --platform=linux/amd64 --network=none --cap-drop=ALL --read-only',
      '--security-opt=no-new-privileges --user 65534:65534',
      '--mount "type=bind,src=$slot/locks,dst=/locks,readonly"',
      '--mount "type=bind,src=$cache,dst=/db,readonly"',
      'scan source --offline --all-packages --format=json',
      '--lockfile /locks/package-lock.json',
      'tracked="$slot/tracked/package-lock.json"',
      'exported="$slot/locks/package-lock.json"',
      'slot="$temp/$scope"',
      'git ls-tree "$commit" -- "$path"',
      'git show "$commit:$path" >"$tracked"',
      'report.py prepare "$tracked" "$exported"',
      'chmod a-w -- "$exported" "$slot/locks/osv-scanner.toml" "$tracked"',
      'cmp -s "$tracked" "$exported" && [[ "$(git rev-parse HEAD)" == "$commit" ]]',
      '--lock "$exported" --archive "$db" --archive-sha256 "$db_sha"',
      '--receipt "$slot/report.json" --engine-exit "$code" --runner-summary',
      '--lock-sha256 "$lock_sha" --headers "$headers" --stderr-file "$slot/scanner.log"',
      '--commit "$commit" --image "$image"',
      'commit=$commit; image=$image; lock-sha256=$lock_sha; archive-sha256=$db_sha; receipt-sha256=$receipt_sha;',
      'coverage_identity "$coverage" "$commit" "$image" "$lock_sha" "$db_sha" "$receipt_sha"',
      'for scope in root uploader; do',
      'report_scope "$scope" || incomplete=1',
      'exit "$((incomplete * 2))"'):
        count_once(r,x)
    need(r.count('curl ')==1 and r.count('docker run ')==1 and r.count('docker pull ')==1 and r.count('--network=')==1,'unexpected egress or engine path')
    need(r.count('cmp -s "$tracked" "$exported"')==2,'missing lock recheck')
    need('npm install' not in r and 'gh ' not in r and '--location' not in r,'unapproved runner operation')
    for name in ('ADMISSION','SCOPE','VERDICT','IDENTITY','GUARD_RECEIPT','AGGREGATE','CANONICAL_OBSERVATION'):section(r,name)
    for anchor in ('cat -- "$temp/identity.json"','timeout 30s python3 -B verification/osv-report/diagnostic.py',
        'canonical_observation "$coverage_status" "$coverage" "$commit" "$image" "$lock_sha" "$db_sha" "$receipt_sha"',
        '%s canonical comparator: %s'):
        count_once(r,anchor)
    need(r.index('%s canonical comparator: %s')<r.index('if ! identity_scope_ok')<r.index('result_text=$(scope_verdict'),
         'diagnostic/guard/terminal order changed')

def bash_run(text):
    if os.name=='nt':
        program=Path(os.environ.get('ProgramFiles','C:/Program Files'))/'Git/bin/bash.exe'
        need(program.is_file(),'supported native Git Bash missing')
        bash=str(program)
    else:
        bash=shutil.which('bash')
        need(bash is not None,'Bash missing')
    result=subprocess.run([bash,'--noprofile','--norc'],input=text,text=True,capture_output=True,timeout=30,check=False)
    need(result.returncode==0 and not result.stderr,'inert Bash control failed')
    return result.stdout.splitlines()

def admission_worlds(r):
    guard=section(r,'ADMISSION')
    worlds=list(itertools.product(('altsun/manga-translator','altsun/Manga-Translator','fork/manga-translator'),
       ('refs/heads/fork-main','refs/heads/main','refs/pull/1/merge'),
       ('push','workflow_dispatch','pull_request','schedule'),('a'*40,'A'*40,'a'*39),('', 'extra')))
    lines=['set +e']
    expected=[]
    for repo,ref,event,sha,arg in worlds:
        env='; '.join('export '+k+'='+shlex.quote(v) for k,v in
            zip(('GITHUB_REPOSITORY','GITHUB_REF','GITHUB_EVENT_NAME','GITHUB_SHA'),(repo,ref,event,sha)))
        lines+=['('+env+'; set -- '+(shlex.quote(arg) if arg else '')+'\n'+guard+') >/dev/null; printf "%s\\n" "$?"']
        expected.append(0 if (repo,ref,event,sha,arg)==('altsun/manga-translator','refs/heads/fork-main','push','a'*40,'') else 2)
    actual=list(map(int,bash_run('\n'.join(lines)+'\n')))
    need(len(actual)==len(expected),'admission output count')
    fp=sum(a==0 and e!=0 for a,e in zip(actual,expected));fn=sum(a!=0 and e==0 for a,e in zip(actual,expected))
    need(actual==expected,'admission oracle mismatch')
    return len(worlds),fp,fn

def guard_mutants(r):
    mutants=(
        ('"$#" == 0','"$#" -ge 0'),
        ('"${GITHUB_REPOSITORY-}" == altsun/manga-translator','-n "${GITHUB_REPOSITORY-}"'),
        ('"${GITHUB_REF-}" == refs/heads/fork-main','-n "${GITHUB_REF-}"'),
        ('"${GITHUB_EVENT_NAME-}" == push','-n "${GITHUB_EVENT_NAME-}"'),
        ('"${GITHUB_SHA-}" =~ ^[0-9a-f]{40}$','-n "${GITHUB_SHA-}"'),
    )
    for old,new in mutants:
        need(r.count(old)==1,'guard mutation anchor')
        changed=r.replace(old,new)
        try: admission_worlds(changed)
        except ValueError as e:need(str(e)=='admission oracle mismatch','mutation failed for wrong reason')
        else:raise ValueError('guard omission survived')
        # Nonvacuity: the genuine valid entry still succeeds.
        valid='export GITHUB_REPOSITORY=altsun/manga-translator GITHUB_REF=refs/heads/fork-main GITHUB_EVENT_NAME=push GITHUB_SHA='+'a'*40+'\nset --\n'+section(changed,'ADMISSION')+'\nprintf "valid\\n"\n'
        need(bash_run(valid)==['valid'],'guard mutation vacuous')
    return len(mutants)

def verdict_worlds(r):
    fn=section(r,'VERDICT')
    worlds=list(itertools.product((0,2), (AGREE,'NOT VERIFIED (synthetic)'), (0,2), (0,1,2), (NO,'FINDINGS','NOT SCANNED')))
    lines=['set +e',fn];expected=[]
    for cov_status,cov,verdict_status,code,verdict in worlds:
        args=' '.join(shlex.quote(str(x)) for x in (cov_status,cov,verdict_status,code,verdict))
        lines+=['out=$(scope_verdict '+args+'); rc=$?; printf "%s\\t%s\\n" "$rc" "$out"']
        ok=(cov_status,cov)==(0,AGREE) and ((verdict_status,code,verdict)==(2,0,NO) or (verdict_status,code,verdict)==(0,1,'FINDINGS'))
        expected.append((0 if ok else 2,
            'NO KNOWN FINDINGS (same-run npm advisory tuple agreement)' if ok and verdict==NO else
            'FINDINGS' if ok else 'FINDINGS (advisory match coverage unverified)' if verdict=='FINDINGS' else
            NO if verdict==NO else 'NOT SCANNED (scanner or independent receipt incomplete)'))
    actual=[(int(x.split('\t',1)[0]),x.split('\t',1)[1]) for x in bash_run('\n'.join(lines)+'\n')]
    need(actual==expected,'terminal verdict oracle mismatch')
    return len(worlds),sum(a[0]==0 for a in actual)

def scope_controls(r):
    f=section(r,'SCOPE')
    actual=bash_run(f+'\nscope_path root; scope_path uploader; scope_path bogus >/dev/null; printf "%s\\n" "$?"\n')
    need(actual==[BASE_LOCKS['root'],BASE_LOCKS['uploader'],'2'],'fixed scope mapping mismatch')

def identity_controls(r):
    f=section(r,'IDENTITY')
    values=['a'*40,IMAGE,'b'*64,'c'*64,'d'*64]
    prefix='TUPLE AGREEMENT FOR SUPPLIED SNAPSHOT; commit={}; image={}; lock-sha256={}; archive-sha256={}; receipt-sha256={};'.format(*values)
    samples=[prefix]+[prefix.replace(x,'OTHER',1) for x in values]+['NOT VERIFIED']
    args=' '.join(shlex.quote(x) for x in values)
    lines=['set +e',f]
    for sample in samples:
        lines+=['coverage_identity '+shlex.quote(sample)+' '+args+'; printf "%s\\n" "$?"']
    need(bash_run('\n'.join(lines)+'\n')==['0']+['1']*6,'scope identity oracle mismatch')
    return len(samples)

def aggregate_controls(r):
    loop=section(r,'AGGREGATE')
    for root,uploader in itertools.product((0,2),repeat=2):
        stub='report_scope() { printf "%s\\n" "$1"; case "$1" in root) return '+str(root)+' ;; uploader) return '+str(uploader)+' ;; esac; }'
        # Inert shell: only a synthetic stand-in function, never actual scanner.
        text='set +e\n'+stub+'\n('+loop+'); printf "%s\\n" "$?"\n'
        expected=['root','uploader','0' if root==uploader==0 else '2']
        need(bash_run(text)==expected,'aggregate scope oracle mismatch')
    return 4

def guard_receipt_controls(r):
    f=section(r,'GUARD_RECEIPT')
    commit='a'*40;db='b'*64;root='c'*64;uploader='d'*64
    text=(f'IDENTITY GUARD PASS; commit={commit}; archive-sha256={db}; root-lock-sha256={root}; '
        f'uploader-lock-sha256={uploader}; root-pairs=26; uploader-pairs=136; records=12; unresolved=0; reasons={{}}')
    cases=[(0,text,'root',root,0),(0,text,'uploader',uploader,0),
        (0,text,'root',uploader,1),(0,text,'uploader',root,1),(2,text,'root',root,1),
        (0,text+'; root-lock-sha256='+root,'root',root,1),
        (0,text.replace('unresolved=0','unresolved=1'),'root',root,1),
        (0,text.replace('reasons={}','reasons={"root":1}'),'root',root,1),
        (0,text.replace(commit,'e'*40,1),'root',root,1),
        (0,text.replace(db,'e'*64,1),'root',root,1),
        (0,text,'unknown',root,1)]
    lines=['set +e',f]
    for status,msg,scope,lock,expected in cases:
        args=' '.join(shlex.quote(str(x)) for x in (status,msg,scope,commit,db,lock))
        lines+=['identity_scope_ok '+args+'; printf "%s\\n" "$?"']
    need(list(map(int,bash_run('\n'.join(lines)+'\n')))==[x[-1] for x in cases],'identity guard receipt oracle mismatch')
    return len(cases)

def package_guard_controls():
    spec=importlib.util.spec_from_file_location('identity_check',HERE/'identity-check.py')
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    pins={'root':{('synthetic-root','1.0.0'),('@synthetic/root','1.0.0')},'uploader':{('synthetic-uploader','2.0.0')}}
    def p(name,purl=None,eco='npm'):
        d={'ecosystem':eco,'name':name}
        if purl is not None:d['purl']=purl
        return {'package':d}
    def rec(*items,**extra):
        return {'id':'SYNTHETIC-ID','modified':'2026-01-01T00:00:00Z','affected':list(items),**extra}
    cases=[
      (rec(p('synthetic-root','pkg:npm/synthetic-root')),set(),False),
      (rec(p('@synthetic/root','pkg:npm/%40synthetic/root')),set(),False),
      (rec(p('synthetic-uploader')),set(),False),
      (rec(p('unlocked','pkg:npm/unlocked')),set(),False),
      (rec(p('unlocked','pkg:npm/synthetic-root')),{('root','name-purl-conflict')},False),
      (rec(p('synthetic-root','pkg:npm/synthetic-uploader')),{('root','name-purl-conflict'),('uploader','name-purl-conflict')},False),
      (rec(p('Synthetic-root')),{('root','nonexact-npm-name'),('root','casefold-alias')},False),
      (rec(p('synthetic-root','pkg:npm/%GG')),{('both','unclassifiable-npm-purl')},False),
      (rec(p('unlocked','pkg:npm/unlocked?x=y')),{('both','unclassifiable-npm-purl')},False),
      (rec(p('novu/api')),{('both','unclassifiable-npm-name')},False),
      (rec(p('synthetic-uploader',eco='Maven')),set(),False),
      (rec(p('elsewhere','pkg:npm/synthetic-uploader',eco='Maven')),{('both','contradictory-ecosystem-purl')},False),
      (rec(p('unlocked'),{'ranges':[{'type':'GIT'}]}),{('both','unscoped-affected-entry')},False),
      (rec(p('synthetic-root'),{'ranges':[{'type':'GIT'}]}),{('both','unscoped-affected-entry')},False),
      (rec(p('synthetic-root','pkg:npm/foreign'),withdrawn='2026-01-01T00:00:00Z'),set(),True),
      (rec(p('synthetic-root',eco='NPM')),{('both','nonexact-npm-ecosystem')},False),
      (rec(p('elsewhere','pkg:NPM/synthetic-uploader',eco='Maven')),{('both','contradictory-ecosystem-purl')},False),
      (rec(p('synthetic-root',eco='npm ')),{('both','nonexact-npm-ecosystem')},False),
      (rec(p('synthetic-root',eco=' npm')),{('both','nonexact-npm-ecosystem')},False),
      (rec(p('synthetic-uploader',eco='nmp')),{('both','nonexact-npm-ecosystem')},False),
      (rec(p('unlocked',eco='unknown')),{('both','nonexact-npm-ecosystem')},False),
      (rec(p('org.synthetic:artifact','pkg:maven/org.synthetic/artifact',eco='Maven')),set(),False),
      (rec(p('synthetic-root','pkg:pypi/synthetic-root',eco='PyPI')),set(),False),
      (rec(p('synthetic-root','pkg:pypi/other',eco='PyPI')),{('both','contradictory-ecosystem-purl')},False),
      (rec(p('synthetic-root','pkg:maven/synthetic-root',eco='nmp')),{('both','nonexact-npm-ecosystem'),('both','contradictory-ecosystem-purl')},False),
    ]
    for record,findings,retired in cases:
        need(mod.classify_identity(record,pins)==(findings,retired),'identity literal mismatch')
    def rejected(call):
        try:call()
        except (ValueError,UnicodeError):return
        raise ValueError('malformed identity admitted')
    rejected(lambda:mod.classify_identity(rec(),pins))
    rejected(lambda:mod.classify_identity(rec(p('synthetic-root'),withdrawn='9999-01-01T00:00:00Z'),pins))
    rejected(lambda:mod.classify_identity(rec({'package':{'ecosystem':'npm'}}),pins))
    with tempfile.TemporaryDirectory() as d:
        path=Path(d)/'archive.zip'
        with zipfile.ZipFile(path,'w') as z:
            z.writestr('one.json',json.dumps(cases[0][0]))
            z.writestr('two.json',json.dumps({**cases[1][0],'id':'SECOND'}))
        good=mod.evaluate(path,pins)
        need(good[0]['records']==2 and not good[1],'archive coverage positive')
        with zipfile.ZipFile(path,'w') as z:
            z.writestr('one.json',json.dumps(cases[0][0]))
            z.writestr('two.json',json.dumps(cases[0][0]))
        rejected(lambda:mod.evaluate(path,pins))
        with zipfile.ZipFile(path,'w') as z:
            z.writestr('one.json','{"id":"one","id":"two"}')
        rejected(lambda:mod.evaluate(path,pins))
        with zipfile.ZipFile(path,'w') as z:
            z.writestr('../one.json',json.dumps(cases[0][0]))
        rejected(lambda:mod.evaluate(path,pins))
        rejected(lambda:mod.evaluate(path,{'root':pins['root']}))
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            with zipfile.ZipFile(path,'w') as z:
                z.writestr('same.json',json.dumps(cases[0][0]))
                z.writestr('same.json',json.dumps({**cases[0][0],'id':'SECOND'}))
        rejected(lambda:mod.evaluate(path,pins))
    source=(HERE/'identity-check.py').read_text()
    variants=[("findings.add(('both','unscoped-affected-entry'))","pass",12),
              ('if decoded!=name:','if False:',4),
              ("if name not in names[scope]:findings.add((scope,'casefold-alias'))",'if False:pass',6),
              ("findings.add(('both','unclassifiable-npm-name'))",'pass',9),
              ("findings.add(('both','unclassifiable-npm-purl'))",'pass',7),
              ("findings.add(('both','nonexact-npm-ecosystem'))",'pass',15)]
    for old,new,index in variants:
        need(source.count(old)==1,'identity mutant anchor')
        ns={'__name__':'identity_mutant','__file__':str(HERE/'identity-check.py')}
        exec(compile(source.replace(old,new),'<synthetic-identity-mutant>','exec'),ns)
        record,want,retired=cases[index]
        need(ns['classify_identity'](record,pins)!=(want,retired),'identity mutant survived')
        if index==15:
            for bad,want_bad,retired_bad in cases[17:21]:
                need(ns['classify_identity'](bad,pins)!=(want_bad,retired_bad),'unknown ecosystem omission survived')
        need(ns['classify_identity'](cases[0][0],pins)==(set(),False),'identity mutation vacuous')
    with tempfile.TemporaryDirectory() as d:
        path=Path(d)/'identity.zip'
        a=rec(p('synthetic-root',eco='npm '));a['id']='GHSA-2345-cfgh-jmpq';raw=enc(a)
        b=rec(p('synthetic-root',eco='nmp'));b['id']='ghp_SYNTHETICNOTASECRET1234567890'
        with zipfile.ZipFile(path,'w') as z:
            z.writestr('a.json',raw);z.writestr('b.json',enc(b))
            c=rec(p('synthetic-root',eco='nmp'));c['id']='private-customer-record-123'
            d_record=rec(p('synthetic-root',eco='nmp'));d_record['id']='CVE-2026-12345'
            z.writestr('c.json',enc(c));z.writestr('d.json',enc(d_record))
        diagnostics=[]
        actual=mod.evaluate(path,pins,diagnostics)
        need(actual[0]['unresolved_records']==4 and len(diagnostics)==4 and
             diagnostics[0]['id']=='GHSA-2345-cfgh-jmpq' and diagnostics[0]['record_sha256']==hashlib.sha256(raw).hexdigest()
             and diagnostics[1]['id'] is None and diagnostics[2]['id'] is None and diagnostics[3]['id']=='CVE-2026-12345' and 'ghp_SYNTHETICNOTASECRET' not in json.dumps(diagnostics) and 'private-customer-record-123' not in json.dumps(diagnostics),'identity diagnostic redaction/binding')
        mutant=source.replace('if diagnostics is not None:', 'if False:')
        need(mutant!=source,'identity diagnostics omission anchor')
        ns={'__name__':'identity_mutant','__file__':str(HERE/'identity-check.py')}
        exec(compile(mutant,'<synthetic-identity-diagnostic-mutant>','exec'),ns)
        omitted=[]
        need(ns['evaluate'](path,pins,omitted)==actual and not omitted,'identity diagnostic mutation nonvacuity')
    return len(cases),9,len(variants)

def push_event_controls():
    spec=importlib.util.spec_from_file_location('push_event',HERE/'push-event.py')
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    env={'GITHUB_REPOSITORY':'altsun/manga-translator','GITHUB_REF':'refs/heads/fork-main',
         'GITHUB_EVENT_NAME':'push','GITHUB_SHA':'a'*40}
    good={'ref':'refs/heads/fork-main','after':'a'*40,'deleted':False,'forced':False,
          'repository':{'full_name':'altsun/manga-translator','id':1469579118,'private':False,
                        'visibility':'public','fork':True,'default_branch':'main',
                        'owner':{'login':'altsun','id':23631165}}}
    changes=[
      (('ref',),'refs/heads/main'),(('after',),'b'*40),(('deleted',),True),(('forced',),True),
      (('repository','full_name'),'foreign/manga-translator'),(('repository','id'),1469579118.0),
      (('repository','private'),True),(('repository','private'),0),
      (('repository','visibility'),'private'),(('repository','fork'),False),
      (('repository','owner','login'),'foreign'),(('repository','owner','id'),23631165.0),
      (('repository','owner','id'),True),(('deleted',),0),(('forced',),0)]
    cases=[(env,good,True)]
    other=copy.deepcopy(good);other['repository']['default_branch']='fork-main';cases.append((env,other,True))
    for path,value in changes:
        obj=copy.deepcopy(good);target=obj
        for key in path[:-1]:target=target[key]
        target[path[-1]]=value;cases.append((env,obj,False))
    for key in ('ref','after','deleted','forced','repository'):
        obj=copy.deepcopy(good);del obj[key];cases.append((env,obj,False))
    for key,value in [('GITHUB_REPOSITORY','foreign/manga-translator'),('GITHUB_REF','refs/heads/main'),
                      ('GITHUB_EVENT_NAME','pull_request'),('GITHUB_SHA','A'*40)]:
        cases.append(({**env,key:value},good,False))
    zero=copy.deepcopy(good);zero['after']='0'*40;cases.append(({**env,'GITHUB_SHA':'0'*40},zero,False))
    actual=[mod.admitted(e,obj) for e,obj,want in cases]
    expected=[want for e,obj,want in cases]
    fp=sum(a and not e for a,e in zip(actual,expected));fn=sum(e and not a for a,e in zip(actual,expected))
    need(actual==expected,'event literal oracle mismatch')
    source=(HERE/'push-event.py').read_text(encoding='utf-8')
    mutations=[
      (" or sha=='0'*40", '',len(cases)-1),
      ("event.get('deleted') is False and ", '',4),
      ("event.get('forced') is False and", '',5),
      ("repo.get('private') is False and ", '',8),
      ("repo.get('fork') is True and ", '',11),
      ("event.get('after')==sha and", '',3)]
    for old,new,index in mutations:
        need(source.count(old)==1,'event mutant anchor')
        ns={'__name__':'event_mutant'}
        exec(compile(source.replace(old,new),'<synthetic-event-mutant>','exec'),ns)
        e,obj,want=cases[index]
        need(ns['admitted'](e,obj)!=want,'event mutant survived')
        need(ns['admitted'](env,good),'event mutant vacuous')
    with tempfile.TemporaryDirectory() as d:
        path=Path(d)/'event.json'
        # Actual CLI uses a bounded event file; no network or real event.
        e={**os.environ,**env,'GITHUB_EVENT_PATH':str(path)}
        fixtures=[(json.dumps(good).encode(),0),
                  (b'{"ref":"one","ref":"two"}',2),
                  (b' '* (mod.MAX_EVENT+1),2),
                  (b'{"after":NaN}',2), (b'',2)]
        for raw,want in fixtures:
            path.write_bytes(raw)
            result=subprocess.run([sys.executable,'-B',str(HERE/'push-event.py')],env=e,capture_output=True,timeout=10)
            need(result.returncode==want,'event CLI oracle mismatch')
    return len(cases),len(mutations),len(fixtures),fp,fn

def load_comparator():
    spec=importlib.util.spec_from_file_location('npm_coverage',HERE/'npm-coverage.py')
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    return mod

def independent_pairs(raw):
    # Independent package identity projection for this generated v3 registry lock.
    def unique(pairs):
        out={}
        for k,v in pairs:
            need(k not in out,'duplicate lock JSON key')
            out[k]=v
        return out
    d=json.loads(raw,object_pairs_hook=unique)
    need(type(d.get('lockfileVersion')) is int and d['lockfileVersion']==3,'unsupported lock version')
    rows=d['packages'];need(isinstance(rows,dict) and '' in rows,'missing packages')
    result=set()
    for path,entry in rows.items():
        if not path:continue
        need(path.startswith('node_modules/') and isinstance(entry,dict),'bad location')
        name=entry.get('name',path.split('node_modules/')[-1])
        version=entry.get('version')
        need(isinstance(name,str) and isinstance(version,str),'bad pair')
        result.add((name,version))
    return result

def digest_pairs(pairs):
    return hashlib.sha256(''.join(n+'\t'+v+'\n' for n,v in sorted(pairs)).encode()).hexdigest()
def exact_locks(mod):
    result={}
    for scope,path in BASE_LOCKS.items():
        mode=subprocess.check_output(['git','-C',str(ROOT),'ls-tree','HEAD','--',path]).split()[0]
        need(mode==b'100644','tracked lock mode changed')
        raw=subprocess.check_output(['git','-C',str(ROOT),'show','HEAD:'+path])
        # Exact tracked Git bytes, independent of checkout newline conversion.
        expected=independent_pairs(raw)
        actual=mod.report.expected_inventory('package-lock.json',raw)
        need(actual==expected and bool(actual),'lock projection mismatch '+scope)
        for n,v in actual:mod.semver(v)
        result[scope]={'pairs':len(actual),'sha256':hashlib.sha256(raw).hexdigest(),'tuple_sha256':digest_pairs(actual)}
    return result
def enc(x):return json.dumps(x,sort_keys=True).encode()
def lock(name,version):
    return enc({'lockfileVersion':3,'packages':{'':{},f'node_modules/{name}':{'version':version,'resolved':f'https://registry.npmjs.org/{name}/-/{name}-{version}.tgz'}}})
def receipt(name,version,hits):
    return enc({'results':[{'source':{'path':'/locks/package-lock.json'},'packages':[{'package':{'ecosystem':'npm','name':name,'version':version},'vulnerabilities':[{'id':h} for h in hits]}]}]})
def integration(mod):
    root=lock('synthetic-root','1.0.0')
    uploader=lock('synthetic-uploader','2.0.0')
    rec={'id':'SYNTH-ROOT','modified':'2026-01-01T00:00:00Z','affected':[{'package':{'ecosystem':'npm','name':'synthetic-root'},'versions':['1.0.0']}]}
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)/'all.zip'
        with zipfile.ZipFile(p,'w') as z:z.writestr('SYNTH-ROOT.json',enc(rec))
        sha=hashlib.sha256(p.read_bytes()).hexdigest()
        cases=[(root,receipt('synthetic-root','1.0.0',['SYNTH-ROOT']),1,0),
            (uploader,receipt('synthetic-uploader','2.0.0',[]),0,0),
            (root,receipt('synthetic-root','1.0.0',[]),0,2),
            (root,receipt('synthetic-root','1.0.0',['WRONG']),1,2),
            (uploader,receipt('synthetic-root','1.0.0',['SYNTH-ROOT']),1,2),
            (root,receipt('synthetic-uploader','2.0.0',[]),0,2),
            (root,receipt('synthetic-root','1.0.0',['SYNTH-ROOT']),0,2)]
        for lock_bytes,rx,engine,expected in cases:
            try:_,actual=mod.verify(lock_bytes,p,sha,rx,engine)
            except ValueError:actual=2
            need(actual==expected,'two-slot independent literal mismatch')
        try:mod.verify(root,p,'0'*64,cases[0][1],1)
        except ValueError:pass
        else:raise ValueError('wrong archive digest accepted')
    return len(cases)+1
def diagnostic_controls(r):
    import diagnostic
    commit='a'*40;db='b'*64;image=IMAGE;lock_sha='c'*64;receipt_sha='d'*64
    prefix=f'; commit={commit}; image={image}; lock-sha256={lock_sha}; archive-sha256={db}; receipt-sha256={receipt_sha};'
    suffix=' archive-ids=12; locked-pairs=1; relevant-ids=1; relevant-comparisons=1; unresolved=0; expected-tuples=1; scanner-tuples=1; missing=0; unexpected=0'
    yes='TUPLE AGREEMENT FOR SUPPLIED SNAPSHOT'+prefix+suffix
    no='MISMATCH OR UNSUPPORTED'+prefix+suffix
    cases=[(0,yes,0),(2,no,0),(0,no,1),(2,yes,1),(2,no.replace(db,'f'*64),1),
           (2,no+' malicious',1),(2,no.replace('locked-pairs=1','locked-pairs=bad'),1),(1,yes,1)]
    f=section(r,'CANONICAL_OBSERVATION')
    lines=['set +e',f]
    for status,msg,want in cases:
        args=' '.join(shlex.quote(str(x)) for x in (status,msg,commit,image,lock_sha,db,receipt_sha))
        lines+=['canonical_observation '+args+'; printf "%s\\n" "$?"']
    need(list(map(int,bash_run('\n'.join(lines)+'\n')))==[c[-1] for c in cases],'canonical diagnostic oracle mismatch')
    raw_lock=lock('synthetic-root','1.0.0');raw=receipt('synthetic-root','1.0.0',['GHSA-2345-cfgh-jmpq'])
    lsha=hashlib.sha256(raw_lock).hexdigest();rsha=hashlib.sha256(raw).hexdigest()
    def run(rx=raw,engine=1,scope='root',l=lsha,rs=rsha):
        return diagnostic.receipt_evidence(raw_lock,rx,engine,scope,commit,db,l,rs)
    got=run()
    need(got['kind']=='scanner-receipt-only-not-advisory-coverage' and got['tuples']['count']==1 and
         got['tuples']['rows'][0]['id']=='GHSA-2345-cfgh-jmpq' and got['scope']=='root' and got['receipt_sha256']==rsha,
         'scanner diagnostic positive')
    names=[('GHSA-2345-cfgh-jmpq',True),('CVE-2026-12345',True),
           ('GHSA-0000-aaaa-zzzz',False),('GHSA-2345-CFGH-jmpq',False),
           ('CVE-2026-123',False),('CVE-2026-12345-extra',False),
           ('ghp_SYNTHETICNOTASECRET1234567890',False),
           ('private-customer-record-123',False),('synthetic malicious\ntext',False)]
    for name,want in names:
        rx=receipt('synthetic-root','1.0.0',[name])
        evidence=run(rx,rs=hashlib.sha256(rx).hexdigest())
        row=evidence['tuples']['rows'][0]
        need(row['id']==(name if want else None) and
             row['id_sha256']==hashlib.sha256(name.encode()).hexdigest(),'public namespace oracle mismatch')
        if not want:need(name not in json.dumps(row),'nonpublic identifier leaked')
    try:diagnostic.receipt_evidence(raw_lock,raw,1,'root','0'*40,db,lsha,rsha)
    except ValueError:pass
    else:raise ValueError('zero commit diagnostic admitted')
    bad=receipt('synthetic-root','1.0.0',['synthetic malicious\ntext'])
    got=run(bad,rs=hashlib.sha256(bad).hexdigest())
    need(got['tuples']['rows'][0]['id'] is None and 'malicious' not in json.dumps(got),'raw advisory ID leaked')
    for kwargs in ({'engine':0},{'scope':'unknown'},{'l':'f'*64},{'rs':'f'*64},
                   {'rx':receipt('foreign','1.0.0',['GHSA-2345-cfgh-jmpq']),
                    'rs':hashlib.sha256(receipt('foreign','1.0.0',['GHSA-2345-cfgh-jmpq'])).hexdigest()}):
        try:run(**kwargs)
        except ValueError:pass
        else:raise ValueError('diagnostic invalid receipt accepted')
    rows=[{'id':str(i)} for i in range(diagnostic.LIMIT+1)]
    summary=diagnostic.bounded_rows(rows)
    need(summary['truncated'] and summary['count']==diagnostic.LIMIT+1 and len(summary['rows'])==diagnostic.LIMIT,
         'diagnostic row bound')
    changed=diagnostic.bounded_rows(rows[:-1]+[{'id':'changed'}])
    need(summary['sha256']!=changed['sha256'],'omitted tail not digest-bound')
    bytes_bound=diagnostic.bounded_rows([{'x':'a'*70000}])
    need(bytes_bound['truncated'] and not bytes_bound['rows'],'diagnostic byte bound')
    # Prior comparator observation remains visible; final disposition still HOLD.
    v=section(r,'VERDICT')
    text=f+'\n'+v+'\ncanonical_observation 0 '+shlex.quote(yes)+' '+ ' '.join(shlex.quote(x) for x in (commit,image,lock_sha,db,receipt_sha))+' && printf "canonical\\n"\n'
    text+='scope_verdict 2 '+shlex.quote('NOT VERIFIED (npm advisory identity guard incomplete)')+' 0 1 FINDINGS; printf "%s\\n" "$?"\n'
    need(bash_run(text)==['canonical','FINDINGS (advisory match coverage unverified)','2'],'diagnostic may not raise authority')
    source=(HERE/'diagnostic.py').read_text()
    for old,new,kind in [('if public_id(a) else None','if True else None','redaction'),
                         ('digest(packed(ordered))','digest(packed(shown))','tail'),
                         ('digest(raw)!=expected_receipt','False','receipt'),
                         ("or commit=='0'*40",'','zero'),
                         ('ID.fullmatch(value) is not None','True','namespace')]:
        need(source.count(old)==1,'diagnostic mutation anchor')
        ns={'__name__':'diagnostic_mutant','__file__':str(HERE/'diagnostic.py')}
        exec(compile(source.replace(old,new),'<synthetic-diagnostic-mutant>','exec'),ns)
        valid=ns['receipt_evidence'](raw_lock,raw,1,'root',commit,db,lsha,rsha)
        need(valid['tuples']['count']==1,'diagnostic mutation vacuous')
        if kind=='redaction':
            mutated=ns['receipt_evidence'](raw_lock,bad,1,'root',commit,db,lsha,hashlib.sha256(bad).hexdigest())
            need(mutated['tuples']['rows'][0]['id'] is not None,'redaction mutant survived')
        elif kind=='tail':
            need(ns['bounded_rows'](rows)['sha256']!=summary['sha256'],'tail omission mutant survived')
        elif kind=='zero':
            need(ns['receipt_evidence'](raw_lock,raw,1,'root','0'*40,db,lsha,rsha)['tuples']['count']==1,'zero commit mutant survived')
        elif kind=='namespace':
            bad_id='private-customer-record-123'
            rx=receipt('synthetic-root','1.0.0',[bad_id])
            need(ns['receipt_evidence'](raw_lock,rx,1,'root',commit,db,lsha,hashlib.sha256(rx).hexdigest())['tuples']['rows'][0]['id']==bad_id,'namespace mutant survived')
        else:
            need(ns['receipt_evidence'](raw_lock,raw,1,'root',commit,db,lsha,'f'*64)['tuples']['count']==1,
                 'receipt identity omission mutant survived')
    return len(cases),10

def mutants(w,r):
    cases=[
      ('workflow',w,'branches: [fork-main]','branches: [main]'),
      ('workflow',w,'contents: read','contents: write'),
      ('workflow',w,"      - 'verification/release-auto-publisher/uploader/package-lock.json'\n",''),
      ('workflow',w,'cancel-in-progress: false','cancel-in-progress: true'),
      ('workflow',w,'ref: ${{ github.sha }}','ref: fork-main'),
      ('workflow',w,'report:\n','report:\n    # mutated\n'),
      ('runner',r,'--network=none','--network=host'),
      ('runner',r,IMAGE,'ghcr.io/google/osv-scanner:latest'),
      ('runner',r,'for scope in root uploader; do','for scope in root; do'),
      ('runner',r,'slot="$temp/$scope"','slot="$temp/root"'),
      ('runner',r,'git show "$commit:$path"','git show "HEAD:$path"'),
      ('runner',r,'--archive-sha256 "$db_sha"','--archive-sha256 "$lock_sha"'),
      ('runner',r,'report_scope "$scope" || incomplete=1','report_scope "$scope" || true'),
      ('runner',r,'receipt-sha256=$receipt_sha;','receipt-sha256=unknown;'),
      ('runner',r,'if ! identity_scope_ok','if ! true'),
      ('runner',r,'python3 -B verification/osv-report/push-event.py || exit 2','true'),
      ('workflow',w,"repo.get('private') is False","True"),
      ('runner',r,'if ! identity_scope_ok','if ! false'),
      ('runner',r,'canonical_observation "$coverage_status"','true "$coverage_status"'),
      ('runner',r,'cat -- "$temp/identity.json"','true'),
      ('runner',r,'timeout 30s python3 -B verification/osv-report/diagnostic.py','true'),
    ]
    # A comment-only mutation is deliberately not a security mutant.
    killed=0
    for kind,src,a,b in cases:
        need(a in src,'mutation anchor absent')
        changed=src.replace(a,b,1)
        if a=='report:\n':continue
        try:verify_sources(changed,r) if kind=='workflow' else verify_sources(w,changed)
        except ValueError:killed+=1
        else:raise ValueError('source mutant survived: '+a)
    return killed
def main():
    for path,digest in PINS.items():
        raw=(HERE/path).read_bytes().replace(b'\r\n',b'\n')
        need(hashlib.sha256(raw).hexdigest()==digest,'canonical source pin drift '+path)
    w=WF.read_text(encoding='utf-8');r=RUN.read_text(encoding='utf-8')
    verify_sources(w,r)
    n,fp,fn=admission_worlds(r)
    verdict,admitted=verdict_worlds(r)
    guard_killed=guard_mutants(r)
    scope_controls(r)
    identities=identity_controls(r)
    guard_receipts=guard_receipt_controls(r)
    identity_literals,identity_structure,identity_mutants=package_guard_controls()
    event_cases,event_mutants,event_cli,event_fp,event_fn=push_event_controls()
    aggregate=aggregate_controls(r)
    mod=load_comparator()
    locks=exact_locks(mod)
    i=integration(mod)
    dc,dr=diagnostic_controls(r)
    k=mutants(w,r)
    print(json.dumps({'admission_worlds':n,'FP':fp,'FN':fn,'scope_controls':3,'actual_guard_mutants_killed':guard_killed,
      'terminal_verdict_worlds':verdict,'terminal_admitted':admitted,
      'event_cases':event_cases,'event_FP':event_fp,'event_FN':event_fn,'event_mutants':event_mutants,'event_cli':event_cli,'diagnostic_canonical_controls':dc,'diagnostic_receipt_controls':dr,'diagnostic_identity_controls':4,'diagnostic_actual_mutants':6,'diagnostic_namespace_literals':9,'diagnostic_zero_commit':1,'two_slot_controls':i,'identity_controls':identities,'guard_receipt_controls':guard_receipts,'identity_literals':identity_literals,'identity_structural_controls':identity_structure,'identity_mutants_killed':identity_mutants,'aggregate_worlds':aggregate,'source_mutants_killed':k,'locks':locks},sort_keys=True))
if __name__=='__main__':main()
