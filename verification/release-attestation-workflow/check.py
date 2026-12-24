"""Offline structural proof + actual staged handoff controls. Never runs Actions."""
import copy
import hashlib
import io
import json
import itertools
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile
import yaml
from pack import pack, snapshot, VENDOR

ROOT = Path(__file__).parent


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


class UniqueLoader(yaml.SafeLoader):
    pass


def unique_map(loader, node):
    out = {}
    for key, value in node.value:
        k = loader.construct_object(key)
        require(k not in out, 'Duplicate YAML key')
        out[k] = loader.construct_object(value)
    return out


UniqueLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, unique_map)


def parse(text):
    require(all(not isinstance(token, (yaml.tokens.AliasToken,yaml.tokens.AnchorToken,yaml.tokens.TagToken))
                for token in yaml.scan(text)), 'Unsupported YAML syntax')
    return yaml.load(text, Loader=UniqueLoader)


# Explicit contract independent of YAML discovery. No actual workflow path or live job.
EXPECTED = {
    'build': ['actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
              'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
              'actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a'],
    'attest': ['actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
               'actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6'],
}


def policy(w, path):
    require(path == 'verification/release-attestation-workflow/candidate.yml', 'Wrong activation path')
    require(set(w) == {'name','on','permissions','jobs'}, 'Workflow surface')
    require(w['on'] == {'push':{'branches':['fork-main'],'paths':['package.json','package-lock.json','src/version.js']}}, 'Trigger scope')
    require(w['permissions'] == {'contents':'read'}, 'Workflow permissions')
    require(set(w['jobs']) == {'build','attest'}, 'Unexpected job')
    b,a = (w['jobs'][x] for x in ('build','attest'))
    require(b['permissions'] == {'contents':'read'} and
            a['permissions'] == {'contents':'read','attestations':'write','id-token':'write'}, 'Job permissions')
    require(a['needs'] == 'build' and a['environment'] == 'release-attestation-approval', 'Missing approval stage')
    build_guard = ("github.event_name == 'push' && github.repository_id == '1469579118' && "
                   "github.event.repository.private == false && github.ref == 'refs/heads/fork-main' && "
                   "github.ref_protected == true && github.run_attempt == 1")
    attest_guard = ("needs.build.result == 'success' && " + build_guard +
                    " && needs.build.outputs.run-id == github.run_id && "
                    "needs.build.outputs.run-attempt == github.run_attempt && needs.build.outputs.source-sha == github.sha")
    require(set(b)=={'if','runs-on','timeout-minutes','permissions','outputs','steps'} and
            set(a)=={'if','runs-on','timeout-minutes','permissions','needs','environment','steps'},'Job schema')
    require(b['if']==build_guard and a['if']==attest_guard,'Exact guard scope')
    require(b['outputs']=={'artifact-id':'${{ steps.retain.outputs.artifact-id }}',
                           'transport-sha':'${{ steps.retain.outputs.artifact-digest }}',
                           'subject-sha':'${{ steps.pack.outputs.subject-sha }}',
                           'source-sha':'${{ steps.pack.outputs.source-sha }}',
                           'run-id':'${{ github.run_id }}','run-attempt':'${{ github.run_attempt }}'},'Output binding')
    allowed = {
        'build': [{'name','run'},{'uses','with'},{'uses','with'},{'name','run'},
                  {'id','name','run'},{'id','name','uses','with'}],
        'attest': [{'name','run'},{'env','name','run'},{'name','uses','with'},
                   {'env','name','run'},{'name','uses','with'}],
    }
    for key,j in w['jobs'].items():
        require(j['runs-on'] == 'ubuntu-24.04' and j['timeout-minutes'] == (8 if key=='build' else 5) and
                j['steps'][0]['run'] == 'exit 1', 'Missing inert activation barrier')
        require([set(s) for s in j['steps']]==allowed[key],'Unexpected step keys')
        require([s['uses'] for s in j['steps'] if 'uses' in s] == EXPECTED[key], 'Action isolation/pin')
    require(b['steps'][2]['with']=={'node-version-file':'.node-version','package-manager-cache':False},'Runtime setup scope')
    require(b['steps'][4]['id']=='pack' and b['steps'][5]['id']=='retain','Step output identity')
    # Content pins are an explicit change-control tripwire, not an independent
    # semantic proof. Runtime controls independently exercise the inspector.
    require(sha(b['steps'][3]['run'].encode())=='c48cdd469b10df9e9471e7c8ab949fd3f280e5bdcedcc857ae670afd0b73894e' and
            sha(b['steps'][4]['run'].encode())=='ae6f27f098374b87433ee2cf8e79df0729dfa1d0375cf51883baf1b86f6ba121' and
            sha(a['steps'][1]['run'].encode())=='010b55db09f549183dd741c507ee1754265ab004b142c3970446687b8925be88' and
            sha(a['steps'][3]['run'].encode())=='9ce586d65ec790d1d47b4e51f6e735c85fec5c7ebf527fc20e8d7f29d8a21cde','Script content changed')
    env={'ARTIFACT_ID':'${{ needs.build.outputs.artifact-id }}','TRANSPORT_SHA':'${{ needs.build.outputs.transport-sha }}',
         'SUBJECT_SHA':'${{ needs.build.outputs.subject-sha }}'}
    require(a['steps'][1]['env']==env and a['steps'][3]['env']=={**env,
            'SOURCE_SHA':'${{ needs.build.outputs.source-sha }}','BUILD_RUN_ID':'${{ needs.build.outputs.run-id }}',
            'BUILD_ATTEMPT':'${{ needs.build.outputs.run-attempt }}'},'Environment binding')
    require(b['steps'][1]['with'] == {'ref':'${{ github.sha }}','persist-credentials':False,'fetch-depth':2}, 'Checkout scope')
    require(a['steps'][2]['with'] == {'artifact-ids':'${{ needs.build.outputs.artifact-id }}',
                                    'path':'${{ runner.temp }}/release-attestation-download',
                                    'skip-decompress':True,'digest-mismatch':'error'}, 'Handoff scope')
    require(a['steps'][-1]['with'] == {'subject-path':'${{ runner.temp }}/release-attestation-checked/manga-static.tar'}, 'Subject scope')
    require(b['steps'][-1]['with']=={'name':'release-attestation-subject',
                                    'path':'${{ runner.temp }}/release-attestation-subject/manga-static.tar',
                                    'if-no-files-found':'error','retention-days':1,'include-hidden-files':False,
                                    'overwrite':False,'archive':True},'Retention scope')
    require(len(a['steps']) == 5 and len(b['steps']) == 6, 'Unexpected step')


