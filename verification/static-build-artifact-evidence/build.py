"""One pinned static build evidence experiment; no release or deploy interface."""
from __future__ import annotations

import argparse
import hashlib
import inspect
import io
import json
import os
import re
import stat
import subprocess
import tarfile
import tempfile
from pathlib import Path

REPO = "altsun/manga-translator"
SOURCE = "8b4adc3c22bc7cc9a24c760741aba03d0ae34d25"
TREE = "120f1a43e724df17a3d75fdd4b26154da48363c8"
LOCK = "c753379324647d792ecf6dcdd4dbe15009c99f2e"
NODE = "24.22.3"
VERSION = "0.14.119"
BRANCH = "mana/static-build-artifact-evidence-once-20270102"
KIND = "STATIC_BUILD_VERIFICATION_ONLY_NOT_RELEASE"
PREFIX = "static-stage-verification-only/"
TAR = "static-stage-verification-only.tar"
MAX_BYTES = 2 * 1024 * 1024
PUBLIC = re.compile(r"src/[a-z][a-z0-9.-]*\.(js|css)\Z")
OID = re.compile(r"[0-9a-f]{40}\Z")
VENDOR = {
    "vendor/jszip-3.10.2-jszip.min.js": (
        "node_modules/jszip/dist/jszip.min.js", "7f839b2d4688b845c105ebf5d2f9803075f91ea0fe72bdaac176c3a04dd3d2c1"),
    "vendor/jszip-3.10.2-LICENSE.txt": (
        "node_modules/jszip/LICENSE.markdown", "566c953c6090b1218ca6217dd7359d45dde46581968586dc607d59a78af6a9c4"),
    "vendor/tesseract.js-7.0.0-tesseract.min.js": (
        "node_modules/tesseract.js/dist/tesseract.min.js", "000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e"),
    "vendor/tesseract.js-7.0.0-worker.min.js": (
        "node_modules/tesseract.js/dist/worker.min.js", "576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d"),
    "vendor/tesseract.js-7.0.0-LICENSE.txt": (
        "node_modules/tesseract.js/LICENSE.md", "b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1"),
    "vendor/tesseract.js-7.0.0-tesseract.min.js.LICENSE.txt": (
        "node_modules/tesseract.js/dist/tesseract.min.js.LICENSE.txt", "cdf963ced7d25a0f98901a547647b4d6e2dbe0197fd78c87a059a87b0e542fe2"),
    "vendor/tesseract.js-7.0.0-worker.min.js.LICENSE.txt": (
        "node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt", "45f54171aeaa1d10c0c1a66f374b7bba1f02472b1487fbe892eec04f840002ac"),
}


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True) + "\n").encode()


def safe_environment():
    allowed = {"PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "WINDIR", "COMSPEC", "APPDATA",
               "LOCALAPPDATA", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL"}
    return {key: value for key, value in os.environ.items() if key.upper() in allowed}


def git(repo, env, *args):
    result = subprocess.run(["git", "--no-optional-locks", "-c", "core.fsmonitor=false",
                             "-C", str(repo), *args], env=env, check=True,
                            stdin=subprocess.DEVNULL, capture_output=True, timeout=20)
    return result.stdout


def ordinary(path, *, directory=False):
    info = path.lstat()
    need(not path.is_symlink() and not getattr(info, "st_file_attributes", 0) & 0x400
         and (stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)),
         "nonordinary path")
    return info


