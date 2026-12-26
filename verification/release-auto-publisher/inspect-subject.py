"""Inspect exact canonical TAR and materialize only an independently known inventory."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import stat
import sys
import tarfile

spec = importlib.util.spec_from_file_location("release_pack", Path(__file__).resolve().parent.parent / "release-attestation-workflow" / "pack.py")
pack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pack)

def inspect(subject, expected, digest):
    pack.demand(type(subject) is bytes and 0 < len(subject) <= 34 * 1024 * 1024, "Subject limit")
    pack.demand(hashlib.sha256(subject).hexdigest() == digest, "Subject digest mismatch")
    pack.demand(type(expected) is list and 0 < len(expected) <= 128 and len(set(expected)) == len(expected), "Independent inventory required")
    entries = {}
    with tarfile.open(fileobj=io.BytesIO(subject), mode="r:") as archive:
        for m in archive:
            pack.demand(m.name in expected and m.name not in entries and m.type == tarfile.REGTYPE and 0 <= m.size <= pack.MAX_FILE, "Unknown, duplicate or nonregular member")
            stream = archive.extractfile(m)
            data = stream.read(pack.MAX_FILE + 1)
            pack.demand(len(data) == m.size, "Invalid member bytes")
            entries[m.name] = data
    pack.demand(set(entries) == set(expected) and pack.pack(entries) == subject, "Noncanonical archive or missing member")
    return entries

def materialize(entries, target):
    # Input must first have passed inspect(); pack enforces canonical safe paths.
    pack.pack(entries)
    target.mkdir(mode=0o700)
    for name, data in sorted(entries.items()):
        p = target / name
        p.parent.mkdir(mode=0o700, exist_ok=True)
        with p.open("xb") as file:
            file.write(data)
    return {name: hashlib.sha256(data).hexdigest() for name, data in sorted(entries.items())}

def main():
    source, inventory, digest, target = sys.argv[1:]
    source = Path(source)
    info = source.lstat()
    pack.demand(stat.S_ISREG(info.st_mode) and info.st_size <= 34 * 1024 * 1024, "Bad subject file")
    with source.open("rb") as f:
        data = f.read(34 * 1024 * 1024 + 1)
    inv = Path(inventory).read_text(encoding="utf-8")
    pack.demand(len(inv) <= 32 * 1024, "Inventory limit")
    print(json.dumps(materialize(inspect(data, json.loads(inv), digest), Path(target)), sort_keys=True))

if __name__ == "__main__":
    main()
