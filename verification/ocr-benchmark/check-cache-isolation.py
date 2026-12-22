"""Known-answer filesystem checks for the two actual benchmark entry points."""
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
Path(os.environ["TRACE"]).write_text(str(cache))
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


def observe(engine, configured, cold, failure):
    with TemporaryDirectory(prefix="ocr-cache-control-") as temporary:
        parent = Path(temporary)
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
        env = os.environ.copy()
        for key in ("PADDLE_PDX_CACHE_HOME", "OCR_TESS_CACHE"):
            env.pop(key, None)
        env.update(HOME=str(home), USERPROFILE=str(home), TEMP=str(scratch), TMPDIR=str(scratch),
                   TRACE=str(trace), FAIL="1" if failure else "0", PYTHONPATH=str(runner_dir),
                   PYTHONDONTWRITEBYTECODE="1")
        if configured:
            env["PADDLE_PDX_CACHE_HOME" if engine == "paddle" else "OCR_TESS_CACHE"] = str(given)
        (runner_dir / "manifest.json").write_text(json.dumps(MANIFEST))
        if engine == "paddle":
            run = runner_dir / "paddle_benchmark.py"
            shutil.copyfile(HERE / run.name, run)
            (runner_dir / "paddleocr.py").write_text(PADDLE)
            (runner_dir / "psutil.py").write_text("from types import SimpleNamespace\n"
                                                 "Process=lambda:SimpleNamespace(memory_info=lambda:SimpleNamespace(rss=0))\n")
            args = [sys.executable, str(run)] + (["--cold"] if cold else [])
        else:
            run = runner_dir / "tesseract_bench.mjs"
            shutil.copyfile(HERE / run.name, run)
            node = runner_dir / "node_modules" / "tesseract.js"
            node.mkdir(parents=True)
            (node / "package.json").write_text('{"type":"module","exports":"./index.mjs"}')
            (node / "index.mjs").write_text(TESS)
            args = ["node", str(run)]
        result = subprocess.run(args, cwd=runner_dir, env=env, capture_output=True, text=True, timeout=15)
        assert (result.returncode != 0) == failure, result.stderr
        assert all(path.is_file() and path.read_bytes() == data for path, data in sentinels.items()), (
            engine, configured, cold, failure, "pre-existing data modified"
        )
        used = Path(trace.read_text())
        if engine == "paddle" and not cold:
            assert used == (given if configured else model_home.parent)
        else:
            want_parent = given if engine == "tesseract" and configured else scratch
            assert used.parent == want_parent and not used.exists(), (engine, used, "scratch lifecycle")
        if failure:
            assert "expected worker failure" in result.stderr
        else:
            assert len(json.loads(result.stdout)["cases"]) == 3


for configuration in (False, True):
    for failure in (False, True):
        observe("tesseract", configuration, True, failure)
        for cold in (False, True):
            observe("paddle", configuration, cold, failure)
print("12 cache lifecycle controls passed (real entry points, local engine stubs).")