def expected_files(source, env):
    need(git(source, env, "rev-parse", "HEAD").strip().decode() == SOURCE and
         git(source, env, "rev-parse", "HEAD^{tree}").strip().decode() == TREE and
         not git(source, env, "status", "--porcelain=v1", "--untracked-files=all"), "source identity")
    need(git(source, env, "rev-parse", "HEAD:package-lock.json").strip().decode() == LOCK,
         "lock identity")
    need(json.loads(git(source, env, "show", "HEAD:package.json"))["version"] == VERSION and
         git(source, env, "show", "HEAD:.node-version").strip().decode() == NODE, "version/tool pin")
    raw = git(source, env, "ls-tree", "-r", "-z", "--full-tree", SOURCE, "--",
              "index.html", "hosting/_headers", "src/")
    files = {}
    for row in raw.split(b"\0"):
        if not row:
            continue
        meta, path = row.split(b"\t", 1)
        mode, kind, oid = meta.decode().split()
        path = path.decode("utf-8", "strict")
        if path not in ("index.html", "hosting/_headers") and not PUBLIC.fullmatch(path):
            continue
        need(kind == "blob" and mode in ("100644", "100755") and OID.fullmatch(oid), "source entry")
        name = "_headers" if path == "hosting/_headers" else path
        need(name not in files, "duplicate source entry")
        files[name] = (f'export const BUILD_COMMIT = "{SOURCE}";\n'.encode()
                       if path == "src/build-info.js" else git(source, env, "cat-file", "blob", oid))
    need({"index.html", "_headers", "src/main.js", "src/build-info.js"} <= files.keys(), "required static files")
    for name, (relative, wanted) in VENDOR.items():
        path = source / relative
        # The fixed local dependency directories and files must be ordinary.
        for directory in (source / "node_modules", path.parent, source / Path(relative).parts[0] / Path(relative).parts[1]):
            ordinary(directory, directory=True)
        need(ordinary(path).st_size <= MAX_BYTES, "vendor size")
        data = path.read_bytes()
        need(digest(data) == wanted, "vendor digest")
        files[name] = data
    need(len(files) == 64 and sum(map(len, files.values())) <= MAX_BYTES, "fixed static scope")
    return files


def read_stage(stage, expected):
    ordinary(stage, directory=True)
    pending = [stage]
    actual = {}
    directories = {parent.as_posix() for name in expected for parent in Path(name).parents
                   if parent.as_posix() != "."}
    while pending:
        for path in pending.pop().iterdir():
            name = path.relative_to(stage).as_posix()
            info = path.lstat()
            if stat.S_ISDIR(info.st_mode):
                need(name in directories, "stage inventory")
                ordinary(path, directory=True)
                pending.append(path)
            else:
                need(name in expected and name not in actual, "stage inventory")
                need(ordinary(path).st_size == len(expected[name]), "stage file shape")
                actual[name] = path.read_bytes()
    need(set(actual) == set(expected), "stage inventory")
    for name, content in expected.items():
        need(actual[name] == content, "stage content")
    return actual


def archive_bytes(expected):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        for name, data in sorted(expected.items()):
            item = tarfile.TarInfo(PREFIX + name)
            item.size, item.mode, item.mtime = len(data), 0o644, 0
            item.uid = item.gid = 0
            item.uname = item.gname = ""
            tar.addfile(item, io.BytesIO(data))
    return out.getvalue()


def verify_archive(raw, expected):
    need(len(raw) <= MAX_BYTES + 128 * 1024, "archive bound")
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as tar:
        members = tar.getmembers()
        names = [m.name for m in members]
        need(names == [PREFIX + name for name in sorted(expected)], "archive inventory")
        for member, name in zip(members, sorted(expected)):
            need(member.isfile() and member.mode == 0o644 and member.uid == member.gid == 0
                 and member.mtime == 0 and not member.uname and not member.gname, "archive metadata")
            need(tar.extractfile(member).read() == expected[name], "archive content")


