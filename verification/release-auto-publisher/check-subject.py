"""Synthetic exact-byte witness and literal negative archive controls; normal and -O."""
import hashlib
import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile

spec = importlib.util.spec_from_file_location("inspect_subject", Path(__file__).resolve().with_name("inspect-subject.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
rows = {"index.html": b"fixture", "_headers": b"config", "src/build-info.js": b"source", "src/version.js": b"version"}
sha = lambda x: hashlib.sha256(x).hexdigest()
raw = m.pack.pack(rows)

def check(condition, message):
    if not condition:
        raise RuntimeError(message)

def reject(data, paths, digest):
    try:
        m.inspect(data, paths, digest)
    except (ValueError, tarfile.TarError):
        return
    raise RuntimeError("nonvacuity failure: negative accepted")

with tempfile.TemporaryDirectory() as d:
    output = Path(d) / "static"
    observed = m.materialize(m.inspect(raw, list(rows), sha(raw)), output)
    check(observed == {k: sha(v) for k, v in rows.items()}, "Independent expected byte identity")
    check({str(p.relative_to(output)): p.read_bytes() for p in output.rglob("*") if p.is_file()} == rows, "Materialized bytes differ")
    reject(raw+b"\0", list(rows), sha(raw+b"\0"))
    reject(raw, list(rows)[:-1], sha(raw))
    reject(raw, list(rows), '0'*64)
    reject(raw, list(rows)+['new'], sha(raw))
    reject(raw, list(rows)+['index.html'], sha(raw))
print("exact canonical archive positive: 1; literal rejection controls: 5")
