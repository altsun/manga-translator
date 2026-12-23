"""Full DOM acceptance for recovery retry with isolated synthetic image timeouts."""
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from recovery_l4 import fixture, expected, inspect_zip, png, encode, check

ORIGIN = "http://127.0.0.1:9876"
ROOT = Path(__file__).resolve().parents[2]


def scenario(browser, root, baseline):
    ctx = browser.new_context(service_workers="block", accept_downloads=True)
    external = []
    dialogs = []

    def serve(route):
        url = urlsplit(route.request.url)
        if url.scheme != "http" or url.netloc != "127.0.0.1:9876":
            external.append(route.request.url)
            return route.abort()
        path = url.path.strip("/") or "index.html"
        if path == "vendor/jszip-3.10.2-jszip.min.js":
            file = ROOT / "node_modules/jszip/dist/jszip.min.js"
        elif path == "index.html" or re.fullmatch(r"src/[a-z0-9-]+\.(?:js|css)", path):
            file = root / path
        else:
            return route.fulfill(status=404)
        data = file.read_bytes()
        if path == "index.html":
            data = re.sub(rb'<link\b[^>]*href="https://[^"]+"[^>]*>', b"", data)
            data = re.sub(rb'<script\b[^>]*src="https://[^"]+"[^>]*></script>', b"", data)
        mime = {".html": "text/html", ".css": "text/css", ".js": "text/javascript"}[file.suffix]
        return route.fulfill(content_type=mime, body=data)

    def approve(dialog):
        dialogs.append(dialog.message)
        dialog.accept()

    try:
        ctx.route("**/*", serve)
        page = ctx.new_page()
        page.on("dialog", approve)
        page.goto(ORIGIN)
        page.evaluate("""matches => {
          // Keep the app and the browser's real decoder unchanged in every other
          // respect. Only two exact test PNG byte sequences get two late errors.
          const tracked = new Map(), originalCreate = URL.createObjectURL.bind(URL);
          const realDecode = HTMLImageElement.prototype.decode;
          const remaining = new Map(matches.map(s => [s, 2]));
          URL.createObjectURL = blob => {
            const url = originalCreate(blob);
            if (blob instanceof Blob && blob.type === "image/png") tracked.set(url, blob);
            return url;
          };
          HTMLImageElement.prototype.decode = async function () {
            const blob = tracked.get(this.src);
            if (blob) tracked.delete(this.src);
            await realDecode.call(this);
            if (!blob) return;
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const key = btoa(String.fromCharCode(...bytes));
            if ((remaining.get(key) ?? 0) > 0) {
              remaining.set(key, remaining.get(key) - 1);
              throw Object.assign(new DOMException("synthetic shortened read", "TimeoutError"),
                                  { shortened: true });
            }
          };
          window.remainingFixtureFaults = () => [...remaining.values()];
        }""", [encode(png(128)), encode(png(129))])
        page.locator("#projectInput").set_input_files(
            {"name": "synthetic-recovery.mtproj", "mimeType": "application/zip", "buffer": fixture(3)})
        page.wait_for_function("""() => document.querySelector('#status').textContent.includes(
                        'Đã khôi phục nền đã xoá cho 2 trang')""", timeout=20000)
        check(len(dialogs) == 1 and "2 trang chưa khôi phục" in dialogs[0], "real retry prompt")
        check(page.evaluate("remainingFixtureFaults()") == [0, 0], "scheduled faults did not fire")

        def snapshot():
            return page.evaluate("""async () => {
              const {restoreWorkspace}=await import('/src/workspace.js');
              const saved = await restoreWorkspace();
              if (!saved || saved.chapters.length !== 3) return null;
              const encode = async blob => blob ? btoa(String.fromCharCode(...new Uint8Array(
                  await blob.arrayBuffer()))) : null;
              return Promise.all(saved.chapters.map(async ({id,pages: [p]}) =>
                [id,p.id,p.cleanupReviewRecoveryOmitted ?? false,
                 p.cleanupReviewRecoveryDeferred ?? false,await encode(p.imageBlob),
                 await encode(p.cleanBlob),p.regions[0]?.cleanupReview?.status ?? null]));
            }""")

        want = expected(3, False)
        if baseline:
            want[0][2] = False
        check(snapshot() == want, "persisted retry provenance or PNG mismatch")
        page.reload()
        page.wait_for_function("""async () => (await (await import('/src/workspace.js')).restoreWorkspace())
                                ?.chapters?.[0]?.pages?.[0]?.id === 'p0'""", timeout=15000)
        check(snapshot() == want, "reload changed recovery checkpoint")
        page.locator("#btnMenu").click()
        with page.expect_download(timeout=15000) as download:
            page.locator("#btnExportProject").click()
        data = download.value.path().read_bytes()
        inspect_zip(data, want)
        page.locator("#projectInput").set_input_files(
            {"name": "synthetic-export.mtproj", "mimeType": "application/zip", "buffer": data})
        page.wait_for_function("""() => document.querySelector('#status').textContent.includes('Đã mở 3 trang')""",
                               timeout=15000)
        check(snapshot() == want, "normal UI export then import changed provenance")
        check(not external, f"unexpected external app traffic (blocked): {external}")
        print(f"PASS {'expected baseline fault' if baseline else 'candidate'}: file input, real retry prompt, persisted PNG/provenance, reload and UI archive round trip")
    finally:
        ctx.close()


if __name__ == "__main__":
    with sync_playwright() as run:
        browser = run.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"), args=["--disable-gpu"])
        scenario(browser, ROOT, False)
        if len(sys.argv) > 1:
            scenario(browser, Path(sys.argv[1]).resolve(), True)
        browser.close()