def run_context(policy, env, local):
    if local:
        need(os.environ.get("GITHUB_ACTIONS") != "true", "local mode in hosted action")
        return {"mode": "LOCAL_BUILD_PROOF", "hosted_run": None}
    required = {"GITHUB_ACTIONS": "true", "GITHUB_EVENT_NAME": "pull_request",
                "GITHUB_REPOSITORY": REPO, "GITHUB_REPOSITORY_ID": "1469579118",
                "GITHUB_ACTOR_ID": "23631165", "GITHUB_RUN_ATTEMPT": "1",
                "ARTIFACT_PR_BASE": SOURCE, "ARTIFACT_PR_REF": BRANCH,
                "ARTIFACT_PR_ACTION": "opened"}
    need(all(os.environ.get(key) == value for key, value in required.items()), "hosted scope")
    head, run, pr, event_sha = (os.environ.get(key, "") for key in
                               ("ARTIFACT_PR_HEAD", "GITHUB_RUN_ID", "ARTIFACT_PR_NUMBER", "GITHUB_SHA"))
    need(OID.fullmatch(head) and OID.fullmatch(event_sha) and re.fullmatch(r"[1-9][0-9]{0,19}", run)
         and re.fullmatch(r"[1-9][0-9]{0,19}", pr) and os.environ.get("GITHUB_REF") == f"refs/pull/{pr}/merge",
         "hosted identifiers")
    need(git(policy, env, "rev-parse", "HEAD").strip().decode() == head and
         not git(policy, env, "status", "--porcelain=v1", "--untracked-files=all"), "policy checkout")
    blob = git(policy, env, "rev-parse", "HEAD:.github/workflows/static-build-artifact-evidence.yml").strip().decode()
    need(OID.fullmatch(blob), "workflow blob")
    return {"mode": "HOSTED_ARTIFACT_OBSERVATION", "hosted_run": {"repository": REPO,
            "repository_id": 1469579118, "event": "pull_request", "action": "opened", "run_id": int(run),
            "attempt": 1, "pr": int(pr), "pr_head": head, "pr_base": SOURCE,
            "event_sha": event_sha, "workflow_blob": blob}}


def build(local):
    workspace = Path.cwd().resolve()
    source, output = workspace / "source", workspace / "evidence-static"
    ordinary(source, directory=True)
    need(source.resolve().parent == workspace and not os.path.lexists(source / ".hosting-dist")
         and not os.path.lexists(output), "fresh staging scope")
    policy = Path(__file__).resolve().parents[2]
    safe = safe_environment()
    with tempfile.TemporaryDirectory(prefix="mt-static-evidence-git-") as temp:
        config = Path(temp) / "empty.gitconfig"
        config.write_bytes(b"")
        env = {**safe, "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": str(config),
               "GIT_NO_REPLACE_OBJECTS": "1", "GIT_NO_LAZY_FETCH": "1", "GIT_ALLOW_PROTOCOL": "",
               "GIT_TERMINAL_PROMPT": "0"}
        context = run_context(policy, env, local)
        need(subprocess.check_output(["node", "--version"], env=safe, timeout=10).strip().decode() == "v" + NODE,
             "actual Node pin")
        expected = expected_files(source, env)
        results = []
        for _ in range(2):
            subprocess.run(["node", "scripts/prepare-pages.mjs"], cwd=source, env=safe,
                           check=True, timeout=60, stdin=subprocess.DEVNULL)
            results.append(read_stage(source / ".hosting-dist", expected))
        need(results[0] == results[1] and expected_files(source, env) == expected, "rebuild/source drift")
    raw = archive_bytes(results[0])
    need(raw == archive_bytes(results[1]), "archive nondeterminism")
    verify_archive(raw, expected)
    manifest = {"schema_version": 1, "kind": KIND, "source": {"repository": REPO, "commit": SOURCE,
                "tree": TREE, "lock_blob": LOCK, "node": NODE, "version": VERSION},
                "archive": {"name": TAR, "size": len(raw), "sha256": digest(raw)},
                "files": [{"path": name, "size": len(data), "sha256": digest(data)}
                          for name, data in sorted(expected.items())], "release_asset": False, "authority": False}
    receipt = {"schema_version": 1, "kind": KIND, **context, "source_commit": SOURCE,
               "archive_sha256": digest(raw), "two_builds_identical": True, "independent_readback": True,
               "release_asset": False, "attested": False, "authority": False}
    payloads = {TAR: raw, "manifest.json": canonical(manifest), "receipt.json": canonical(receipt)}
    checksums = "".join(f"{digest(data)}  {name}\n" for name, data in sorted(payloads.items())).encode()
    output.mkdir()  # Exclusive new output directory, never overwrite.
    for name, data in {**payloads, "SHA256SUMS": checksums}.items():
        with (output / name).open("xb") as stream:
            stream.write(data)
        need((output / name).read_bytes() == data, "output readback")
    print(json.dumps({"kind": KIND, "files": len(expected), "source": SOURCE,
                      "archive_bytes": len(raw), "archive_sha256": digest(raw),
                      "manifest_sha256": digest(payloads["manifest.json"]), "two_builds_identical": True,
                      "mode": context["mode"], "authority": False}, sort_keys=True))