def sha(b): return hashlib.sha256(b).hexdigest()


def raw_oracle(entries):
    # POSIX USTAR header offsets, independently authored from the file format.
    result = bytearray()
    for name,content in sorted(entries.items()):
        h = bytearray(512)
        def put(start, data): h[start:start+len(data)] = data
        def octal(n,width): return f'{n:0{width-1}o}'.encode()+b'\0'
        put(0,name.encode()); put(100,octal(0o644,8)); put(108,octal(0,8)); put(116,octal(0,8))
        put(124,octal(len(content),12)); put(136,octal(0,12)); put(148,b' '*8); put(156,b'0')
        put(257,b'ustar\0'); put(263,b'00')
        put(148,f'{sum(h):06o}\0 '.encode())
        result.extend(h); result.extend(content); result.extend(b'\0'*(-len(content)%512))
    result.extend(bytes(1024)); result.extend(bytes(-len(result)%10240))
    return bytes(result)


def zip_subject(subject, extra=False):
    out=io.BytesIO()
    with zipfile.ZipFile(out,'w') as z:
        z.writestr('manga-static.tar',subject)
        if extra: z.writestr('unexpected.txt',b'no')
    return out.getvalue()


def verify_runtime(w):
    source='a'*40
    entries={'index.html':b'<html>fixture</html>','_headers':b'fixture\n',
             'src/version.js':b'export const APP_VERSION = "0.0.1";\n',
             'src/build-info.js':f'export const BUILD_COMMIT = "{source}";\n'.encode(),
             'vendor/test.js':b'// synthetic\n'}
    subject=raw_oracle(entries)
    require(pack(entries)==subject, 'Independent USTAR byte oracle mismatch')
    transport=zip_subject(subject)
    script=w['jobs']['attest']['steps'][-2]['run']
    code=script.split("python3 - <<'PY'\n",1)[1].rsplit('\nPY',1)[0]
    tests=0
    def run_case(change, valid, expected_error, data=transport, inner=subject):
        nonlocal tests
        with tempfile.TemporaryDirectory() as temp:
            p=Path(temp); (p/'release-attestation-download').mkdir()
            (p/'release-attestation-download'/'transport.zip').write_bytes(data)
            env={'PATH':os.environ['PATH'],'RUNNER_TEMP':temp,'ARTIFACT_ID':'12','BUILD_RUN_ID':'45','GITHUB_RUN_ID':'45',
                 'BUILD_ATTEMPT':'1','GITHUB_RUN_ATTEMPT':'1','SOURCE_SHA':source,'GITHUB_SHA':source,
                 'TRANSPORT_SHA':sha(data),'SUBJECT_SHA':sha(inner)}
            env.update(change)
            r=subprocess.run([sys.executable,'-O','-c',code],env=env,capture_output=True,text=True,timeout=10)
            dst=p/'release-attestation-checked'/'manga-static.tar'
            if valid:
                require(r.returncode==0 and dst.read_bytes()==inner, 'Positive control: '+r.stderr)
            else:
                require(r.returncode!=0 and expected_error in r.stderr and not dst.exists(), 'Wrong refusal: '+r.stderr)
            tests+=1
    run_case({},True,'')
    for key,value,error in [('ARTIFACT_ID','12,13','Invalid run or artifact ID'),('BUILD_RUN_ID','46','Run/attempt mismatch'),
                            ('BUILD_ATTEMPT','2','Run/attempt mismatch'),('GITHUB_RUN_ATTEMPT','2','Run/attempt mismatch'),
                            ('GITHUB_SHA','b'*40,'Source mismatch'),('TRANSPORT_SHA','0'*64,'Transport mismatch'),
                            ('SUBJECT_SHA','0'*64,'Subject digest mismatch')]:
        run_case({key:value},False,error)
    run_case({},False,'Invalid transport layout',zip_subject(subject,True))
    trailing=subject+bytes(512)
    run_case({},False,'Noncanonical TAR bytes',zip_subject(trailing),trailing)
    bad=raw_oracle({**entries,'src/build-info.js':b'short'})
    run_case({},False,'Build stamp mismatch',zip_subject(bad),bad)
    bad=raw_oracle({**entries,'../x':b'fixture'})
    run_case({},False,'Invalid TAR member',zip_subject(bad),bad)
    return tests


