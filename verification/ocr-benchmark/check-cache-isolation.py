"""Known-answer filesystem checks for the two actual benchmark entry points."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
PADDLE = """
import os
from pathlib import Path
cache = Path(os.environ.get("PADDLE_PDX_CACHE_HOME") or (Path.home() / ".paddlex"))
Path(os.environ["TRACE"]).write_text(str(cache), encoding="utf-8")
class PaddleOCR:
    def __init__(self, **kwargs):
        model = cache / "official_models" / "fixture-model"
        model.parent.mkdir(parents=True, exist_ok=True)
        model.write_text("fixture")
        if os.environ["FAIL"] == "1":
            raise RuntimeError("expected worker failure")
    def predict(self, _):
        return [{"rec_texts": []}]
"""
TESS = """
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
export default { async createWorker(language, _mode, { cachePath }) {
  writeFileSync(process.env.TRACE, dirname(cachePath));
  writeFileSync(join(cachePath, 'fixture-model'), 'fixture');
  if (process.env.FAIL === '1') throw Error('expected worker failure');
  return {
    async setParameters() {}, async recognize() { return { data: { text: '' } }; },
    async terminate() {},
  };
}};
"""
MANIFEST = {"version": "stub", "cases": [
    {"id": lang, "language": lang, "file": "placeholder.png", "orientation": "horizontal",
     "difficulty": "plain", "text": "known"} for lang in ("en", "vi", "ja")
]}


# Historical negative input recovered from the first #47 commit's parent
# 86cf4e403754ba08d5c1d250b00abec23a557849. These are data only. Never run
# them outside observe(), which always provides disposable home/cache roots.
LEGACY = {
    "paddle": ("paddle-before-47.py.txt",
               "9e2883f624bca5fab6eae744468ddd950bb9096108948de834c1358a1135231a"),
    "tesseract": ("tesseract-before-47.mjs.txt",
                  "1a5a876454ce722e7199f4d7458ec5556ddf2703e9b5548ef60a38eeb6a6b9c6"),
}


class ControlFailure(RuntimeError):
    def __init__(self, reason, case, detail):
        self.reason = reason
        self.detail = detail
        super().__init__(f"{case}: {reason}: {detail}")


def require(condition, reason, case, detail):
    # Deliberately not an assert: CI invokes this script with -O.
    if not condition:
        raise ControlFailure(reason, case, detail)


def legacy_source(engine):
    file, digest = LEGACY[engine]
    data = (HERE / "cache-control-fixtures" / file).read_bytes().replace(b"\r\n", b"\n")
    require(sha256(data).hexdigest() == digest, "legacy fixture hash", engine, file)
    return data


def observe(engine, configured, cold, failure, node, historical=None):
    case = f"{engine}, configured={configured}, cold={cold}, failure={failure}"
    with TemporaryDirectory(prefix="ocr cache control-") as temporary:
        parent = Path(temporary).resolve(strict=True)
        home = parent / "home"
        scratch = parent / "scratch"
        given = parent / "caller-cache"
        runner_dir = parent / "runner"
        for path in (home, scratch, given, runner_dir):
            path.mkdir()
        model_home = home / ".paddlex" / "official_models"
        model_given = given / "official_models"
        for path in (model_home, model_given, scratch / "manga-ocr-tess-cache"):
            path.mkdir(parents=True)
        sentinels = {model_home / "existing": b"do not clear home",
                     model_given / "existing": b"do not clear configured",
                     given / "outer": b"preserve Tesseract parent",
                     scratch / "manga-ocr-tess-cache" / "old": b"preserve old default"}
        for path, expected in sentinels.items():
            path.write_bytes(expected)
        trace = parent / "trace"
        # Whitelist only platform runtime essentials. No inherited engine,
        # credentials, HOME, PATH, Node preloads or Python site configuration.
        env = {key: os.environ[key] for key in ("SYSTEMROOT", "WINDIR") if key in os.environ}
        env.update(HOME=str(home), USERPROFILE=str(home), TEMP=str(scratch), TMP=str(scratch),
                   TMPDIR=str(scratch), TRACE=str(trace), FAIL="1" if failure else "0")
        if configured:
            env["PADDLE_PDX_CACHE_HOME" if engine == "paddle" else "OCR_TESS_CACHE"] = str(given)
        (runner_dir / "manifest.json").write_text(json.dumps(MANIFEST), encoding="utf-8")
        if engine == "paddle":
            run = runner_dir / "paddle_benchmark.py"
            (runner_dir / "paddleocr.py").write_text(PADDLE, encoding="utf-8")
            (runner_dir / "psutil.py").write_text("from types import SimpleNamespace\n"
                                                 "Process=lambda:SimpleNamespace(memory_info=lambda:SimpleNamespace(rss=0))\n",
                                                 encoding="utf-8")
            # The copied runner's script directory supplies both stubs. Do
            # not import real site-packages, PYTHONPATH, or user startup hooks.
            args = [sys.executable, "-E", "-S", "-B", str(run)] + (["--cold"] if cold else [])
        else:
            run = runner_dir / "tesseract_bench.mjs"
            module = runner_dir / "node_modules" / "tesseract.js"
            module.mkdir(parents=True)
            (module / "package.json").write_text('{"type":"module","exports":"./index.mjs"}', encoding="utf-8")
            (module / "index.mjs").write_text(TESS, encoding="utf-8")
            args = [node, str(run)]
        if historical is None:
            shutil.copyfile(HERE / run.name, run)
        else:
            run.write_bytes(historical)
        result = subprocess.run(args, cwd=runner_dir, env=env, capture_output=True, text=True,
                                encoding="utf-8", timeout=15)
        require(result.returncode == (1 if failure else 0), "unexpected runner result", case,
                f"exit={result.returncode}: {result.stderr}")
        for path, data in sentinels.items():
            relative = path.relative_to(parent).as_posix()
            require(path.is_file() and path.read_bytes() == data, "pre-existing data modified", case, relative)
        used = Path(trace.read_text(encoding="utf-8"))
        if engine == "paddle" and not cold:
            expected = given if configured else model_home.parent
            require(used == expected and used.is_dir(), "warm cache routing", case, str(used))
            witness = "warm-default" if not configured else "warm-configured"
        else:
            want_parent = given if engine == "tesseract" and configured else scratch
            require(used.parent == want_parent and not used.exists(), "scratch lifecycle", case, str(used))
            witness = "fresh-configured" if want_parent == given else "fresh-default"
        if failure:
            require("expected worker failure" in result.stderr, "unexpected runner failure", case, result.stderr)
        else:
            cases = json.loads(result.stdout)["cases"]
            require([row["id"] for row in cases] == ["en", "vi", "ja"], "fixture report", case, str(cases))
        return witness


def run_controls(node):
    cases = [(engine, configured, cold, failure)
             for engine, cold in (("tesseract", True), ("paddle", False), ("paddle", True))
             for configured in (False, True)
             for failure in (False, True)]
    witnesses = {}
    for engine, configured, cold, failure in cases:
        route = observe(engine, configured, cold, failure, node)
        key = (route, failure)
        witnesses[key] = witnesses.get(key, 0) + 1
    require(len(cases) == 12 and len(witnesses) == 8, "missing lifecycle witnesses", "matrix", str(witnesses))

    # Require the exact wrong sentinel to be rejected in both configurations.
    # A different failure (e.g. invalid fixture, timeout, module load failure)
    # must not satisfy a negative control.
    variants = {
        "paddle": ("home/.paddlex/official_models/existing", "caller-cache/official_models/existing"),
        "tesseract": ("scratch/manga-ocr-tess-cache/old", "caller-cache/official_models/existing"),
    }
    for engine, sentinels in variants.items():
        data = legacy_source(engine)
        for configured, expected in zip((False, True), sentinels):
            try:
                observe(engine, configured, True, False, node, historical=data)
            except ControlFailure as failure:
                require((failure.reason, failure.detail) == ("pre-existing data modified", expected),
                        "wrong historical failure", engine, str(failure))
                print(f"Historical {engine} runner rejected ({'configured' if configured else 'default'}): {expected}")
            else:
                raise ControlFailure("historical runner accepted", engine, expected)
    print("12 cache lifecycle controls passed (real entry points, local engine stubs); "
          "2 historical runner controls rejected across 4 isolated trials.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node", type=Path, help="exact Node.js executable; defaults to Node on PATH")
    args = parser.parse_args()
    node = str(args.node) if args.node is not None else shutil.which("node")
    require(node is not None and Path(node).is_absolute() and Path(node).is_file(), "missing Node", "launch", str(node))
    run_controls(node)
    print(f"OCR cache isolation: PASS (optimize={sys.flags.optimize})")