def self_test():
    expected = {"index.html": b"synthetic", "src/main.js": b"fixture"}
    good = archive_bytes(expected)
    verify_archive(good, expected)
    need(good == archive_bytes(dict(reversed(list(expected.items())))), "determinism control")
    def independently_construct(rows):
        out = io.BytesIO()
        with tarfile.open(fileobj=out, mode="w", format=tarfile.USTAR_FORMAT) as tar:
            for name, data, mode in rows:
                item = tarfile.TarInfo(PREFIX + name)
                item.size, item.mode = len(data), mode
                tar.addfile(item, io.BytesIO(data))
        return out.getvalue()
    rows = [("index.html", b"synthetic", 0o644), ("src/main.js", b"fixture", 0o644)]
    verify_archive(independently_construct(rows), expected)
    wrong_data = independently_construct([(rows[0][0], b"wrongbyte", 0o644), rows[1]])
    wrong_mode = independently_construct([(rows[0][0], rows[0][1], 0o755), rows[1]])
    extra = independently_construct(rows + [("synthetic-extra", b"x", 0o644)])
    cases = [(wrong_data, "archive content"), (wrong_mode, "archive metadata"),
             (extra, "archive inventory"), (independently_construct(rows[:1]), "archive inventory"),
             (independently_construct(rows + [rows[1]]), "archive inventory")]
    for raw, reason in cases:
        try:
            verify_archive(raw, expected)
        except ValueError as error:
            need(str(error) == reason, "specific archive control")
        else:
            raise ValueError("archive negative admitted")
    source = inspect.getsource(verify_archive)
    mutants = [("tar.extractfile(member).read() == expected[name]", "True", wrong_data),
               ("member.mode == 0o644", "True", wrong_mode),
               ("names == [PREFIX + name for name in sorted(expected)]", "True", extra)]
    for before, after, witness in mutants:
        need(source.count(before) == 1, "mutation selector")
        changed = dict(globals())
        exec(compile(source.replace(before, after), "synthetic_mutant", "exec"), changed)
        changed["verify_archive"](witness, expected)  # The known-negative must expose the omission.
    with tempfile.TemporaryDirectory(prefix="mt-static-stage-control-") as temp:
        stage = Path(temp)
        (stage / "src").mkdir()
        for name, data in expected.items():
            (stage / name).write_bytes(data)
        need(read_stage(stage, expected) == expected, "stage positive")
        (stage / "index.html").write_bytes(b"wrongbyte")
        try:
            read_stage(stage, expected)
        except ValueError as error:
            need(str(error) == "stage content", "stage negative reason")
        else:
            raise ValueError("stage content admitted")
        stage_source = inspect.getsource(read_stage)
        anchor = "actual[name] == content"
        need(stage_source.count(anchor) == 1, "stage mutant selector")
        changed = dict(globals())
        exec(compile(stage_source.replace(anchor, "True"), "stage_mutant", "exec"), changed)
        need(changed["read_stage"](stage, expected)["index.html"] == b"wrongbyte", "stage omission witness")
        (stage / "index.html").write_bytes(expected["index.html"])
        (stage / "extra").write_bytes(b"synthetic")
        try:
            read_stage(stage, expected)
        except ValueError as error:
            need(str(error) == "stage inventory", "stage inventory reason")
        else:
            raise ValueError("unexpected stage file admitted")
    print(json.dumps({"artifact_positive": 2, "artifact_negative": len(cases), "stage_positive": 1,
                      "stage_negative": 2, "FP": 0, "FN": 0,
                      "source_mutants_killed": len(mutants) + 1, "authority": False}, sort_keys=True))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--self-test", action="store_true")
    modes.add_argument("--local", action="store_true")
    args = parser.parse_args()
    self_test() if args.self_test else build(args.local)