def verify_snapshot():
    # Real Git CLI fixture: separately authored committed files and expected
    # stage bytes. No personal source, npm install, or network.
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        def put(rel,b):
            p=root/rel; p.parent.mkdir(parents=True,exist_ok=True); p.write_bytes(b)
        def git(*args):
            return subprocess.check_output(['git','-C',str(root),*args],stderr=subprocess.PIPE,timeout=10)
        git('init','--quiet'); git('config','user.name','Synthetic verifier'); git('config','user.email','fixture@example.invalid')
        version=b'export const APP_VERSION = "0.0.1";\n'
        committed={'index.html':b'fixture HTML','hosting/_headers':b'fixture headers','src/version.js':version,
                   'src/main.js':b'fixture JS','.gitignore':b'node_modules/\n.hosting-dist/\n',
                   '.node-version':b'24.22.3\n',
                   'package.json':json.dumps({'version':'0.0.1','dependencies':{'jszip':'3.10.2','tesseract.js':'7.0.0'}}).encode(),
                   'package-lock.json':json.dumps({'version':'0.0.1','packages':{'':{'version':'0.0.1'},
                           'node_modules/jszip':{'version':'3.10.2'},'node_modules/tesseract.js':{'version':'7.0.0'}}}).encode()}
        for name,b in committed.items(): put(name,b)
        git('add','.'); git('-c','commit.gpgsign=false','commit','--quiet','-m','synthetic input')
        commit=git('rev-parse','HEAD').strip().decode()
        expected={'index.html':b'fixture HTML','_headers':b'fixture headers','src/version.js':version,
                  'src/main.js':b'fixture JS','src/build-info.js':f'export const BUILD_COMMIT = "{commit}";\n'.encode()}
        # Vendor inventory is pinned to the reviewed dependency layout: this
        # synthetic control uses deliberate distinct bytes for each file.
        for name,version_pin in (('jszip','3.10.2'),('tesseract.js','7.0.0')):
            put('node_modules/'+name+'/package.json',json.dumps({'name':name,'version':version_pin}).encode())
        independently_listed = [
            ('vendor/jszip-3.10.2-jszip.min.js','jszip/dist/jszip.min.js'),
            ('vendor/jszip-3.10.2-LICENSE.txt','jszip/LICENSE.markdown'),
            ('vendor/tesseract.js-7.0.0-tesseract.min.js','tesseract.js/dist/tesseract.min.js'),
            ('vendor/tesseract.js-7.0.0-worker.min.js','tesseract.js/dist/worker.min.js'),
            ('vendor/tesseract.js-7.0.0-LICENSE.txt','tesseract.js/LICENSE.md'),
            ('vendor/tesseract.js-7.0.0-tesseract.min.js.LICENSE.txt','tesseract.js/dist/tesseract.min.js.LICENSE.txt'),
            ('vendor/tesseract.js-7.0.0-worker.min.js.LICENSE.txt','tesseract.js/dist/worker.min.js.LICENSE.txt'),
        ]
        for name,src in independently_listed:
            value=('synthetic '+src).encode(); put('node_modules/'+src,value); expected[name]=value
        for name,b in expected.items(): put('.hosting-dist/'+name,b)
        require(snapshot(root,commit)==expected,'Git projection positive control')
        n=1
        def refusal(call,reason):
            nonlocal n
            try: call()
            except ValueError as ex:
                require(reason in str(ex),'Wrong snapshot refusal: '+str(ex)); n += 1; return
            raise ValueError('Snapshot negative unexpectedly passed')
        removed = 'vendor/jszip-3.10.2-jszip.min.js'
        prior = VENDOR.pop(removed)
        try: refusal(lambda:snapshot(root,commit),'Missing or extra static member')
        finally: VENDOR[removed]=prior
        refusal(lambda:snapshot(root,'f'*40),'Wrong or dirty checkout')
        put('.hosting-dist/src/main.js',b'wrong')
        refusal(lambda:snapshot(root,commit),'Staged bytes differ')
        put('.hosting-dist/src/main.js',expected['src/main.js'])
        put('.hosting-dist/src/extra.js',b'wrong')
        refusal(lambda:snapshot(root,commit),'Missing or extra static member')
        (root/'.hosting-dist/src/extra.js').unlink()
        (root/'.hosting-dist/src/main.js').unlink()
        refusal(lambda:snapshot(root,commit),'Missing or extra static member')
        (root/'.hosting-dist/src/main.js').symlink_to(root/'src/main.js')
        refusal(lambda:snapshot(root,commit),'Invalid or oversized regular file')
        (root/'.hosting-dist/src/main.js').unlink(); put('.hosting-dist/src/main.js',expected['src/main.js'])
        put('node_modules/jszip/package.json',b'{"name":"jszip","version":"wrong"}')
        refusal(lambda:snapshot(root,commit),'Mismatched locked vendor identity')
        put('node_modules/jszip/package.json',b'{"name":"jszip","version":"3.10.2"}')
        put('src/main.js',b'dirty')
        refusal(lambda:snapshot(root,commit),'Wrong or dirty checkout')
        return n


