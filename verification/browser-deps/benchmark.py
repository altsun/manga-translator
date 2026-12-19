"""Compare two clean source checkouts with Chromium and an isolated latency fixture.

Replay: python verification/browser-deps/benchmark.py BASE CANDIDATE --runs 9
Needs Python Playwright and Chromium (override CHROMIUM_PATH). No external links
are opened: the same library/worker stubs run in both apps. This reports
startup and first OCR UI timing under stipulated delays, not real inference.
"""
import argparse
import asyncio
import json
import os
from pathlib import Path
import statistics
from urllib.parse import urlsplit

from playwright.async_api import async_playwright

ORIGIN = "http://127.0.0.1:8765"
HEADERS = {
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
    "access-control-allow-origin": "*",
}
SEED = """
<script type="module">
import { makeProject } from "/src/workspace-model.js";
import { persistProject } from "/src/workspace.js";
import { makeRegion } from "/src/regions.js";
const canvas = document.createElement("canvas");
canvas.width = 80; canvas.height = 100;
const ctx = canvas.getContext("2d");
ctx.fillStyle = "white"; ctx.fillRect(0, 0, 80, 100);
ctx.fillStyle = "black"; ctx.fillRect(19, 20, 18, 14);
const project = makeProject();
const regions = [makeRegion({cls:"manual", box:{x:10,y:10,w:40,h:35}})];
project.pages = [{id:"benchmark", name:"benchmark.png", width:80, height:100,
  imageBlob:await new Promise(r=>canvas.toBlob(r)), regions}];
project.activeId = "benchmark";
project.settings.autoFontMatch = false;
project.settings.transProvider = "offline";
await persistProject(project);
document.body.dataset.seeded = "yes";
</script>
"""
OCR = """
globalThis.Tesseract = {
  createWorker: async (_lang, _engine, opts) => {
    globalThis.__benchmarkWorkerPath = opts.workerPath ?? null;
    await new Promise(resolve => setTimeout(resolve, 35));
    return {
      setParameters: async () => {},
      recognize: async () => {
        await new Promise(resolve => setTimeout(resolve, 45));
        return { data: { text: "OCR fixture", tsv: "" } };
      }
    };
  }
};
"""
EXTERNAL = {
    "ort": (0.210, "globalThis.ort = { env: { wasm: {} } }"),
    "ocr": (0.180, OCR),
    "zip": (0.130, "globalThis.JSZip = function FakeZip() {}"),
    "icons": (0.070, "globalThis.lucide = { createIcons() {} }"),
}
PRESS_OCR = """
() => new Promise(resolve => {
  const status = document.querySelector("#status");
  const start = performance.now();
  const watched = new MutationObserver(() => {
    if (!status.textContent.startsWith("OCR xong") && !status.title.startsWith("OCR xong")) return;
    watched.disconnect();
    resolve(performance.now() - start);
  });
  watched.observe(status, {characterData:true, childList:true, subtree:true, attributes:true});
  document.querySelector("#btnOcr").click();
})
"""


def asset_kind(path):
    if path.endswith("/ort.webgpu.min.js"):
        return "ort"
    if path.endswith("/tesseract.min.js") or path.endswith("-tesseract.min.js"):
        return "ocr"
    if path.endswith("/jszip.min.js") or path.endswith("-jszip.min.js"):
        return "zip"
    if path.endswith("/lucide.min.js"):
        return "icons"
    return None


async def trial(browser, root, candidate):
    context = await browser.new_context(service_workers="block")
    page = await context.new_page()
    requests = []

    async def serve(route):
        url = urlsplit(route.request.url)
        path = url.path
        kind = asset_kind(path)
        if kind:
            requests.append(kind)
            wait, body = EXTERNAL[kind]
            await asyncio.sleep(wait)
            return await route.fulfill(content_type="text/javascript", headers=HEADERS, body=body)
        if url.netloc == "fonts.googleapis.com":
            return await route.fulfill(content_type="text/css", headers=HEADERS, body="")
        if url.netloc != "127.0.0.1:8765":
            return await route.abort()
        if path == "/seed":
            return await route.fulfill(content_type="text/html", headers=HEADERS, body=SEED)
        target = (root / (path.lstrip("/") or "index.html")).resolve()
        if not target.is_relative_to(root) or not target.is_file():
            return await route.abort()
        content_type = {
            ".js": "text/javascript", ".html": "text/html", ".css": "text/css",
        }.get(target.suffix)
        return await route.fulfill(path=target, content_type=content_type, headers=HEADERS)

    await context.route("**/*", serve)
    try:
        await page.goto(ORIGIN + "/seed")
        await page.wait_for_function("document.body.dataset.seeded === 'yes'")
        assert not requests, requests
        await page.goto(ORIGIN, wait_until="domcontentloaded")
        ready = await page.wait_for_function(
            """() => document.querySelector('#pageImg')?.naturalWidth === 80 &&
               typeof globalThis.__mtUseWebGPU === 'boolean' && performance.now()"""
        )
        ready_ms = await ready.json_value()
        startup = list(requests)
        expected = {"icons"} if candidate else set(EXTERNAL)
        assert set(startup) == expected and len(startup) == len(expected), startup

        ocr_ms = await asyncio.wait_for(page.evaluate(PRESS_OCR), 6)
        assert await page.locator("#overlay").count() == 1
        assert await page.evaluate("crossOriginIsolated"), "retain cross-origin isolation"
        assert requests.count("ocr") == 1, requests
        if candidate:
            worker = await page.evaluate("globalThis.__benchmarkWorkerPath")
            assert worker == ORIGIN + "/vendor/tesseract.js-7.0.0-worker.min.js", worker
        assert "ort" in requests if not candidate else "ort" not in requests
        assert "zip" in requests if not candidate else "zip" not in requests
        return {"ready_ms": ready_ms, "first_ocr_ms": ocr_ms, "startup_requests": startup}
    finally:
        await context.close()


async def main(options):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"),
            headless=True, args=["--disable-background-networking"],
        )
        try:
            trials = {"baseline": [], "candidate": []}
            pairs = [(False, "baseline", options.base), (True, "candidate", options.candidate)]
            for run in range(options.runs):
                for candidate, name, root in (reversed(pairs) if run % 2 else pairs):
                    trials[name].append(await trial(browser, root.resolve(), candidate))
        finally:
            await browser.close()
    report = {}
    for name, rows in trials.items():
        report[name] = {
            "ready_median_ms": round(statistics.median(row["ready_ms"] for row in rows), 1),
            "first_ocr_median_ms": round(statistics.median(row["first_ocr_ms"] for row in rows), 1),
            "raw": rows,
        }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("base", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--runs", type=int, default=9, choices=range(1, 21))
    asyncio.run(main(parser.parse_args()))
