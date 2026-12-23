"""Exercise the real browser editor, IndexedDB, reload and .mtproj round trip offline."""
import argparse
import os
import re
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = "http://127.0.0.1:9847"
JSZIP = "vendor/jszip-3.10.2-jszip.min.js"


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def codes(snapshot):
    return sorted(snapshot["warnings"])


def run(browser, source_root, use_baseline=False, followup_before=False, imperative_before=False, scope_before=False,
        descriptive=False, descriptive_before=False, attachment=False, attachment_before=False,
        particles=False, particles_before=False, tail_boundary=False, tail_boundary_before=False,
        debt_role=False, debt_role_before=False):
    include_debt = debt_role or debt_role_before
    include_tail_boundary = tail_boundary or tail_boundary_before
    include_particles = particles or particles_before or include_tail_boundary
    include_attachment = attachment or attachment_before or include_particles
    include_descriptive = descriptive or descriptive_before or include_attachment
    last_region = (18 if include_debt else 35 if include_tail_boundary else 29 if include_particles else
                   24 if include_attachment else 19 if include_descriptive else 14)
    context = browser.new_context(service_workers="block", accept_downloads=True)
    external = []

    def route(req):
        url = urlsplit(req.request.url)
        path = url.path.strip("/") or "index.html"
        if url.scheme != "http" or url.netloc != "127.0.0.1:9847":
            external.append(req.request.url)
            return req.abort()
        if path == JSZIP:
            file = Path(os.environ.get("LOCAL_JSZIP", ROOT / "node_modules/jszip/dist/jszip.min.js"))
        elif path == "index.html" or re.fullmatch(r"src/[a-z0-9-]+\.(?:js|css)", path):
            file = source_root / path
        else:
            return req.fulfill(status=404)
        if not file.is_file():
            return req.fulfill(status=404)
        payload = file.read_bytes()
        if path == "index.html":
            # Remove decorative off-device fonts/icons before the app can request
            # them. The original app module and editor controls remain unchanged.
            html = payload.decode()
            html = re.sub(r'<link\b[^>]*href="https://[^"]+"[^>]*>', "", html)
            html = re.sub(r'<script\b[^>]*src="https://[^"]+"[^>]*></script>', "", html)
            payload = html.encode()
        mime = "text/css" if file.suffix == ".css" else (
            "text/html" if file.suffix == ".html" else "text/javascript")
        return req.fulfill(body=payload, content_type=mime, headers={"Cache-Control": "no-store"})

    context.route("**/*", route)
    page = context.new_page()
    page.set_default_timeout(12000)
    page.goto(ORIGIN)
    page.evaluate("""async ({includeDescriptive, includeAttachment, includeParticles, includeTailBoundary, includeDebt}) => {
      const {makeRegion} = await import('/src/regions.js');
      const {makeProject,makeChapter}=await import('/src/workspace-model.js');
      const {persistProject,setLastProjectId}=await import('/src/workspace.js');
      const c=document.createElement('canvas'); c.width=includeDebt?1140:includeTailBoundary?2160:(includeParticles?1800:(includeAttachment?1500:(includeDescriptive?1200:900)));c.height=64;
      const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
      const sources=['I sent a letter to you.','I sent it.','I said it to you.',
        'I met your friend Lan.', 'I met Lan.', 'I met you.', 'I think you should leave.',
        ...Array(3).fill('Please close the window.'),
        'Please stand by the door.', ...Array(3).fill('Please close the door.'),
        'Please stand by the door.'];
      if(includeDescriptive) sources.push(...Array(5).fill('Please stand by the door.'));
      if(includeAttachment) sources.push('Please open the door for the person who is waiting.',
        'Please open the door.', 'Please stand by the door.', 'Please stand by the door.',
        'Please open the door for the person who is waiting.');
      if(includeParticles) sources.push(...Array(5).fill('Please stand by the door.'));
      if(includeTailBoundary) sources.push(...Array(3).fill('Please stand by the door.'),
        'Please open the door.', 'Please stand by the door.', 'Please stand by the door.');
      if(includeDebt) sources.push(...Array(3).fill('I owe you a reply.'), 'I owe your guardian a reply.');
      const regions=sources.map((source,i)=>Object.assign(makeRegion({
        cls:'text_free',box:{x:4+i*60,y:5,w:51,h:30},source,text:'Em gửi anh.'
      }),{id:'test-address-'+i,speakerId:i<3?'Lan':includeDebt&&i>=15?'Debtor':'Mai',listenerId:'Nam',
         appliedSelfTerm:'em',appliedAddressTerm:'anh',manual:false,assignmentConfirmed:true}));
      const picture=await new Promise((r)=>c.toBlob(r,'image/png'));
      const ch=makeChapter({id:'chapter-role',kind:'manual',number:2});
      ch.pages=[{id:'page-role',name:'synthetic.png',width:c.width,height:64,mime:'image/png',
        imageBlob:picture,sourceUrl:null,thumb:c.toDataURL('image/png'),regions}];
      ch.activePageId='page-role';
      const project=makeProject({id:'pronoun-browser-fixture',name:'Synthetic pronoun audit',chapters:[ch]});
      project.translationProfile={
        characters:[{id:'Lan',name:'Lan'},{id:'Nam',name:'Nam'},{id:'Mai',name:'Mai'},{id:'Debtor',name:'Debtor'}],
        addressRules:[{id:'arc-first',speakerId:'Lan',listenerId:'Nam',selfTerm:'em',
          addressTerm:'anh',startChapter:1,endChapter:2,enforcement:'locked'},
        {id:'arc-second',speakerId:'Lan',listenerId:'Nam',selfTerm:'tôi',
          addressTerm:'cậu',startChapter:3,endChapter:5,enforcement:'locked'},
          {id:'mai-nam',speakerId:'Mai',listenerId:'Nam',selfTerm:'tôi',addressTerm:'anh',enforcement:'locked'},
          {id:'debt-nam',speakerId:'Debtor',listenerId:'Nam',selfTerm:'ta',addressTerm:'ngươi',enforcement:'locked'}]
      };
      await persistProject(project);
      await setLastProjectId(project.id);
    }""", {"includeDescriptive": include_descriptive, "includeAttachment": include_attachment,
           "includeParticles": include_particles, "includeTailBoundary": include_tail_boundary,
           "includeDebt": include_debt})
    page.reload()
    region = page.locator("#regionList .region-item")
    region.nth(last_region).wait_for()
    forms = ["Tao gửi mày.", "Gửi rồi.", "Bạn của em đã gửi rồi.",
             "Tôi gặp bạn Lan.", "Tôi gặp bạn Lan.", "Tôi gặp bạn.", "Tôi nghĩ cậu nên đi.",
             "Cậu đóng cửa sổ giúp.", "Đóng cửa sổ giúp.", "Cậu mở cửa sổ nhé.",
             "Cô đứng bên cửa là mẹ tôi.", "Cậu không đóng cửa.", "Cậu chưa đóng cửa.",
             "Cậu hát.", "Cô đứng cạnh biển “Đây là cửa” nhé."]
    expected = [
        ["locked-address-listener", "locked-address-self"],
        [],
        ["unverified-address-listener", "unverified-address-self"],
        [], [], ["locked-address-listener"], ["locked-address-listener"],
        ["locked-address-listener"], [], ["unverified-address-listener"],
        ["unverified-address-listener", "unverified-address-self"],
        ["unverified-address-listener"], ["unverified-address-listener"], ["unverified-address-listener"],
        ["locked-address-listener"],
    ]
    if include_descriptive:
        forms.extend(["Cô đứng bên cửa đã về nhà.", "Cô đứng bên cửa vừa gọi cho Minh.",
                      "Cô đứng bên cửa không còn ở đây.", "Cô đứng bên cửa nhé.", "Đứng bên cửa nhé."])
        expected.extend([["unverified-address-listener"]] * 3 + [["locked-address-listener"], []])
    if include_attachment:
        forms.extend(["Cậu mở cửa cho người đang chờ nhé.", "Cậu mở cửa cho người đang chờ nhé.",
                      "Cô đứng bên cửa vừa phải nhập viện.", "Cô đứng bên cửa vừa phải.",
                      "Mở cửa cho người đang chờ nhé."])
        expected.extend([["locked-address-listener"], ["unverified-address-listener"],
                         ["unverified-address-listener"], ["locked-address-listener"], []])
    if include_particles:
        forms.extend(["Cô đứng bên cửa đã thôi việc.", "Cô đứng bên cửa đã nhé.",
                      "Cô đứng bên cửa đã “thôi việc” nhé.",
                      "Cô đứng cạnh biển “Đã thôi việc” nhé.", "Đứng bên cửa đã thôi việc."])
        expected.extend([["unverified-address-listener"], ["locked-address-listener"],
                         ["unverified-address-listener"], ["locked-address-listener"], []])
    if include_tail_boundary:
        forms.extend(["Cô đứng bên cửa mới về nhà.", "Cô đứng bên cửa sắp về nhà.",
                      "Cô đứng bên cửa không đi làm hôm nay.", "Cậu mở cửa về nhà.",
                      "Cô đứng bên cửa nhé.", "Đứng bên cửa mới về nhà."])
        expected.extend([["unverified-address-listener"]] * 4 + [["locked-address-listener"], []])

    if include_debt:
        forms.extend(["Tao nợ ngươi một lời đáp.", "Ta nợ ngươi một lời đáp.",
                      "Ta nợ mày một lời đáp.", "Ta nợ ngươi một lời đáp."])
        expected.extend([["locked-address-self"], [], ["locked-address-listener"],
                         ["unverified-address-listener"]])

    def stored():
        return page.evaluate("""async () => {
          const {restoreWorkspace}=await import('/src/workspace.js');
          const p=await restoreWorkspace();
          return p?.chapters?.[0]?.pages?.[0]?.regions?.map(r=>({
            id:r.id,text:r.text,manual:r.manual,self:r.appliedSelfTerm||'',
            listener:r.appliedAddressTerm||'',warnings:(r.validationWarnings||[]).map(w=>w.code)
          }))||[];
        }""")

    for i, text in enumerate(forms):
        region.nth(i).click()
        page.locator("#fldText").fill(text)
        if not use_baseline and i == 0:
            require(page.locator("#fldProfileWarnings li").count() == 2,
                    "warnings did not update in the active editor")
            require(page.locator("#fldText").evaluate("(el) => document.activeElement === el"),
                    "warning update replaced the active editor")
        if not use_baseline and i == 2:
            require(not page.locator("#btnAcceptWarnings").is_visible(),
                    "unverified-only information can be accepted as a violation")
        if (not use_baseline and not followup_before and i >= 3
                and (not imperative_before or i < 7) and (not scope_before or i < 10)
                and (not descriptive_before or i < 15) and (not attachment_before or i < 20)
                and (not particles_before or i < 25) and (not tail_boundary_before or i < 25)
                and (not debt_role_before or i < 15)):
            require(page.locator("#fldProfileWarnings li").count() == len(expected[i]),
                    f"follow-up did not update the active warning list for case {i}")
            if (10 <= i <= 13 or include_descriptive and 15 <= i <= 17
                    or include_attachment and i in (21, 22) or include_particles and i in (25, 27)
                    or include_tail_boundary and 30 <= i <= 33 or include_debt and i == 18):
                require(not page.locator("#btnAcceptWarnings").is_visible(),
                        f"unverified directive can be accepted as a violation at case {i}")

    for _ in range(60):
        values = stored()
        if [v["text"] for v in values] == forms:
            break
        page.wait_for_timeout(100)
    require([v["text"] for v in values] == forms, "manual edit callback did not persist text")
    require(all(v["manual"] and not v["self"] and not v["listener"] for v in values),
            "stale annotations were persisted or the manual marker was lost")
    if use_baseline:
        require(codes(values[0]) == [], "baseline unexpectedly caught explicit address mismatch")
        print("Browser baseline witness: manual input + IndexedDB lost both role warnings.")
        return
    require(codes(values[0]) == expected[0], f"explicit mismatch did not persist: {values[0]}")
    require(codes(values[1]) == expected[1], f"intentional omission emitted a warning: {values[1]}")
    # Both an uncertain role and a conservative explicit omission are valid
    # for the third utterance depending on source evidence; forbid violation.
    uncertain = codes(values[2])
    require(uncertain and all(x in expected[2] for x in uncertain),
            f"ambiguous or embedded terms must not be emitted as violations: {values[2]}")

    if followup_before:
        require([codes(v) for v in values[3:7]] ==
                [["locked-address-listener"], [], ["locked-address-listener"], []],
                f"did not reproduce both defects on the original PR: {values[3:7]}")
        require(not external, "unexpected application request outside loopback (blocked)")
        print("PR #53 original head: possessive/name false positive and embedded-listener miss reproduced.")
        return
    if imperative_before:
        require([codes(v) for v in values[3:7]] == expected[3:7],
                f"existing follow-up cases regressed on the baseline: {values[3:7]}")
        require([codes(v) for v in values[7:10]] == [[], [], []],
                f"the imperative miss was not reproduced on the baseline: {values[7:10]}")
        require(not external, "unexpected application request outside loopback (blocked)")
        print("Imperative baseline: explicit listener and ambiguous command were both missed; omission stayed clear.")
        return
    if scope_before:
        require([codes(v) for v in values[3:10]] == expected[3:10],
                f"earlier directive/role cases regressed on the scope baseline: {values[3:10]}")
        require([codes(v) for v in values[10:]] == [
                ["locked-address-listener", "unverified-address-self"], [], [], [], ["locked-address-listener"]],
                f"the Astra scope findings were not reproduced: {values[10:]}")
        require(not external, "unexpected application request outside loopback (blocked)")
        print("Scope baseline: reproduced the nominalized-head false certainty and overt listener omissions.")
        return
    if descriptive_before:
        require([codes(v) for v in values[3:15]] == expected[3:15],
                f"earlier witnesses regressed on the descriptive baseline: {values[3:15]}")
        require([codes(v) for v in values[15:]] == [["locked-address-listener"]] * 4 + [[]],
                f"the descriptive false positives were not reproduced: {values[15:]}")
        require(not external, "unexpected application request outside loopback (blocked)")
        print("Descriptive baseline: reproduced false listener warnings after three matched action prefixes.")
        return
    if attachment_before:
        require([codes(v) for v in values[3:20]] == expected[3:20],
                f"earlier directive witnesses regressed on the attachment baseline: {values[3:20]}")
        require([codes(v) for v in values[20:]] == [
                ["unverified-address-listener"], ["unverified-address-listener"],
                ["locked-address-listener"], ["locked-address-listener"], []],
                f"both Astra attachment findings were not reproduced: {values[20:]}")
        require(not external, "unexpected application request outside loopback (blocked)")
        print("Attachment baseline: reproduced suppressed beneficiary warning and false modal confirmation.")
        return
    if particles_before:
        require([codes(v) for v in values[3:25]] == expected[3:25],
                f"earlier directive witnesses regressed on the particle baseline: {values[3:25]}")
        require([codes(v) for v in values[25:]] == [["locked-address-listener"]] * 4 + [[]],
                f"lexical/interpretable quote tails were not reproduced as false confirmations: {values[25:]}")
        require(not external, "unexpected application request outside loopback (blocked)")
        print("Particle baseline: reproduced false confirmation of lexical and opaque tails.")
        return
    if tail_boundary_before:
        require([codes(v) for v in values[3:25]] == expected[3:25],
                f"earlier directive witnesses regressed on the tail-boundary baseline: {values[3:25]}")
        require([codes(values[i]) for i in range(30, 36)] == [["locked-address-listener"]] * 5 + [[]],
                f"the unexplained lexical remainder false confirmations were not reproduced: {values[30:]}")
        require(not external, "unexpected application request outside loopback (blocked)")
        print("Tail-boundary baseline: reproduced four unsupported warnings, one true warning and omission.")
        return
    if debt_role_before:
        require([codes(v) for v in values[3:15]] == expected[3:15],
                f"earlier cases regressed on the debt-role baseline: {values[3:15]}")
        require([codes(v) for v in values[15:]] == [
                ["locked-address-self", "unverified-address-listener"],
                ["unverified-address-listener"], ["unverified-address-listener"], ["unverified-address-listener"]],
                f"the debt-role baseline failed to reproduce R02 and its contrasts: {values[15:]}")
        require(not external, "unexpected application request outside loopback (blocked)")
        print("Debt-role baseline: retained true self mismatch but incorrectly left supported debt recipients unverified.")
        return
    for i in range(3, len(forms)):
        require(codes(values[i]) == expected[i],
                f"follow-up exact warning set differed at case {i}: {values[i]}")
    page.reload()
    region.nth(last_region).wait_for()
    require(stored() == values, "persisted warning identities changed after reload")
    region.nth(0).click()
    require(page.locator("textarea#fldText").input_value() == forms[0], "reload UI did not restore edit")
    require(page.locator(".profile-warning-box li").count() == 2, "reload UI did not show both violations")
    for i in range(7, len(forms)):
        region.nth(i).click()
        require(page.locator("#fldProfileWarnings li").count() == len(expected[i]),
                f"reload UI changed the imperative warning set for case {i}")

    with tempfile.TemporaryDirectory(prefix="manga-pronouns-") as tmp:
        archive = Path(tmp) / "synthetic.mtproj"
        page.locator("#btnMenu").click()
        with page.expect_download(timeout=15000) as info:
            page.locator("#btnExportProject").click()
        info.value.save_as(archive)
        require(archive.read_bytes().startswith(b"PK"), "project UI did not export a ZIP")
        page.locator("#projectInput").set_input_files(archive)
        page.wait_for_function("""() => document.querySelector('#status').textContent.includes('Đã mở 1 trang')""",
                               timeout=15000)
        region.nth(last_region).wait_for()
        require(stored() == values, "warning identities or source annotations lost in UI export/import")
        region.nth(0).click()
        page.locator("#fldText").fill("Em gửi anh.")
        require(page.locator("#fldProfileWarnings li").count() == 0,
                "correction reused stale invalid annotations after import")
        for _ in range(60):
            fixed = stored()[0]
            if fixed["text"] == "Em gửi anh." and not codes(fixed):
                break
            page.wait_for_timeout(100)
        require(fixed["text"] == "Em gửi anh." and not codes(fixed),
                "corrected address did not persist after import")
        region.nth(7).click()
        page.locator("#fldText").fill("Anh đóng cửa sổ giúp.")
        require(page.locator("#fldProfileWarnings li").count() == 0,
                "corrected imperative retained a stale mismatch after import")
        for _ in range(60):
            fixed = stored()[7]
            if fixed["text"] == "Anh đóng cửa sổ giúp." and not codes(fixed):
                break
            page.wait_for_timeout(100)
        require(fixed["text"] == "Anh đóng cửa sổ giúp." and not codes(fixed),
                "corrected imperative did not persist after import")
    require(not external, "unexpected application request outside loopback (blocked)")
    print("Browser acceptance: actual input callback, IndexedDB, reload UI and .mtproj UI export/import PASS.")


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    mode = args.add_mutually_exclusive_group()
    mode.add_argument("--baseline", action="store_true")
    mode.add_argument("--followup-before", action="store_true",
                      help="Expect the two follow-up defects on the original PR #53 head")
    mode.add_argument("--imperative-before", action="store_true",
                      help="Expect the imperative misses on the pre-fix fork-main checkout")
    mode.add_argument("--scope-before", action="store_true",
                      help="Expect the Astra scope findings on the original PR #60 head")
    mode.add_argument("--descriptive", action="store_true",
                      help="Round-trip the additional descriptive-tail cases on the patched checkout")
    mode.add_argument("--descriptive-before", action="store_true",
                      help="Expect the descriptive-tail false positives on the merged #60 checkout")
    mode.add_argument("--attachment", action="store_true",
                      help="Round-trip the beneficiary and terminal degree/modal controls after PR #61 review")
    mode.add_argument("--attachment-before", action="store_true",
                      help="Expect both attachment findings on original PR #61 head")
    mode.add_argument("--particles", action="store_true",
                      help="Round-trip the lexical versus terminal particle cases after PR #61 re-review")
    mode.add_argument("--particles-before", action="store_true",
                      help="Expect lexical/opaque-tail false confirmations on the blocked PR #61 head")
    mode.add_argument("--tail-boundary", action="store_true",
                      help="Round-trip the complete target-complement contrasts")
    mode.add_argument("--tail-boundary-before", action="store_true",
                      help="Expect unexplained lexical tails to be falsely confirmed on the blocked PR #61 head")
    mode.add_argument("--debt-role", action="store_true",
                      help="Round-trip R02, correct/wrong recipients and the possessive-source contrast")
    mode.add_argument("--debt-role-before", action="store_true",
                      help="Reproduce the R02 extra warning on the pre-fix checkout")
    args.add_argument("--source-root", type=Path, default=ROOT,
                      help="Clean baseline checkout for --baseline, or reviewed patched checkout")
    options = args.parse_args()
    with sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.environ.get("CHROMIUM", "/usr/bin/chromium"),
                                         args=["--disable-background-networking",
                                               "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
        try:
            run(browser, options.source_root.resolve(), options.baseline, options.followup_before,
                options.imperative_before, options.scope_before,
                options.descriptive, options.descriptive_before,
                options.attachment, options.attachment_before, options.particles, options.particles_before,
                options.tail_boundary, options.tail_boundary_before, options.debt_role, options.debt_role_before)
        finally:
            browser.close()
