"""Native Chromium acceptance for the synthetic reconstruction fixtures (no network)."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", help="Native Chromium executable (default: Playwright Chromium)")
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[2]
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium, headless=True)
        page = browser.new_page(service_workers="block")

        def asset(route):
            url = urlparse(route.request.url)
            if url.netloc != "fixture.invalid":
                raise AssertionError(f"unexpected external request to {url.netloc}")
            if url.path == "/":
                return route.fulfill(content_type="text/html", body="<!doctype html>")
            path = (repo / url.path.lstrip("/")).resolve()
            assert path.is_relative_to(repo) and path.suffix in {".mjs", ".js"}
            return route.fulfill(content_type="text/javascript", body=path.read_bytes())

        page.route("**/*", asset)
        page.goto("https://fixture.invalid/")
        result = page.evaluate("""async () => (await import('/verification/reconstruct-cleanup/browser-probe.mjs')).probe()""")
        print(json.dumps(result, sort_keys=True))
        assert all(result[k]["wrong"] == 0 and result[k]["flat"] == 1 and result[k]["calls"] == 0
                   for k in ["white", "offwhite"])
        assert result["stripe"]["wrong"] == 0 and result["stripe"]["reconstructed"] == 1
        assert result["split"]["calls"] == 1 and result["split"]["flat"] == 0
        assert result["hole"]["calls"] == 1 and result["hole"]["reconstructed"] == 0
        assert result["keep"]["processed"] == 0 and result["keep"]["wrong"] == 0
        assert result["punctuation"]["wrong"] == 0 and result["punctuation"]["flat"] == 1
        assert result["punctuation"]["fallback"] == 0 and result["punctuation"]["calls"] == 0
        assert result["overhang"]["reconstructed"] == 0 and result["overhang"]["calls"] == 1
        assert result["overhang"]["fallback"] == 0 and result["overhang"]["processed"] == 1
        assert result["halo"]["reconstructed"] == 1 and result["halo"]["wrong"] == 0
        assert result["halo"]["calls"] == 0
        assert all(result[k]["wrong"] == 0 and result[k]["flat"] == 1 and result[k]["calls"] == 0
                   for k in ["dash", "unrelatedLine"])
        assert all(result[k]["wrong"] == 0 and result[k]["flat"] == 1 and result[k]["calls"] == 0
                   for k in ["strongContour", "faintContour231", "faintContour242", "diagonalContour", "gradientGlyph"])
        assert result["actualMask"] == {"large": 288, "small": 60, "rim": 0, "dims": [1, 4, 512, 512]}
        assert result["completeModel"]["calls"] == 1 and result["completeModel"]["processed"] == 1
        assert result["completeModel"]["flat"] == 0 and result["completeModel"]["reconstructed"] == 0
        assert result["completeModel"]["fallback"] == 0
        assert result["completeModel"]["wrong"] == 0 and result["completeModel"]["skipped"] == 0
        assert result["blockedModel"]["processed"] == 0 and result["blockedModel"]["skipped"] == 1
        assert result["blockedModel"]["wrong"] == 0 and result["blockedModel"]["calls"] == 0
        assert result["paperTip"]["flat"] == 1 and result["paperTip"]["calls"] == 0
        assert result["paperTip"]["wrong"] == 0, "remove every procedural glyph, preserve the contour and mottled raster"
        # The weak local ring rejects the early sparse paper choice, but the
        # independently authored raster still admits the existing sealed path.
        mixed=result["mixedTip"]
        assert mixed["initialPaper"] is None and mixed["processed"] == 1
        assert mixed["flat"] == 1 and mixed["reconstructed"] == 0
        assert mixed["calls"] == 0 and mixed["fallback"] == 0 and mixed["skipped"] == 0
        assert mixed["glyphExpected"] == 101 and mixed["glyphCleared"] == 101
        assert mixed["wrong"] == 0, "erase every labelled glyph pixel, preserving weak-ring paper and rim"
        assert len(result["shortRimArt"]) == 8
        assert all(x["wrong"] == 0 and x["skipped"] == 1 and
                   x["processed"] == 0 and x["calls"] == 0 and x["reason"] == "legacy-conflict" and
                   x["initialPaper"] is None
                   for x in result["shortRimArt"]), "ambiguous artwork survives byte-for-byte without a model"
        assert len(result["shortRimGlyph"]) == 4
        assert all(x["corePaper"] == 15 and x["rimChanged"] == 0 and
                   x["flat"] == 1 and x["processed"] == 1 and x["calls"] == 0 and
                   x["wrong"] == 0 and x["initialPaper"] is None
                   for x in result["shortRimGlyph"]), "small glyphs still clean through native Canvas"
        assert len(result["overlapCases"]) == 2
        for overlap in result["overlapCases"]:
            assert overlap["wrong"] == 0 and overlap["protectedArea"] == 0
            assert overlap["processed"] == 1 and overlap["flat"] == 1 and overlap["calls"] == 0
            assert overlap["skipped"] == 2
            assert all(x=={"status":"skipped","reason":"legacy-conflict","review":True,"hasShape":False}
                       for x in overlap["outcome"][:2]), "refused artwork and overlapping manual target must both stop"
            assert overlap["outcome"][2]["status"] == "flat"
        early=result["initialPaperPositive"]
        assert early["initialPaper"] == [255,255,255] and early["wrong"] == 0
        assert early["processed"] == 1 and early["flat"] == 1 and early["calls"] == 0
        browser.close()
