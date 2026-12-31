"""Offline fixture route map proof; no browser or network."""
import json
from pathlib import Path
import tempfile
from fixture_routes import fixture_routes, route_for

def need(ok,message):
    if not ok:raise ValueError(message)

def reject(fn):
    try:fn()
    except (ValueError,OSError):return
    raise ValueError("unsafe fixture admitted")

def main():
    with tempfile.TemporaryDirectory() as directory:
        root=Path(directory).resolve()/"fixture"
        (root/"src").mkdir(parents=True)
        (root/"node_modules/jszip/dist").mkdir(parents=True)
        (root/"index.html").write_bytes(b"synthetic-index")
        (root/"node_modules/jszip/dist/jszip.min.js").write_bytes(b"synthetic-jszip")
        (root/"src/editor.js").write_bytes(b"synthetic-js")
        (root/"src/style.css").write_bytes(b"synthetic-css")
        (root/"src/ignore.txt").write_bytes(b"ignore")
        expected={"/","/probe","/vendor/jszip-3.10.2-jszip.min.js","/src/editor.js","/src/style.css"}
        routes=fixture_routes(root)
        need(set(routes)==expected,"route literal mismatch")
        need(routes["/src/editor.js"]==(b"synthetic-js","text/javascript"),"exact content/type")
        for key in ("/src/ignore.txt","/src/missing.js","/src/%65ditor.js","/src/editor.js/","/other"):
            need(routes.get(key) is None,"unexpected route")
        need(route_for("/src/editor.js?fixture=1",routes)==routes["/src/editor.js"],"query behavior changed")
        for target in ("https://example.invalid/src/editor.js","//example.invalid/src/editor.js","http://[","/src/%65ditor.js"):
            need(route_for(target,routes) is None,"unexpected request target")
        reject(lambda:fixture_routes(Path("relative-fixture")))
        missing=root/"index.html"
        missing.rename(root/"index.saved")
        reject(lambda:fixture_routes(root))
        (root/"index.saved").rename(missing)
        # Actual data/source mutation witness: regular-file check detects an
        # expected src asset replaced by a directory, independent of request.
        (root/"src/editor.js").rename(root/"src/editor.saved")
        (root/"src/editor.js").mkdir()
        reject(lambda:fixture_routes(root))
        (root/"src/editor.js").rmdir()
        (root/"src/editor.saved").rename(root/"src/editor.js")
        outside=Path(directory)/"outside.js";outside.write_bytes(b"synthetic-outside")
        symlink=root/"src/alias.js";status="NOT RUN: host symlink permission"
        try:symlink.symlink_to(outside)
        except OSError as e:
            if getattr(e,'winerror',None)!=1314 and e.errno not in (1,13):raise
        else:
            reject(lambda:fixture_routes(root))
            source=Path(__file__).with_name("fixture_routes.py").read_text(encoding="utf-8")
            old=' or file.resolve(strict=True)!=file'
            need(source.count(old)==1,"mutation anchor")
            ns={"__name__":"mutant"}
            exec(compile(source.replace(old,""),"<synthetic-omitted-realpath>","exec"),ns)
            need(ns["fixture_routes"](root)["/src/alias.js"][0]==b"synthetic-outside","nonvacuous omitted guard")
            symlink.unlink()
            need(ns["fixture_routes"](root)==routes,"positive nonvacuity")
            status="PASS"
        print(json.dumps({"positive_routes":len(expected),"literal_absent":5,"request_target_controls":5,"negative_root_missing_directory":3,"symlink_and_omission":status,"FP":0,"FN":0},sort_keys=True))
if __name__=="__main__":main()
