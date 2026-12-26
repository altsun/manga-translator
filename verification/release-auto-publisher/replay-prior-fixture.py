"""Self-contained synthetic Git and static stage, no historical download."""
import ast
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

here=Path(__file__).resolve().parent
pack=(here.parent/"release-attestation-workflow"/"pack.py").read_bytes()
# Explicit independent miniature archive inventory. Historic vendor data has a
# different inventory than today's vendor list; no source execution.
tree=ast.parse(pack)
node=next(n for n in tree.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=="VENDOR" for t in n.targets))
lines=pack.decode().splitlines(keepends=True)
lines[node.lineno-1:node.end_lineno]=["VENDOR = {'vendor/synthetic.js': 'synthetic/dist/file.js'}\n"]
historic="".join(lines).encode()
with tempfile.TemporaryDirectory() as d:
    root=Path(d)/"repo";root.mkdir()
    stage=Path(d)/"stage";stage.mkdir()
    def git(*args):
        env={"PATH":"/usr/bin:/bin","HOME":d,"LC_ALL":"C","GIT_CONFIG_NOSYSTEM":"1",
             "GIT_AUTHOR_NAME":"fixture","GIT_AUTHOR_EMAIL":"fixture@invalid",
             "GIT_COMMITTER_NAME":"fixture","GIT_COMMITTER_EMAIL":"fixture@invalid",
             "GIT_AUTHOR_DATE":"2026-01-01T00:00:00Z","GIT_COMMITTER_DATE":"2026-01-01T00:00:00Z"}
        return subprocess.check_output(["/usr/bin/git","-C",str(root),*args],env=env).strip().decode()
    def write(path,data,base=root):
        dest=base/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data)
    git("init","-q")
    write("verification/release-attestation-workflow/pack.py",historic)
    version="7.8.9"
    write("package.json",json.dumps({"version":version}).encode())
    write("package-lock.json",json.dumps({"version":version,"packages":{"":{"version":version}}}).encode())
    static={"index.html":b"synthetic fixture","hosting/_headers":b"/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n",
            "src/version.js":b'export const APP_VERSION = "7.8.9";\n',"src/feature.js":b"synthetic JS"}
    for name,data in static.items():write(name,data)
    git("add",".");git("commit","-qm","fixture alpha");source=git("rev-parse","HEAD")
    for name,data in static.items():write("_headers" if name=="hosting/_headers" else name,data,stage)
    write("src/build-info.js",f'export const BUILD_COMMIT = "{source}";\n'.encode(),stage)
    write("vendor/synthetic.js",b"synthetic vendor",stage)
    write("index.html",b"changed candidate")
    git("add",".");git("commit","-qm","fixture beta");candidate=git("rev-parse","HEAD")
    command=[sys.executable,"-B"]
    if sys.flags.optimize:command.append("-O")
    command += [str(here/"check-prior-baseline.py"),"--root",str(root),"--source",source,"--candidate",candidate,"--stage",str(stage)]
    environment={**os.environ,"PYTHONDONTWRITEBYTECODE":"1"}
    subprocess.run(command,check=True,env=environment,timeout=90)
    command=[sys.executable,"-B"]
    if sys.flags.optimize:command.append("-O")
    command += [str(here/"check-current-candidate.py"),"--root",str(root),"--source",source,"--stage",str(stage)]
    subprocess.run(command,check=True,env=environment,timeout=90)
