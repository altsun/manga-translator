"""Offline, synthetic recovery acceptance. Requires Python Playwright and local JSZip."""
import base64
import io
import json
import os
import re
import struct
import subprocess
import sys
import zlib
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile, ZIP_DEFLATED

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
BASE = "e3d77bf900b1f1e69b7ada7afd78bd1dc1845b8f"
ORIGIN = "http://127.0.0.1:9876"
HERE = Path(__file__).parent


def check(ok, reason):
    if not ok:
        raise AssertionError(reason)


def png(i):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
    pixels = (b"\0" + bytes([i, 123, 70]) * 16) * 16
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 16, 16, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b""))


def archive(files, meta):
    buf = io.BytesIO()
    with ZipFile(buf, "w", ZIP_DEFLATED) as out:
        for name, data in files.items():
            out.writestr(name, data)
        out.writestr("project.json", json.dumps(meta))
    return buf.getvalue()


def fixture(n):
    files, chapters = {}, []
    for i in range(n):
        region = dict(id="r", x=1, y=1, w=10, h=10, style=dict(eraseMode="none"),
                      cleanupReview=dict(status="pending"))
        page = dict(id=f"p{i}", width=16, height=16, regions=[region])
        inner = f"chapters/{i+1:04}.mtproj"
        files[inner] = archive({"a.png": png(i)}, dict(version=1, pages=[dict(page, imageFile="a.png")]))
        region["style"]["eraseMode"] = "text"
        page["reviewCleanFile"] = f"review-clean/{i+1:04}-0001.png"
        files[page["reviewCleanFile"]] = png(128+i)
        if i % 2 == 0:
            page.update(cleanupReviewRecoveryOmitted=True, cleanManualStrokes=[dict(method="flat-brush")])
        chapters.append(dict(id=f"c{i}", chapterFile=inner, pages=[page]))
    return archive(files, dict(app="manga-translator", version=3, chapters=chapters, pages=dict(workspaceFormat=3)))


def encode(data):
    return base64.b64encode(data).decode()


def expected(n, deferred):
    # A third, unaffected sibling in each triple is always admitted directly.
    rows = []
    for i in range(n):
        waiting = deferred and i % 3 != 2
        rows.append([f"c{i}", f"p{i}", i % 2 == 0 or waiting, waiting, encode(png(i)),
                     None if waiting else encode(png(128+i)), "pending"])
    return rows


def inspect_zip(data, want):
    with ZipFile(io.BytesIO(data)) as outer:
        chapters = json.loads(outer.read("project.json"))["chapters"]
        check(len(chapters) == len(want), "chapter count")
        for ch, row in zip(chapters, want):
            p, = ch["pages"]
            with ZipFile(io.BytesIO(outer.read(ch["chapterFile"]))) as inner:
                q, = json.loads(inner.read("project.json"))["pages"]
                check(q["id"] == p["id"] and not q.get("cleanFile"), "unsafe nested page")
                original = encode(inner.read(q["imageFile"]))
            clean = encode(outer.read(p["reviewCleanFile"])) if p.get("reviewCleanFile") else None
            actual = [ch["id"], p["id"], p.get("cleanupReviewRecoveryOmitted", False),
                      p.get("cleanupReviewRecoveryDeferred", False), original, clean,
                      p["regions"][0]["cleanupReview"]["status"] if p["regions"] else None]
            check(actual == row, f"ZIP mismatch {row[:4]} vs {actual[:4]}")