def main():
    path='verification/release-attestation-workflow/candidate.yml'
    w=parse((ROOT/'candidate.yml').read_text())
    policy(w,path)
    # Bounded policy model: both activation barriers must be present and both
    # job privilege maps exact. Independent allowed row is explicit.
    worlds=0; accepted=[]
    for row in itertools.product((False,True),repeat=8):
        m=copy.deepcopy(w); target=path
        if row[0]: target='.github/workflows/attest.yml'
        if row[1]: m['on']['pull_request']={}
        if row[2]: m['permissions']['contents']='write'
        if row[3]: m['jobs']['build']['permissions']['id-token']='write'
        if row[4]: m['jobs']['attest']['permissions']['contents']='write'
        if row[5]: m['jobs']['build']['steps'][0]['run']='true'
        if row[6]: m['jobs']['attest']['steps'][0]['run']='true'
        if row[7]: m['jobs']['attest']['steps'][-1]['with']['subject-path']='*'
        try: policy(m,target); accepted.append(row)
        except ValueError: pass
        worlds+=1
    require(accepted==[(False,)*8], 'Independent expected policy row mismatch')
    controls = [
        lambda m:m['jobs']['build']['steps'][0].update({'continue-on-error':True}),
        lambda m:m['jobs']['attest']['steps'][-1].update({'if':'always()'}),
        lambda m:m['jobs']['attest'].update({'if':m['jobs']['build']['if']}),
        lambda m:m['jobs']['attest']['steps'][3].update({'run':'true'}),
        lambda m:m['jobs']['attest']['steps'][1]['env'].update({'ARTIFACT_ID':'42'}),
        lambda m:m['jobs']['build']['outputs'].update({'source-sha':'fake'}),
        lambda m:m['jobs']['attest'].update({'continue-on-error':True}),
        lambda m:m['jobs']['build']['steps'][-1]['with'].update({'include-hidden-files':True}),
    ]
    for mutate in controls:
        m=copy.deepcopy(w); mutate(m)
        try: policy(m,path)
        except ValueError: continue
        raise ValueError('Targeted structural mutation accepted')
    for intrinsic in ('name: foo\nname: bar\n', 'a: &x 1\nb: *x\n'):
        try: parse(intrinsic)
        except ValueError: continue
        raise ValueError('YAML negative accepted')
    n=verify_runtime(w)
    k=verify_snapshot()
    print(f'PASS: {worlds} structural worlds (one accepted), 8 targeted one-bit mutations, 8 schema/handoff controls, 2 YAML controls; {n} inline transport/subject controls; independent USTAR byte oracle; {k} native Git projection controls.')


if __name__=='__main__': main()
