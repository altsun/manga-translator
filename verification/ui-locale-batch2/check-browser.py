"""Offline BEFORE/AFTER screenshots for PR #135 localized panels plus candidate checks.

Only a generated 64x32 synthetic PNG and the closed fixture HTML projection are
used. No network, real manga, credentials, provider calls or production resources.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import struct
import subprocess
import zlib

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
# PR #135 base (merge of #134) and merged PR #135 head. Exact historical objects only.
BASE = "25ee6b179745ed5cc737327248379b4e99904e66"
AFTER = "8237edc720970f6e10367101ca5787f7e8495cde"
TREES = {
    BASE: "271ba7faf31a9ad01c95faef449efb034e0e60b1",
    AFTER: "9d539b37311d4ad51837491c2dbb2f098f130cb8",
}
ORIGIN = "http://mt-fixture.invalid/"
VIEWPORT = (1280, 900)
THEME = "light"
LANGUAGE = "en"
SYNTHETIC_INSTRUCTION = 'Keep <tone> & "syntax"'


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


def source(revision):
    if revision:
        need(git("rev-parse", revision + "^{tree}").decode().strip() == TREES[revision],
             "exact historical source tree unavailable")
        files = git("ls-tree", "-r", "--name-only", "-z", revision, "--", "src", "index.html")
        spec = revision + ":{}"
    else:
        need(subprocess.run(["git", "diff", "--quiet"], cwd=ROOT).returncode == 0,
             "candidate has unstaged tracked changes; stage the candidate first")
        files = git("ls-files", "-z", "--", "src", "index.html")
        spec = ":{}"
    names = files.decode().strip("\0").split("\0")
    data = {}
    for name in names:
        if not name.endswith((".js", ".css", ".html", ".svg", ".json")):
            continue
        raw = git("show", spec.format(name))
        data[name] = raw
        if not revision:
            work = (ROOT / name).read_bytes()
            normalized = work.replace(b"\r\n", b"\n")
            need(work == raw or (b"\r" not in normalized and normalized == raw),
                 "candidate worktree/index drift: " + name)
    raw_hashes = {name: sha(body) for name, body in sorted(data.items())}
    data["index.html"] = project_html(data["index.html"])
    return data, raw_hashes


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


def open_profile(page):
    page.locator("#btnMenu").click()
    page.locator("#btnProfile").click()
    page.wait_for_selector("#profileModal:not(.hidden)")


def draw_region(page):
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


def create_synthetic_state(page):
    draw_region(page)
    page.locator("#fldText").fill("Synthetic translation")
    page.locator("#fldSource").fill("Synthetic source")


def capture_typography(page):
    page.mouse.move(0, 0)
    page.locator("#globalStyle summary").click()
    page.evaluate("document.querySelector('#globalFields').scrollTop=0")
    page.wait_for_timeout(150)


def capture_region_fields(page):
    page.evaluate("document.querySelector('#fields').scrollTop=0")
    page.wait_for_timeout(150)


def capture_region_advanced(page):
    if not page.locator(".adv-fields").evaluate("el => el.open"):
        page.locator(".adv-fields summary").click()
    page.locator("#fldRot").scroll_into_view_if_needed()
    page.wait_for_timeout(150)


def fill_synthetic_profile(page):
    # Style tab -> characters -> address -> chapter -> assistant.
    page.locator("#profileStyleNotes").fill("Synthetic style note")
    page.locator('#profileTabs [data-profile-tab="characters"]').click()
    page.locator("#profileAddCharacter").click()
    fields = page.locator("[data-character-index]").first
    fields.locator('[data-char-field="name"]').fill("Synthetic Hero")
    fields.locator('[data-char-field="aliases"]').fill("Hero, Ally")
    fields.locator('[data-char-field="ageGroup"]').fill("Student")
    fields.locator('[data-char-field="gender"]').fill("Unspecified")
    fields.locator('[data-char-field="role"]').fill("Protagonist")
    fields.locator('[data-char-field="dialect"]').fill("Standard")
    fields.locator('[data-char-field="notes"]').fill("Synthetic character note")
    page.locator('#profileTabs [data-profile-tab="address"]').click()
    page.locator("#profileAddRule").click()
    rule = page.locator("[data-rule-index]").first
    rule.locator('[data-rule-field="label"]').fill("Synthetic rule")
    rule.locator('[data-rule-field="speakerId"]').select_option(index=1)
    rule.locator('[data-rule-field="listenerId"]').select_option(index=1)
    rule.locator('[data-rule-field="selfTerm"]').fill("I")
    rule.locator('[data-rule-field="addressTerm"]').fill("you")
    page.locator('#profileTabs [data-profile-tab="chapter"]').click()
    page.locator("#profileChapterManual").fill("Synthetic manual note")
    page.locator("#profileChapterSummary").fill("Synthetic chapter summary")
    page.locator("#profileChapterCast").fill("Synthetic cast note")
    page.locator('#profileTabs [data-profile-tab="assistant"]').click()
    page.locator("#profileAssistantInstruction").fill("Keep the synthetic tone")


def labels_for(page, scenario):
    if scenario == "typography":
        return page.evaluate("""() => ({
          priority: document.querySelector('#globalFields p')?.textContent?.trim() || '',
          label: document.querySelector('#globalFields label')?.textContent?.trim() || '',
          details: document.querySelector('#globalStyle summary')?.textContent?.trim() || '',
        })""")
    if scenario in ("region-fields", "region-fields-advanced"):
        return page.evaluate("""() => ({
          translation: document.querySelector('#fields .inline-title label')?.textContent?.trim() || '',
          source: document.querySelector('#fldSource')?.previousElementSibling?.textContent?.trim() || '',
          assignment: document.querySelector('#fields .field-assignment .inline-title label')?.textContent?.trim() || '',
          advanced: document.querySelector('.adv-fields summary')?.textContent?.trim() || '',
          eraseBackground: document.querySelector('#fldEraseMode')?.previousElementSibling?.textContent?.trim() || '',
        })""")
    return {"pane": page.locator("#profilePane").inner_text()[:4000]}


def assert_revision_labels(revision, scenario, labels):
    text = json.dumps(labels, ensure_ascii=False)
    if revision == AFTER:
        expected = {
            "typography": ["Display priority:", "Project default typeface"],
            "region-fields": ["Translation", "Source text (OCR)", "Speaker → listener"],
            "region-fields-advanced": ["Advanced", "Erase the source background"],
            "profile-style": ["Shared settings for the series", "Overall style"],
            "profile-characters": ["Only the name is required", "+ Character"],
            "profile-address": ["Priority: a specific speaker", "+ Pronoun rule"],
            "profile-chapter": ["Confirmed manual notes", "AI updates the chapter context"],
            "profile-assistant": ["The AI only creates or edits", "AI suggests a profile"],
            "profile-history": ["Each apply creates a restore point", "Load into draft"],
        }[scenario]
        for value in expected:
            need(value in text, f"AFTER {scenario} missing English text: {value!r}")
    else:
        expected = {
            "typography": ["Ưu tiên khi hiển thị:", "Mặc định kiểu chữ của dự án"],
            "region-fields": ["Bản dịch", "Nguyên văn (OCR)", "Người nói → người nghe"],
            "region-fields-advanced": ["Nâng cao", "Xoá nền gốc"],
            "profile-style": ["Thiết lập chung cho bộ truyện", "Phong cách chung"],
            "profile-characters": ["Chỉ tên là bắt buộc", "+ Nhân vật"],
            "profile-address": ["Ưu tiên: cặp người nói", "+ Quy tắc xưng hô"],
            "profile-chapter": ["Ghi chú thủ công đã xác nhận", "AI cập nhật ngữ cảnh chương"],
            "profile-assistant": ["AI chỉ tạo hoặc sửa", "AI đề xuất hồ sơ"],
            "profile-history": ["Mỗi lần áp dụng tạo một mốc", "Nạp vào bản nháp"],
        }[scenario]
        for value in expected:
            need(value in text, f"BEFORE {scenario} missing baseline Vietnamese text: {value!r}")


def capture_revision(browser, revision, capture_dir):
    data, raw = source(revision)
    blocked, errors = [], []
    context, page = open_fixture(browser, data, blocked, errors)
    try:
        set_locale(page, LANGUAGE)
        need(page.evaluate("localStorage.getItem('mt-ui-locale')") == LANGUAGE, "locale preference")
        create_synthetic_state(page)
        rows = []

        def shot(side, scenario):
            path = capture_dir / f"{side}-{scenario}-{VIEWPORT[0]}x{VIEWPORT[1]}-{LANGUAGE}.png"
            page.screenshot(path=str(path), full_page=True, animations="disabled")
            labels = labels_for(page, scenario if scenario != "region-fields-advanced" else "region-fields")
            labels["scenario"] = scenario
            assert_revision_labels(revision, scenario, labels)
            rows.append({
                "side": side,
                "scenario": scenario,
                "file": path.name,
                "sha256": sha(path.read_bytes()),
                "viewport": list(VIEWPORT),
                "language": LANGUAGE,
                "theme": THEME,
                "revision": revision,
                "revisionTree": TREES[revision],
                "state": "synthetic 64x32 import + one synthetic region + synthetic profile draft/history",
                "labels": labels,
                "source": raw,
            })

        side = "before" if revision == BASE else "after"
        # BEFORE/AFTER pair 1: project typography inspector panel.
        capture_typography(page)
        shot(side, "typography")
        # BEFORE/AFTER pairs 2-3: region fields inspector panel, top and advanced.
        capture_region_fields(page)
        shot(side, "region-fields")
        capture_region_advanced(page)
        shot(side, "region-fields-advanced")
        # Close advanced so subsequent state is identical for profile creation.
        page.locator(".adv-fields summary").click()

        # BEFORE/AFTER pairs 4-9: profile modal panes. Create the synthetic draft
        # once inside the open modal, then capture each visible pane.
        open_profile(page)
        fill_synthetic_profile(page)
        for scenario, tab in (
            ("profile-style", "style"),
            ("profile-characters", "characters"),
            ("profile-address", "address"),
            ("profile-chapter", "chapter"),
            ("profile-assistant", "assistant"),
        ):
            page.locator(f'#profileTabs [data-profile-tab="{tab}"]').click()
            shot(side, scenario)

        # Apply the draft once to create a profile history restore point, then
        # capture the localized history pane.
        page.locator("#profileApply").click()
        page.wait_for_selector("#profileModal.hidden", state="attached")
        page.wait_for_timeout(300)
        open_profile(page)
        page.locator('#profileTabs [data-profile-tab="history"]').click()
        shot(side, "profile-history")

        need(not blocked and not errors, f"unexpected route/page error for {revision}: {blocked} {errors}")
        return rows
    finally:
        context.close()


def candidate_checks(browser):
    data, raw = source(None)
    blocked, errors = [], []
    context, page = open_fixture(browser, data, blocked, errors)
    try:
        set_locale(page, LANGUAGE)
        # Edit typography, region, and an open profile assistant draft, then
        # switch locale while preserving the unsaved input.
        page.locator("#globalStyle summary").click()
        page.locator("#gPrefix").fill("S-")
        page.locator("#globalStyle summary").click()
        draw_region(page)
        page.locator("#fldText").fill("Keep me translation")
        page.locator("#fldSource").fill("Keep me source")
        page.locator(".adv-fields summary").click()
        open_profile(page)
        page.locator("#profileStyleNotes").fill("Keep draft note")
        page.locator('#profileTabs [data-profile-tab="assistant"]').click()
        page.locator("#profileAssistantInstruction").fill(SYNTHETIC_INSTRUCTION)
        page.locator("#profileAssistantSamples").uncheck()

        def switch_locale_programmatically(locale):
            page.evaluate(
                """(locale) => {
                  const select = document.querySelector('#uiLocale');
                  select.value = locale;
                  select.dispatchEvent(new Event('change', { bubbles: true }));
                }""",
                locale,
            )
            page.wait_for_timeout(250)
            need(page.evaluate("localStorage.getItem('mt-ui-locale')") == locale,
                 "locale preference not stored for " + locale)

        expected_labels = {
            "en": {
                "typography": "Project default typeface",
                "translation": "Translation",
                "instruction": "Request in plain language",
            },
            "vi": {
                "typography": "Mặc định kiểu chữ của dự án",
                "translation": "Bản dịch",
                "instruction": "Yêu cầu bằng ngôn ngữ tự nhiên",
            },
        }
        for locale in ("vi", "en"):
            switch_locale_programmatically(locale)
            need(page.locator("#profileAssistantInstruction").input_value() == SYNTHETIC_INSTRUCTION,
                 "assistant instruction dropped on locale switch")
            need(not page.locator("#profileAssistantSamples").is_checked(),
                 "assistant samples checkbox reset on locale switch")
            need("active" in (page.locator('#profileTabs [data-profile-tab="assistant"]').get_attribute("class") or ""),
                 "profile tab changed on locale switch")
            page.locator('#profileTabs [data-profile-tab="style"]').click()
            need(page.locator("#profileStyleNotes").input_value() == "Keep draft note",
                 "profile draft note dropped on locale switch")
            page.locator('#profileTabs [data-profile-tab="assistant"]').click()
            need(page.locator("#profileAssistantInstruction").input_value() == SYNTHETIC_INSTRUCTION,
                 "assistant instruction dropped after tab switch")
            need(page.locator("#fldText").input_value() == "Keep me translation",
                 "region translation dropped on locale switch")
            need(page.locator("#fldSource").input_value() == "Keep me source",
                 "region source dropped on locale switch")
            need(page.locator("#gPrefix").input_value() == "S-",
                 "typography prefix dropped on locale switch")
            need(page.locator(".adv-fields").evaluate("el => el.open"),
                 "advanced region state lost on locale switch")
            labels = labels_for(page, "typography") | labels_for(page, "region-fields")
            pane_text = page.locator("#profilePane").inner_text()
            need(expected_labels[locale]["typography"] in labels["label"],
                 "typography panel did not relabel for " + locale)
            need(expected_labels[locale]["translation"] in labels["translation"],
                 "region panel did not relabel for " + locale)
            need(expected_labels[locale]["instruction"] in pane_text,
                 "profile pane did not relabel for " + locale)

        # Reopening starts a fresh assistant draft like the old modal did.
        page.locator("#profileCancel").click()
        page.wait_for_selector("#profileModal.hidden", state="attached")
        page.wait_for_timeout(150)
        open_profile(page)
        page.locator('#profileTabs [data-profile-tab="assistant"]').click()
        need(page.locator("#profileAssistantInstruction").input_value() == "",
             "reopened modal kept a stale assistant instruction")
        need(page.locator("#profileAssistantSamples").is_checked(),
             "reopened modal kept a stale assistant checkbox")
        need(not blocked and not errors, f"unexpected candidate route/page error: {blocked} {errors}")
        return {
            "candidateTree": git("write-tree").decode().strip(),
            "source": raw,
            "checks": [
                "locale switch stores the locale preference",
                "locale switch preserves unsaved typography prefix",
                "locale switch preserves region text, source and advanced-open state",
                "locale switch preserves profile draft note",
                "locale switch preserves AI-assistant instruction, checkbox and active tab",
                "live VI/EN relabel of rebuilt typography, region and profile panels",
                "reopening the profile modal resets the assistant instruction and checkbox",
            ],
            "status": "PASS",
        }
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--chromium", required=True, type=Path)
    parser.add_argument("--capture-dir", required=True, type=Path)
    args = parser.parse_args()
    need(args.chromium.is_file() and not args.capture_dir.exists(),
         "installed browser/fresh capture directory required")
    # Validate all revisions before launching the browser and never fetch.
    source(BASE)
    source(AFTER)
    source(None)
    args.capture_dir.mkdir(parents=True)
    rows = []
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
        for revision, side in ((BASE, "before"), (AFTER, "after")):
            revision_rows = capture_revision(browser, revision, args.capture_dir)
            for row in revision_rows:
                need(row["side"] == side, "side mismatch")
            rows.extend(revision_rows)
        candidate = candidate_checks(browser)
        version = browser.version
        browser.close()
    receipt = {
        "browser": version,
        "pr": "altsun/manga-translator#135",
        "review": "https://github.com/altsun/manga-translator/pull/135#pullrequestreview-6583750234",
        "base": BASE,
        "baseTree": TREES[BASE],
        "after": AFTER,
        "afterTree": TREES[AFTER],
        "viewport": list(VIEWPORT),
        "theme": THEME,
        "language": LANGUAGE,
        "screenshots": rows,
        "candidate": candidate,
    }
    with (args.capture_dir / "receipt.json").open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n")
    print(f"PASS {len(rows)} BEFORE/AFTER screenshots and candidate preservation checks")


if __name__ == "__main__":
    main()