def scenario(browser, old, mode, n):
    ctx = browser.new_context(service_workers="block")
    tab = ctx.new_page()
    root = old if mode == "counterexample" else ROOT
    blocked = []

    def serve(route):
        url = route.request.url
        path = urlsplit(url).path
        if url == ORIGIN + "/":
            return route.fulfill(content_type="text/html", body="<!doctype html><title>synthetic</title>")
        if url == ORIGIN + "/vendor/jszip-3.10.2-jszip.min.js":
            file = ROOT / "node_modules/jszip/dist/jszip.min.js"
        elif url == ORIGIN + path and re.fullmatch(r"/src/[a-z0-9-]+\.js", path):
            file = root / path[1:]
        else:
            blocked.append(url)
            return route.abort()
        return route.fulfill(content_type="text/javascript", body=file.read_bytes())

    ctx.route("**/*", serve)
    source = (root / "src/main.js").read_text(encoding="utf8")
    start = source.index("async function retryDeferredRecovery(")
    retry = source[start:source.index("async function activateProject(", start)]
    early, late = expected(n, True), expected(n, False)

    def boot():
        tab.evaluate((HERE / "recovery-browser.js").read_text(encoding="utf8"))

    def verify(want, phase):
        rows = tab.evaluate("snapshot()")
        editor = (root / "src/main.js").read_text(encoding="utf8")
        warning = editor[editor.index("function cleanupRecoveryWarningMessages("):
                         editor.index("async function retryDeferredRecovery(")]
        messages = tab.evaluate("(" + warning + ")(current)")
        locations = [f"Chương {i+1}, trang 1:" for i, row in enumerate(want) if row[2]]
        check(len(messages) == len(locations) and all(msg.startswith(loc) for msg, loc in zip(messages, locations)),
              f"{mode}/{phase}: incorrect warning locations")
        check(rows == want, f"{mode}/{phase}: {[(a[:4], b[:4]) for a,b in zip(rows,want) if a!=b][:3]}")

    def cycle(want):
        data = tab.evaluate("backup()")
        inspect_zip(base64.b64decode(data), want)
        tab.evaluate("s => openZip(s, false)", data)
        verify(want, "reimport")

    try:
        tab.goto(ORIGIN)
        boot()
        data = encode(fixture(n))
        tab.evaluate("s => openZip(s, true)", data)
        verify(early, "defer")
        tab.evaluate("checkpoint()")
        if mode == "reset":
            start_reset = source.index("function resetActivePage(")
            reset = source[start_reset:source.index("function togglePageKeep(", start_reset)]
            tab.evaluate("s => resetRecoveryPage(s, false)", reset)
            verify(early, "reset cancelled")
            tab.evaluate("s => resetRecoveryPage(s, true)", reset)
            discard_pending = [row.copy() for row in early]
            discard_pending[0][2:4] = [False, False]
            discard_pending[0][-1] = None
            verify(discard_pending, "reset only first page")
            # Stale saved ZIP entry must not overwrite a deliberately reset page.
            tab.evaluate("s => attempt(s, 'save')", retry)
            discard_done = [row.copy() for row in late]
            discard_done[0] = discard_pending[0]
            verify(discard_done, "retry after reset")
            key = tab.evaluate("current.id")
            tab.reload()
            boot()
            tab.evaluate("id => restore(id)", key)
            verify(discard_done, "reset reload")
            cycle(discard_done)
            check(not blocked, f"unexpected requests {blocked}")
            return
        if mode == "cancel":
            tab.evaluate("args => attempt(...args)", [retry, "cancel"])
            verify(early, "cancel")
        if mode == "interrupted":
            want = early
        else:
            tab.evaluate("args => attempt(...args)", [retry, "save" if mode == "cancel" else mode])
            if mode == "counterexample":
                broken = [r.copy() for r in late]
                broken[0][2] = False
                verify(broken, "historical warning cleared by base")
                return
            verify(late, "retry RAM")
            want = early if mode == "abort" else late
        key = tab.evaluate("current.id")
        tab.reload()
        boot()
        tab.evaluate("id => restore(id)", key)
        verify(want, "reload")
        cycle(want)
        if want is early:
            root = old
            tab.reload()
            boot()
            tab.evaluate("id => restore(id)", key)
            verify(early, "rollback before admission")
            cycle(early)
            root = ROOT
            tab.reload()
            boot()
            # ZIP entry handles are session-only. Reopen the untouched source.
            tab.evaluate("s => openZip(s, false)", data)
            verify(late, "original recovery")
            tab.evaluate("checkpoint()")
            key = tab.evaluate("current.id")
        for root in (old, ROOT):
            incoming = tab.evaluate("backup()")
            inspect_zip(base64.b64decode(incoming), late)
            tab.reload()
            boot()
            tab.evaluate("id => restore(id)", key)
            verify(late, "rollback/forward")
            tab.evaluate("s => openZip(s, false)", incoming)
            verify(late, "cross-version import")
            cycle(late)
            tab.evaluate("checkpoint()")
            key = tab.evaluate("current.id")
        check(not blocked, f"unexpected requests {blocked}")
    finally:
        ctx.close()


if __name__ == "__main__":
    old = Path(sys.argv[1]).resolve()
    check(subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=old, text=True).strip() == BASE
          and not subprocess.check_output(["git", "status", "--porcelain", "--", "src"], cwd=old),
          "provide a clean rollback worktree")
    subprocess.run(["node", str(HERE / "check-recovery-provenance.mjs")], check=True)
    subprocess.run(["node", str(HERE / "check-recovery-model.mjs")], check=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"), args=["--disable-gpu"])
        print(browser.version, flush=True)
        for mode in ("counterexample", "save", "cancel", "abort", "interrupted", "stress", "reset"):
            count = 60 if mode == "stress" else 3
            scenario(browser, old, mode, count)
            print("PASS", mode, count, flush=True)
        browser.close()
