#!/usr/bin/env python3
"""Dev-only PaddleOCR benchmark runner (not an app/runtime dependency)."""
from __future__ import annotations

import argparse
import json
import os
import platform
import re
import sys
from tempfile import TemporaryDirectory
import time
import unicodedata
from pathlib import Path

import psutil

sys.stdout.reconfigure(encoding="utf-8")

HERE = Path(__file__).resolve().parent
MANIFEST = json.loads((HERE / "manifest.json").read_text(encoding="utf-8"))
parser = argparse.ArgumentParser()
parser.add_argument("--cold", action="store_true",
                    help="use an empty temporary PaddleX cache for this run")
args = parser.parse_args()
def normalize(text: str) -> str:
    value = unicodedata.normalize("NFC", str(text or "")).lower()
    return re.sub(r"[ \t\n\r\f\v]+", " ", value).strip(" \t\n\r\f\v")


def edit_distance(a: str, b: str) -> int:
    right = list(b)
    row = list(range(len(right) + 1))
    for i, left_char in enumerate(a, 1):
        previous = row[0]
        row[0] = i
        for j, right_char in enumerate(right, 1):
            hold = row[j]
            row[j] = min(row[j] + 1, row[j - 1] + 1, previous + (left_char != right_char))
            previous = hold
    return row[-1]


def cer(actual: str, expected: str) -> float:
    truth = normalize(expected)
    return edit_distance(normalize(actual), truth) / max(1, len(truth))


def dir_bytes(path: Path) -> int:
    try:
        return sum(item.stat().st_size for item in path.rglob("*") if item.is_file())
    except OSError:
        return 0


def rss_mb() -> float:
    return round(psutil.Process().memory_info().rss / 1024 / 1024, 1)


def benchmark(PaddleOCR, official_models: Path) -> None:
    results = []
    summaries = {}
    paddle_lang = {"en": "en", "vi": "vi", "ja": "japan"}
    for language in ("en", "vi", "ja"):
        start = time.perf_counter()
        engine = PaddleOCR(
            lang=paddle_lang[language],
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
            enable_mkldnn=False,
        )
        cold_init_ms = round((time.perf_counter() - start) * 1000)
        max_rss = rss_mb()
        cases = [item for item in MANIFEST["cases"] if item["language"] == language]
        for item in cases:
            started = time.perf_counter()
            output = engine.predict(str(HERE / "fixtures" / item["file"]))
            elapsed_ms = round((time.perf_counter() - started) * 1000)
            texts = []
            for result in output:
                if hasattr(result, "get"):
                    values = result.get("rec_texts", [])
                else:
                    values = getattr(result, "rec_texts", [])
                texts.extend(values or [])
            predicted = " ".join(texts)
            max_rss = max(max_rss, rss_mb())
            results.append({
                "id": item["id"], "language": item["language"],
                "orientation": item["orientation"], "difficulty": item["difficulty"],
                "text": item["text"], "predicted": predicted.strip(),
                "cer": round(cer(predicted, item["text"]), 4),
                "timeMs": elapsed_ms, "rssMb": max_rss,
            })
        summaries[language] = {
            "coldInitMs": cold_init_ms,
            "coldCacheBytes": dir_bytes(official_models),
            "maxRssMb": max_rss,
            "meanCer": round(sum(row["cer"] for row in results
                                 if row["language"] == language) / len(cases), 4),
        }
    report = {
        "engine": "PaddleOCR",
        "version": "3.8.0",
        "python": platform.python_version(),
        "platform": platform.platform(),
        "fixtureSet": MANIFEST["version"],
        "settings": {"use_doc_orientation_classify": False, "use_textline_orientation": False,
                     "enable_mkldnn": False, "input": "raw synthetic crop",
                     "isolatedColdCache": args.cold},
        "summaries": summaries,
        "cases": results,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))

if args.cold:
    with TemporaryDirectory(prefix="manga-paddlex-") as cache:
        # PaddleX reads its settings while being imported. Never clear the user's cache.
        os.environ["PADDLE_PDX_CACHE_HOME"] = cache
        from paddleocr import PaddleOCR

        benchmark(PaddleOCR, Path(cache) / "official_models")
else:
    from paddleocr import PaddleOCR

    cache = Path(os.environ.get("PADDLE_PDX_CACHE_HOME") or (Path.home() / ".paddlex"))
    benchmark(PaddleOCR, cache / "official_models")
