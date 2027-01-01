"""Offline BEFORE/AFTER screenshots for PR #140 AI-assistant draft retention.

The BEFORE side is rendered from the current reviewed PR base; the AFTER side
is rendered from the PR source revision that fixes the draft-retention defect.
Only a generated 64x32 synthetic PNG and the closed fixture HTML projection are
used. No network, real manga, credentials, provider calls or production
resources are used.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import zlib

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PR = "altsun/manga-translator#140"
REVIEW = "https://github.com/altsun/manga-translator/pull/140#issuecomment-8285922435"
ORIGIN = "http://mt-fixture.invalid/"
VIEWPORT = (1280, 900)
THEME = "light"
INITIAL_LOCALE = "en"
SYNTHETIC_INSTRUCTION = 'Keep <tone> & "syntax"'
LEADING_NEWLINE_INSTRUCTION = '\nKeep <tone> & "syntax"'
LABELS = {
    "en": ["Request in plain language", "AI suggests a profile"],
    "vi": ["Yêu cầu bằng ngôn ngữ tự nhiên", "AI đề xuất hồ sơ"],
}


def need(ok, why):
    if not ok:
        raise RuntimeError(why)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def png():
    # 64x32 uniform synthetic image, generated without external files.
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 64, 32, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress((b"\0" + bytes((224, 232, 240)) * 64) * 32))
        + chunk(b"IEND", b"")
    )


def git(*args):
    return subprocess.check_output(
        ["git", *args],
        cwd=ROOT,
        env={**os.environ, "GIT_NO_LAZY_FETCH": "1"},
    )


def project_html(html):
    return subprocess.check_output(
        [
            "node",
            "--input-type=module",
            "-e",
            "import {projectFixtureHtml} from './verification/fixture-html.mjs';"
            "import {readFileSync} from 'node:fs';"
            "process.stdout.write(projectFixtureHtml(readFileSync(0,'utf8')).html);",
        ],
        input=html,
        cwd=ROOT,
    )


def exact_revision(revision):
    need(bool(re.fullmatch(r"[0-9a-f]{40}", revision)), "full 40-hex revision required")
    need(git("rev-parse", revision + "^{commit}").decode().strip() == revision,
         "exact commit object unavailable: " + revision)
    return git("rev-parse", revision + "^{tree}").decode().strip()


def source(revision):
    tree = exact_revision(revision)
    files = git("ls-tree", "-r", "--name-only", "-z", revision, "--", "src", "index.html")
    names = files.decode().strip("\0").split("\0")
    data = {}
    for name in names:
        if not name.endswith((".js", ".css", ".html", ".svg", ".json")):
            continue
        data[name] = git("show", revision + ":" + name)
    raw_hashes = {name: sha(body) for name, body in sorted(data.items())}
    data["index.html"] = project_html(data["index.html"])
    return data, raw_hashes, tree


def route_factory(data, blocked):
    def route(r):
        url = r.request.url
        name = url[len(ORIGIN):] if url.startswith(ORIGIN) else None
        if name == "":
            name = "index.html"
        if name not in data:
            blocked.append("outside-fixture")
            r.abort()
            return
        ext = name.rsplit(".", 1)[1]
        content_type = {
            "js": "text/javascript",
            "css": "text/css",
            "html": "text/html",
            "svg": "image/svg+xml",
            "json": "application/json",
        }[ext]
        r.fulfill(status=200, content_type=content_type + "; charset=utf-8", body=data[name])
    return route


def open_fixture(browser, data, blocked, errors):
    context = browser.new_context(viewport={"width": VIEWPORT[0], "height": VIEWPORT[1]},
                                  service_workers="block")
    context.route("**/*", route_factory(data, blocked))
    page = context.new_page()
    page.on("pageerror", lambda _: errors.append("pageerror"))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(ORIGIN)
    page.locator("#fileInput").set_input_files(
        {"name": "synthetic.png", "mimeType": "image/png", "buffer": png()}
    )
    page.wait_for_function("document.querySelector('#pageImg').naturalWidth===64")
    page.wait_for_function(
        "document.querySelector('#pageImg').naturalHeight===32 && "
        "document.querySelector('#chapterSelectMain').selectedOptions.length===1"
    )
    page.wait_for_timeout(1200)
    need(page.locator("#projectName").input_value() == "synthetic", "synthetic import name")
    page.wait_for_timeout(1200)
    return context, page


def set_locale(page, locale):
    page.locator("#uiLocale").select_option(locale)
    page.wait_for_timeout(300)
    need(page.locator("#uiLocale").input_value() == locale, "locale selector did not update")
    need(page.evaluate("localStorage.getItem('mt-ui-locale')") == locale,
         "locale preference not stored for " + locale)


def open_profile(page):
    page.locator("#btnMenu").click()
    page.locator("#btnProfile").click()
    page.wait_for_selector("#profileModal:not(.hidden)")


def draw_synthetic_region(page):
    page.mouse.move(0, 0)
    page.locator("#btnAddRegion").click()
    box = page.locator("#stage").bounding_box()
    need(box and box["width"] >= 40 and box["height"] >= 20, "stage geometry")
    x1, y1 = box["x"] + box["width"] * 0.18, box["y"] + box["height"] * 0.2
    x2, y2 = box["x"] + box["width"] * 0.72, box["y"] + box["height"] * 0.78
    page.mouse.move(x1, y1)
    page.mouse.down()
    page.mouse.move(x2, y2, steps=6)
    page.mouse.up()
    page.wait_for_selector("#fldText")
    page.locator("#fldText").fill("Synthetic translation")
    page.locator("#fldSource").fill("Synthetic source")


def observations(page):
    return {
        "instruction": page.locator("#profileAssistantInstruction").input_value(),
        "samplesChecked": page.locator("#profileAssistantSamples").is_checked(),
        "selectLocale": page.locator("#uiLocale").input_value(),
        "storedLocale": page.evaluate("localStorage.getItem('mt-ui-locale')"),
        "activeProfileTab": page.locator("#profileTabs .active").get_attribute("data-profile-tab"),
        "paneText": page.locator("#profilePane").inner_text()[:2000],
    }


def capture_revision(browser, revision, side, capture_dir):
    data, raw, tree = source(revision)
    blocked, errors = [], []
    context, page = open_fixture(browser, data, blocked, errors)
    rows = []
    try:
        set_locale(page, INITIAL_LOCALE)
        draw_synthetic_region(page)
        open_profile(page)
        page.locator('#profileTabs [data-profile-tab="assistant"]').click()
        instruction = page.locator("#profileAssistantInstruction")
        samples = page.locator("#profileAssistantSamples")

        def shot(scenario, locale, state):
            page.evaluate("document.activeElement instanceof HTMLElement && document.activeElement.blur()")
            page.evaluate("document.querySelector('#profilePane').scrollTop = 0")
            page.mouse.move(0, 0)
            page.wait_for_timeout(150)
            path = capture_dir / f"{side}-{scenario}-{VIEWPORT[0]}x{VIEWPORT[1]}-{locale}.png"
            page.screenshot(path=str(path), full_page=True, animations="disabled")
            observed = observations(page)
            need(observed["selectLocale"] == locale and observed["storedLocale"] == locale,
                 f"locale mismatch for {side} {scenario}")
            for label in LABELS[locale]:
                need(label in observed["paneText"],
                     f"{locale} profile-assistant label missing for {side} {scenario}: {label!r}")
            need(observed["activeProfileTab"] == "assistant",
                 f"assistant pane not active for {side} {scenario}")
            row = {
                "side": side,
                "scenario": scenario,
                "file": path.name,
                "sha256": sha(path.read_bytes()),
                "revision": revision,
                "revisionTree": tree,
                "browser": browser.version,
                "viewport": list(VIEWPORT),
                "theme": THEME,
                "locale": locale,
                "state": state,
                "observations": observed,
            }
            rows.append(row)
            return observed

        # Scenario 1: draft immediately before an EN->VI switch, then after it,
        # then after switching back to EN. BEFORE drops the draft on rebuild;
        # AFTER preserves the instruction and unchecked samples checkbox.
        instruction.fill(SYNTHETIC_INSTRUCTION)
        samples.uncheck()
        need(instruction.input_value() == SYNTHETIC_INSTRUCTION and not samples.is_checked(),
             "could not prepare initial synthetic draft")
        before_switch = shot(
            "assistant-draft-en-before-switch", "en",
            "Open profile AI-assistant pane with non-empty HTML-sensitive instruction "
            "and samples checkbox unchecked, immediately before the EN->VI switch",
        )
        need(before_switch["instruction"] == SYNTHETIC_INSTRUCTION and before_switch["samplesChecked"] is False,
             f"{side} initial draft mismatch")

        set_locale(page, "vi")
        after_en_to_vi = shot(
            "assistant-draft-vi-after-en-to-vi-switch", "vi",
            "Same synthetic profile modal immediately after selecting VI; the profile pane is rebuilt",
        )
        if side == "before":
            need(after_en_to_vi["instruction"] == "" and after_en_to_vi["samplesChecked"] is True,
                 "base revision unexpectedly preserved the draft across EN->VI")
        else:
            need(after_en_to_vi["instruction"] == SYNTHETIC_INSTRUCTION and after_en_to_vi["samplesChecked"] is False,
                 "head revision dropped the draft across EN->VI")

        set_locale(page, "en")
        after_vi_to_en = shot(
            "assistant-draft-en-after-vi-to-en-switch", "en",
            "Same synthetic profile modal immediately after switching back to EN; the pane is rebuilt again",
        )
        if side == "before":
            need(after_vi_to_en["instruction"] == "" and after_vi_to_en["samplesChecked"] is True,
                 "base revision unexpectedly preserved the draft across VI->EN")
        else:
            need(after_vi_to_en["instruction"] == SYNTHETIC_INSTRUCTION and after_vi_to_en["samplesChecked"] is False,
                 "head revision dropped the draft across VI->EN")

        # Scenario 2: closing and reopening the profile modal starts fresh in
        # both revisions (the head change explicitly resets its draft state).
        page.locator("#profileCancel").click()
        page.wait_for_selector("#profileModal.hidden", state="attached")
        page.wait_for_timeout(150)
        open_profile(page)
        page.locator('#profileTabs [data-profile-tab="assistant"]').click()
        reopened = shot(
            "assistant-draft-en-after-reopen", "en",
            "Profile modal closed and reopened without applying; a fresh assistant draft is shown",
        )
        need(reopened["instruction"] == "" and reopened["samplesChecked"] is True,
             f"{side} reopened modal did not reset the assistant draft")

        # Scenario 3: leading-newline instruction must survive the rebuild
        # without the HTML textarea parser consuming its first LF.
        instruction.fill(LEADING_NEWLINE_INSTRUCTION)
        samples.uncheck()
        need(instruction.input_value() == LEADING_NEWLINE_INSTRUCTION and not samples.is_checked(),
             "could not prepare leading-newline synthetic draft")
        leading_before = shot(
            "assistant-leading-newline-en-before-switch", "en",
            "Assistant instruction beginning with an unsaved leading newline and containing "
            "HTML-sensitive text, samples unchecked, immediately before the EN->VI switch",
        )
        need(leading_before["instruction"] == LEADING_NEWLINE_INSTRUCTION and leading_before["samplesChecked"] is False,
             f"{side} leading-newline preparation mismatch")

        set_locale(page, "vi")
        leading_after = shot(
            "assistant-leading-newline-vi-after-en-to-vi-switch", "vi",
            "Same leading-newline instruction immediately after selecting VI and rebuilding the profile pane",
        )
        if side == "before":
            need(leading_after["instruction"] == "" and leading_after["samplesChecked"] is True,
                 "base revision unexpectedly preserved the leading-newline draft")
        else:
            need(leading_after["instruction"] == LEADING_NEWLINE_INSTRUCTION and leading_after["samplesChecked"] is False,
                 "head revision dropped or trimmed the leading-newline draft")

        need(not blocked and not errors, f"unexpected route/page error for {revision}: {blocked} {errors}")
        return rows, raw, tree
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--chromium", required=True, type=Path)
    parser.add_argument("--capture-dir", required=True, type=Path)
    parser.add_argument("--base-revision", required=True)
    parser.add_argument("--after-revision", required=True)
    args = parser.parse_args()
    need(args.chromium.is_file() and not args.capture_dir.exists(),
         "installed browser/fresh capture directory required")
    need(args.base_revision != args.after_revision, "base and after revisions must differ")
    # Validate both exact revisions before launching the browser and never fetch.
    base_tree = exact_revision(args.base_revision)
    after_tree = exact_revision(args.after_revision)
    args.capture_dir.mkdir(parents=True)
    rows = []
    sources = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=str(args.chromium),
            headless=True,
            chromium_sandbox=True,
            args=[
                "--disable-background-networking",
                "--disable-sync",
                "--disable-component-update",
                "--no-first-run",
                "--host-resolver-rules=MAP * ~NOTFOUND",
                "--no-proxy-server",
            ],
        )
        for revision, side in ((args.base_revision, "before"), (args.after_revision, "after")):
            revision_rows, raw, tree = capture_revision(browser, revision, side, args.capture_dir)
            need(all(row["side"] == side and row["revision"] == revision for row in revision_rows),
                 "side/revision mismatch")
            rows.extend(revision_rows)
            sources[side] = {"revision": revision, "tree": tree, "source": raw}
        version = browser.version
        browser.close()
    receipt = {
        "browser": version,
        "pr": PR,
        "review": REVIEW,
        "scope": "PR #140 visible change: preserve the unsaved AI-assistant instruction and "
                 "samples checkbox across locale-triggered profile pane rebuilds",
        "base": {
            "revision": args.base_revision,
            "tree": base_tree,
            "source": sources["before"]["source"],
        },
        "after": {
            "revision": args.after_revision,
            "tree": after_tree,
            "source": sources["after"]["source"],
        },
        "viewport": list(VIEWPORT),
        "theme": THEME,
        "screenshots": rows,
        "checks": [
            "BEFORE base drops instruction and resets samples checkbox on EN->VI and VI->EN rebuilds",
            "AFTER head preserves instruction and unchecked samples checkbox on EN->VI and VI->EN rebuilds",
            "both revisions reset the assistant instruction and samples checkbox when the profile modal reopens",
            "AFTER head preserves a leading-newline instruction exactly across the EN->VI rebuild",
            "all profile-assistant pane labels are localized to the selected EN/VI locale",
        ],
        "status": "PASS",
    }
    with (args.capture_dir / "receipt.json").open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    print(f"PASS {len(rows)} BEFORE/AFTER screenshots for PR #140 draft retention")


if __name__ == "__main__":
    main()
