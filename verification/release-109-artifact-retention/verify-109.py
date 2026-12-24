"""Independent local tarfile verifier for the deterministic .109 design. Never extracts."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import stat
import tarfile

SOURCE = "96bb8170966ce3062b6455a82a6588fea373320b"
TREE = "1c120af91fcbfc6daa095250bb64a06c6afccf1c"
LOCK = "dbc628e5f7e653a5f4b0c7b794d5ee35d0259c19"
MAX_FILE = 8 * 1024 * 1024
MAX_TOTAL = 32 * 1024 * 1024
BLOCK = 512
MAX_PATHS = 128


def require(ok, error):
    if not ok:
        raise ValueError(error)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "Duplicate JSON key")
        result[key] = value
    return result


def read_regular(path, cap):
    prior = path.lstat()
    require(stat.S_ISREG(prior.st_mode) and prior.st_nlink == 1 and prior.st_size <= cap,
            "Expected a bounded unaliased regular file")
    with path.open("rb") as source:
        data = source.read(cap + 1)
    after = path.lstat()
    require((after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns) ==
            (prior.st_dev, prior.st_ino, prior.st_size, prior.st_mtime_ns, prior.st_ctime_ns) and
            len(data) == prior.st_size, "File changed during verification")
    return data


def allowed(path):
    return path in ("index.html", "_headers") or (
        bool(re.fullmatch(r"(?:src|vendor)/[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}", path)) and
        not path.endswith(".")
    )


def canonical_json(value):
    return json.dumps(value, ensure_ascii=True, separators=(",", ":")).encode("ascii")


def verify(directory, expected_payload, expected_manifest, fixture):
    require(re.fullmatch(r"[a-f0-9]{64}", expected_payload) and
            re.fullmatch(r"[a-f0-9]{64}", expected_manifest),
            "Expected separately recorded canonical payload and file-manifest digests")
    require(stat.S_ISDIR(directory.lstat().st_mode), "Expected real bundle directory")
    require(sorted(p.name for p in directory.iterdir()) == ["manga-static.tar", "manifest.json"],
            "Unexpected local bundle inventory")
    metadata_bytes = read_regular(directory / "manifest.json", 1024 * 1024)
    m = json.loads(metadata_bytes.decode("utf-8"), object_pairs_hook=unique_object)
    require(isinstance(m, dict) and m.get("format") == "manga-109-deterministic-ustar-offline-v1" and
            m.get("archiveFile") == "manga-static.tar" and m.get("sourceNodePin") == "v24.22.3" and
            m.get("builderRuntimeProvenByThisBundle") is False,
            "Unknown manifest profile or unsupported builder claim")
    if fixture:
        require(m.get("mode") == "synthetic-fixture" and m.get("sourceSha") is None and
                m.get("sourceTree") is None and m.get("sourceLockBlob") is None and
                m.get("appVersion") is None, "Expected synthetic fixture, not a release receipt")
    else:
        require((m.get("mode"), m.get("sourceSha"), m.get("sourceTree"), m.get("sourceLockBlob"),
                 m.get("appVersion")) == ("actual-local-stage", SOURCE, TREE, LOCK, "0.14.109"),
                "Wrong release source, tree, lock or version")
    require(m.get("payloadDigest") == expected_payload and m.get("manifestDigest") == expected_manifest,
            "Manifest does not match separately recorded stage digests")

    archive = read_regular(directory / "manga-static.tar", MAX_TOTAL + MAX_PATHS * 2 * BLOCK + 2 * BLOCK)
    require(len(archive) > 2 * BLOCK and len(archive) % BLOCK == 0, "Malformed inner archive")
    require(type(m.get("archiveBytes")) is int and len(archive) == m["archiveBytes"] and
            sha(archive) == m.get("archiveDigest"), "Wrong inner archive bytes or digest")
    rows, names, offset, total = [], set(), 0, 0
    payload = hashlib.sha256(b"manga-static-artifact-payload-v1\n")
    stamp = version = None
    # Use only standard-library tar reading; no extraction or decompression.
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:") as handle:
        for member in handle:
            path = member.name
            require(len(rows) < MAX_PATHS and allowed(path) and path.casefold() not in names and
                    (not rows or rows[-1][0] < path), "Unapproved, duplicate or unordered archive path")
            names.add(path.casefold())
            require(member.type == tarfile.REGTYPE and not member.linkname and not member.pax_headers and
                    member.uid == member.gid == member.mtime == 0 and member.mode == 0o644 and
                    not member.uname and not member.gname and member.devmajor == member.devminor == 0 and
                    0 <= member.size <= MAX_FILE, "Non-canonical archive member")
            require(member.offset == offset and member.offset_data == offset + BLOCK,
                    "Hidden extension or unaccounted archive bytes")
            h = archive[offset:offset + BLOCK]
            require(h[:100] == path.encode("ascii").ljust(100, b"\0") and h[156:157] == b"0" and
                    h[257:265] == b"ustar\x0000" and not any(h[157:257]) and not any(h[265:]) and
                    h[100:124] == b"0000644\0" + b"0000000\0" * 2 and
                    h[124:136] == f"{member.size:011o}".encode("ascii") + b"\0" and
                    h[136:148] == b"00000000000\0",
                    "Unexpected inner tar profile")
            check_sum = sum(h[:148]) + 8 * ord(" ") + sum(h[156:])
            require(h[148:156] == f"{check_sum:06o}".encode("ascii") + b"\x00 ", "Wrong tar checksum")
            total += member.size
            require(total <= MAX_TOTAL, "Exceeded total payload budget")
            content = handle.extractfile(member).read(MAX_FILE + 1)
            require(len(content) == member.size, "Truncated archive member")
            end = member.offset_data + member.size
            offset = member.offset_data + ((member.size + BLOCK - 1) // BLOCK) * BLOCK
            require(not any(archive[end:offset]), "Non-zero archive padding")
            payload.update(f"{len(path)}:{path}:{len(content)}:".encode("ascii"))
            payload.update(content)
            rows.append([path, len(content), sha(content)])
            if path == "src/build-info.js":
                stamp = content
            if path == "src/version.js":
                version = content

    require(len(archive) == offset + 2 * BLOCK and not any(archive[offset:]),
            "Missing or extra archive terminator")
    require({"index.html", "_headers"} <= names, "Missing static entrypoint or headers")
    if not fixture:
        require(len(rows) == 60 and sum(row[0].startswith("vendor/") for row in rows) == 7 and
                stamp == f'export const BUILD_COMMIT = "{SOURCE}";\n'.encode("ascii") and
                version == b'export const APP_VERSION = "0.14.109";\n', "Wrong pinned stage inventory or source stamp")
    manifest = sha(b"manga-static-artifact-manifest-v1\n" + canonical_json(rows) + b"\n")
    require(type(m.get("fileCount")) is int and type(m.get("byteCount")) is int and
            m.get("fileCount") == len(rows) and m.get("byteCount") == total and m.get("files") == rows and
            payload.hexdigest() == expected_payload and manifest == expected_manifest,
            "Archive canonical payload or file manifest changed")
    return {
        "result": "local-offline-archive-verified-not-attested",
        "mode": m["mode"],
        "archiveDigest": sha(archive),
        "archiveBytes": len(archive),
        "manifestFileSha256": sha(metadata_bytes),
        "payloadDigest": payload.hexdigest(),
        "manifestDigest": manifest,
        "files": len(rows),
        "payloadBytes": total,
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("bundle", type=Path)
    p.add_argument("expected_payload")
    p.add_argument("expected_file_manifest")
    p.add_argument("--fixture", action="store_true")
    args = p.parse_args()
    try:
        print(json.dumps(verify(args.bundle, args.expected_payload, args.expected_file_manifest, args.fixture)))
    except (OSError, ValueError, TypeError, KeyError, tarfile.TarError) as error:
        p.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
