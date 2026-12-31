"""Prevalidated synthetic fixture resources; no request-derived file path."""
from pathlib import Path
import re
from urllib.parse import urlsplit

def fixture_routes(root):
    root=Path(root)
    if not root.is_absolute() or not root.is_dir() or root.resolve(strict=True)!=root:
        raise ValueError("Expected canonical absolute fixture root")
    def load(file):
        if not file.is_file() or file.resolve(strict=True)!=file or root not in file.parents:
            raise ValueError("Fixture resource is not a canonical regular file")
        return file.read_bytes()
    routes={
      "/probe":(b"<!doctype html><title>Fixture seed</title>","text/html"),
      "/":(load(root/"index.html"),"text/html"),
      "/vendor/jszip-3.10.2-jszip.min.js":(load(root/"node_modules/jszip/dist/jszip.min.js"),"text/javascript")
    }
    src=root/"src"
    if not src.is_dir() or src.resolve(strict=True)!=src:
        raise ValueError("Expected canonical fixture source directory")
    for file in src.iterdir():
        if re.fullmatch(r"[A-Za-z0-9_.-]+\.(?:js|css)",file.name):
            routes["/src/"+file.name]=(load(file),"text/css" if file.suffix==".css" else "text/javascript")
    return routes

def route_for(target,routes):
    try:
        part=urlsplit(target)
    except ValueError:
        return None
    return routes.get(part.path) if not part.scheme and not part.netloc else None
