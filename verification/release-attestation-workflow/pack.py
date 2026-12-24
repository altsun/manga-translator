"""Pack an already-staged exact-source snapshot. Not a release admission gate."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tarfile
import tempfile

MAX_FILE = 8 * 1024 * 1024
MAX_TOTAL = 32 * 1024 * 1024
VENDOR = {
    'vendor/jszip-3.10.2-jszip.min.js': 'jszip/dist/jszip.min.js',
    'vendor/jszip-3.10.2-LICENSE.txt': 'jszip/LICENSE.markdown',
    'vendor/tesseract.js-7.0.0-tesseract.min.js': 'tesseract.js/dist/tesseract.min.js',
    'vendor/tesseract.js-7.0.0-worker.min.js': 'tesseract.js/dist/worker.min.js',
    'vendor/tesseract.js-7.0.0-LICENSE.txt': 'tesseract.js/LICENSE.md',
    'vendor/tesseract.js-7.0.0-tesseract.min.js.LICENSE.txt': 'tesseract.js/dist/tesseract.min.js.LICENSE.txt',
    'vendor/tesseract.js-7.0.0-worker.min.js.LICENSE.txt': 'tesseract.js/dist/worker.min.js.LICENSE.txt',
}


def demand(ok, msg):
    if not ok:
        raise ValueError(msg)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def regular(root, name):
    parts = name.split('/')
    demand(all(p and p not in ('.', '..') for p in parts), 'Invalid path')
    for p in parts[:-1]:
        root = root / p
        demand(stat.S_ISDIR(root.lstat().st_mode), 'Non-directory parent')
    p = root / parts[-1]
    before = p.lstat()
    demand(stat.S_ISREG(before.st_mode) and before.st_nlink == 1 and
           before.st_size <= MAX_FILE, 'Invalid or oversized regular file')
    fd = os.open(p, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as f:
        data = f.read(MAX_FILE + 1)
        after = os.fstat(f.fileno())
    fields = lambda s: (s.st_mode, s.st_dev, s.st_ino, s.st_nlink, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
    demand(fields(before) == fields(after) == fields(p.lstat()) and len(data) == before.st_size,
           'File changed during read')
    return data


def snapshot(root, commit):
    demand(re.fullmatch(r'[a-f0-9]{40}', commit), 'Expected full source SHA')
    demand(root.is_dir() and not root.is_symlink(), 'Invalid checkout root')
    with tempfile.TemporaryDirectory(prefix='manga-attest-git-') as tmp:
        config = Path(tmp) / 'empty'
        config.touch(mode=0o600, exist_ok=False)
        env = {k: v for k,v in os.environ.items() if not k.upper().startswith('GIT_')}
        env.update(GIT_CONFIG_GLOBAL=str(config), GIT_CONFIG_NOSYSTEM='1', GIT_OPTIONAL_LOCKS='0',
                   GIT_TERMINAL_PROMPT='0')
        def git(*args):
            return subprocess.check_output(['git','--no-replace-objects','--no-optional-locks','-c','core.fsmonitor=false',
                                            '-C',str(root),*args],env=env,timeout=10)
        def checkout():
            demand(git('rev-parse','HEAD').strip().decode() == commit and
                   not git('status','--porcelain=v1','--untracked-files=all'), 'Wrong or dirty checkout')
        checkout()
        for name in ('package.json','package-lock.json','.node-version'):
            demand(regular(root,name)==git('show',f'{commit}:{name}'),'Committed lock/runtime metadata mismatch')
        pkg=json.loads(regular(root,'package.json'))
        lock=json.loads(regular(root,'package-lock.json'))
        version=pkg.get('version')
        demand(type(version) is str and re.fullmatch(r'(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)',version) and
               lock.get('version')==version and lock.get('packages',{}).get('',{}).get('version')==version,
               'Inconsistent release metadata')
        demand(regular(root,'.node-version')==b'24.22.3\n','Unreviewed Node pin')
        for name,version_pin in (('jszip','3.10.2'),('tesseract.js','7.0.0')):
            actual=json.loads(regular(root,f'node_modules/{name}/package.json'))
            demand(actual.get('name')==name and actual.get('version')==version_pin and
                   pkg.get('dependencies',{}).get(name)==version_pin and
                   lock.get('packages',{}).get(f'node_modules/{name}',{}).get('version')==version_pin,
                   'Mismatched locked vendor identity')
        expected = {}
        records = git('ls-tree','-r','-z','--full-tree',commit,'--','index.html','hosting/_headers','src/').split(b'\0')
        for record in filter(None,records):
            meta, name = record.split(b'\t',1)
            mode, kind, oid = meta.split(b' ')
            name = name.decode('utf-8')
            if name in ('index.html','hosting/_headers') or re.fullmatch(r'src/[a-z][a-z0-9.-]*\.(js|css)',name):
                demand(mode in (b'100644',b'100755') and kind == b'blob', 'Non-regular committed static asset')
                if name == 'src/build-info.js':
                    continue
                dest = '_headers' if name == 'hosting/_headers' else name
                demand(dest not in expected, 'Duplicate committed static asset')
                expected[dest] = git('cat-file','blob',oid.decode())
        demand({'index.html','_headers','src/version.js'} <= expected.keys(), 'Missing committed root/version')
        demand(expected['src/version.js']==f'export const APP_VERSION = "{version}";\n'.encode(),'Wrong committed version')
        expected['src/build-info.js'] = ('export const BUILD_COMMIT = "'+commit+'";\n').encode()
        for dest, source in VENDOR.items():
            expected[dest] = regular(root, 'node_modules/'+source)
        stage = root / '.hosting-dist'
        demand(stat.S_ISDIR(stage.lstat().st_mode), 'Invalid stage')
        demand({p.name for p in stage.iterdir()} == {'index.html','_headers','src','vendor'}, 'Unexpected staging root')
        for folder in ('src','vendor'):
            d = stage / folder
            demand(stat.S_ISDIR(d.lstat().st_mode), 'Invalid staging directory')
            demand({folder+'/'+p.name for p in d.iterdir()} == {p for p in expected if p.startswith(folder+'/')},
                   'Missing or extra static member')
        entries = {name: regular(stage,name) for name in sorted(expected)}
        demand(entries == expected, 'Staged bytes differ from source/vendor projection')
        checkout()
        return entries


def pack(entries):
    names = sorted(entries)
    demand(0 < len(names) <= 128 and len({n.lower() for n in names}) == len(names), 'Invalid inventory')
    demand({'index.html','_headers','src/version.js','src/build-info.js'} <= set(names), 'Incomplete stage')
    total = 0
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf,mode='w:',format=tarfile.USTAR_FORMAT) as archive:
        for n in names:
            demand((n in ('index.html','_headers') or re.fullmatch(r'(src|vendor)/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,126}',n))
                   and not n.endswith('.'), 'Invalid member name')
            data = entries[n]
            demand(type(data) is bytes and len(data) <= MAX_FILE, 'Invalid bytes')
            total += len(data)
            demand(total <= MAX_TOTAL, 'Archive limit')
            m = tarfile.TarInfo(n); m.size = len(data); m.mode = 0o644
            m.uid = m.gid = m.mtime = 0
            archive.addfile(m,io.BytesIO(data))
    return buf.getvalue()


def main():
    root = Path.cwd()
    commit = os.environ['GITHUB_SHA']
    demand(os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted' and
           os.environ.get('GITHUB_EVENT_NAME') == 'push' and
           os.environ.get('GITHUB_REPOSITORY_ID') == '1469579118' and
           os.environ.get('GITHUB_REF') == 'refs/heads/fork-main' and
           os.environ.get('GITHUB_REF_PROTECTED') == 'true' and
           os.environ.get('GITHUB_RUN_ATTEMPT') == '1', 'Unsupported hosted context')
    demand(subprocess.check_output(['node','--version'],timeout=10).strip()==b'v24.22.3' and
           subprocess.check_output(['npm','--version'],timeout=10).strip()==b'11.19.1','Unexpected runtime')
    data = pack(snapshot(root,commit))
    dest = Path(os.environ['RUNNER_TEMP']) / 'release-attestation-subject'
    dest.mkdir(mode=0o700)
    with (dest/'manga-static.tar').open('xb') as f: f.write(data)
    with open(os.environ['GITHUB_OUTPUT'],'a',encoding='ascii') as out:
        out.write(f'subject-sha={sha(data)}\nsource-sha={commit}\n')


if __name__ == '__main__':
    main()
