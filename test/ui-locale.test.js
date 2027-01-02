import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { runInNewContext } from "node:vm";
import { escapeHtml } from "../src/util.js";
import { DEFAULT_UI_LOCALE, UI_I18N_ATTRS, UI_LOCALE_STORAGE_KEY, UI_LOCALES, applyUiLocale, catalogKeys, hasUiKey, missingUiKeys, normalizeUiLocale, readUiLocale, resolveUiLocale, uiText, writeUiLocale } from "../src/ui-locale.js";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const main = fs.readFileSync(new URL("../src/main.js", import.meta.url), "utf8");

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => Object.fromEntries(map),
  };
}

function markedElements(markup) {
  const found = [];
  for (const m of markup.matchAll(/data-i18n(?:-([a-z-]+))?="([^"]+)"/g)) {
    found.push({ attr: m[1] || "text", key: m[2] });
  }
  return found;
}

test("normalizeUiLocale accepts supported tags and rejects the rest", () => {
  assert.equal(normalizeUiLocale("vi"), "vi");
  assert.equal(normalizeUiLocale("en"), "en");
  assert.equal(normalizeUiLocale("EN"), "en");
  assert.equal(normalizeUiLocale(" en_US "), "en");
  assert.equal(normalizeUiLocale("en-GB"), "en");
  for (const bad of ["", "   ", "fr", "jp", "english", null, undefined, 42, {}, []]) {
    assert.equal(normalizeUiLocale(bad), null, String(bad));
  }
});

test("invalid or missing locale falls back to Vietnamese, never to a blank UI", () => {
  assert.equal(DEFAULT_UI_LOCALE, "vi");
  assert.deepEqual(UI_LOCALES, ["vi", "en"]);
  assert.equal(resolveUiLocale(undefined), "vi");
  assert.equal(resolveUiLocale("zz"), "vi");
  assert.equal(resolveUiLocale(""), "vi");
  assert.equal(resolveUiLocale("en"), "en");
});

test("every English key exists in Vietnamese and vice versa: catalogs stay in sync", () => {
  const vi = catalogKeys("vi");
  const en = catalogKeys("en");
  assert.ok(vi.length > 0);
  assert.deepEqual(missingUiKeys("en"), []);
  assert.deepEqual(missingUiKeys("vi"), []);
  for (const key of vi) {
    assert.equal(hasUiKey("en", key), true, `English catalog is missing ${key}`);
    assert.equal(typeof uiText(key, "en"), "string");
    assert.ok(uiText(key, "en").trim().length > 0, `English value empty for ${key}`);
    assert.ok(uiText(key, "vi").trim().length > 0, `Vietnamese value empty for ${key}`);
    assert.notEqual(uiText(key, "en"), key, `English value is still the raw key for ${key}`);
  }
  for (const key of en) assert.ok(vi.includes(key), `Vietnamese catalog is missing ${key}`);
});

test("English entries are translated, not left in Vietnamese (except deliberate shared labels)", () => {
  // Symbols and the language's own name are intentionally identical in both.
  const shared = new Set(["×", "Tiếng Việt", "English", "日本語 · Nhật", "한국어 · Hàn"]);
  // A bare placeholder composite ({0}×{1}px · {2}{3}) has no translatable words.
  const placeholderOnly = (value) =>
    value.replace(/\{\d\}/g, "").replace(/[\s·×x\-]|px/g, "").length === 0;
  // Vietnamese-specific letters (the × multiplication sign and Latin-1
  // punctuation also live in the \u00C0-\u1EF9 block, so name the ranges we
  // actually mean instead of taking the whole block).
  const vietnamese = /[\u00C0-\u00C3\u00C8-\u00CA\u00CC-\u00CD\u00D2-\u00D5\u00D9-\u00DA\u00DD\u00E0-\u00E3\u00E8-\u00EA\u00EC-\u00ED\u00F2-\u00F5\u00F9-\u00FA\u00FD\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01A0\u01A1\u01AF\u01B0\u1EA0-\u1EF9]/;
  const stillVietnamese = [];
  for (const key of catalogKeys("en")) {
    const en = uiText(key, "en");
    if (shared.has(en)) continue;
    if (placeholderOnly(en)) continue;
    if (vietnamese.test(en) && en === uiText(key, "vi")) stillVietnamese.push(`${key} => ${en}`);
  }
  assert.deepEqual(stillVietnamese, [], "these English entries are still Vietnamese");
});

test("uiText falls back to Vietnamese for a missing key and to the key itself when unknown", () => {
  assert.equal(uiText("menu.save", "en"), "Save");
  assert.equal(uiText("menu.save", "vi"), "Lưu");
  assert.equal(uiText("menu.save", "not-a-locale"), "Lưu");
  assert.equal(uiText("nope.missing.key", "en"), "nope.missing.key");
  assert.equal(uiText("nope.missing.key", "vi"), "nope.missing.key");
});

test("locale preference round-trips through storage and ignores corrupt values", () => {
  const store = memoryStorage();
  assert.equal(readUiLocale(store), "vi");
  assert.equal(writeUiLocale("en", store), "en");
  assert.equal(store.getItem(UI_LOCALE_STORAGE_KEY), "en");
  assert.equal(readUiLocale(store), "en");
  writeUiLocale("fr", store);
  assert.equal(store.getItem(UI_LOCALE_STORAGE_KEY), "vi");
  assert.equal(readUiLocale(store), "vi");
  assert.equal(readUiLocale(memoryStorage({ [UI_LOCALE_STORAGE_KEY]: "??" })), "vi");
});

test("storage failures degrade to the in-memory locale instead of throwing", () => {
  const hostile = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  };
  assert.equal(readUiLocale(hostile), "vi");
  assert.equal(writeUiLocale("en", hostile), "en");
  assert.equal(readUiLocale(null), "vi");
});

// Minimal DOM double: enough for applyUiLocale without a browser.
function fakeDocument(markup) {
  const elements = markedElements(markup).map((entry) => {
    const el = {
      key: entry.key,
      attr: entry.attr,
      attrs: { ["data-i18n" + (entry.attr === "text" ? "" : "-" + entry.attr)]: entry.key },
      textContent: "source",
      childNodes: [],
      getAttribute(name) { return this.attrs[name] ?? null; },
      setAttribute(name, value) { this.attrs[name] = value; },
      querySelector() { return null; },
    };
    return el;
  });
  const textEls = elements.filter((e) => e.attr === "text");
  const attrEls = elements.filter((e) => e.attr !== "text");
  return {
    documentElement: { lang: "vi" },
    createTextNode: (value) => ({ nodeType: 3, textContent: value }),
    querySelectorAll(selector) {
      if (selector === "[data-i18n]") return textEls;
      const match = selector.match(/^\[data-i18n-([a-z-]+)\]$/);
      if (match) return attrEls.filter((e) => e.attr === match[1]);
      return [];
    },
  };
}

test("applyUiLocale sets document language and localizes marked text and attributes", () => {
  const doc = fakeDocument(html);
  assert.equal(applyUiLocale(doc, "en"), "en");
  assert.equal(doc.documentElement.lang, "en");
  const text = doc.querySelectorAll("[data-i18n]");
  assert.ok(text.length > 0, "no data-i18n text nodes in index.html");
  for (const el of text) {
    assert.equal(el.textContent, uiText(el.key, "en"), el.key);
  }
  for (const attr of UI_I18N_ATTRS) {
    for (const el of doc.querySelectorAll(`[data-i18n-${attr}]`)) {
      assert.equal(el.attrs[attr], uiText(el.key, "en"), el.key);
    }
  }

  assert.equal(applyUiLocale(doc, "vi"), "vi");
  assert.equal(doc.documentElement.lang, "vi");
  for (const el of text) assert.equal(el.textContent, uiText(el.key, "vi"), el.key);

  assert.equal(applyUiLocale(doc, "bogus"), "vi");
  assert.equal(doc.documentElement.lang, "vi");
});

test("applyUiLocale tolerates a document missing the marked elements", () => {
  const doc = { documentElement: { lang: "vi" }, querySelectorAll: () => [] };
  assert.equal(applyUiLocale(doc, "en"), "en");
  assert.equal(doc.documentElement.lang, "en");
  assert.equal(applyUiLocale(null, "en"), "en");
});

test("every data-i18n key in index.html resolves in both catalogs", () => {
  const marked = markedElements(html);
  assert.ok(marked.length > 100, `expected a broad markup migration, saw ${marked.length}`);
  for (const entry of marked) {
    assert.ok(hasUiKey("vi", entry.key), `vi catalog missing ${entry.key}`);
    assert.ok(hasUiKey("en", entry.key), `en catalog missing ${entry.key}`);
  }
});

test("the markup migration covers the toolbar, menu, dialogs and help", () => {
  for (const section of ['class="toolbar"', 'id="topMenu"', 'id="urlModal"', 'id="libraryModal"', 'id="glossaryModal"', 'id="profileModal"', 'id="helpModal"']) {
    assert.ok(html.includes(section), section);
  }
  const toolbar = html.slice(html.indexOf('class="toolbar"'), html.indexOf("</header>"));
  assert.ok(markedElements(toolbar).length > 0, "toolbar has no localized markup");
});

test("Vietnamese remains the default content of the markup", () => {
  const marked = markedElements(html);
  assert.ok(marked.length > 0);
  // Vietnamese must still be present inline so a missing catalog can never blank the UI.
  assert.ok(/[\u00C0-\u1EF9]/.test(html));
  const ids = [...html.matchAll(/<span data-i18n="([^"]+)">([^<]*)<\/span>/g)];
  assert.ok(ids.length > 100, "marked spans should keep inline Vietnamese text");
});

test("the language selector is present, accessible and lists both locales", () => {
  const select = html.slice(html.indexOf('id="uiLocale"'));
  const block = select.slice(0, select.indexOf("</select>"));
  assert.match(block, /aria-label="[^"]+"/, "select needs an accessible name");
  assert.match(block, /title="[^"]+"/, "select needs a title");
  assert.match(block, /<option value="vi"[\s>]/, "vi option missing");
  assert.match(block, /<option value="en"[\s>]/, "en option missing");
});

test("UI locale storage key cannot collide with theme, keys or project settings", () => {
  assert.equal(UI_LOCALE_STORAGE_KEY, "mt-ui-locale");
  assert.match(main, /initUiLocale\(\)/);
  assert.match(main, /uiLocale: \$\("uiLocale"\)/);
  // The UI preference must not be written through any project/settings path.
  assert.doesNotMatch(main, /mt-ui-locale/);
});

test("every catalog key referenced in src resolves in both catalogs", () => {
  const dir = new URL("../src/", import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "ui-locale.js");
  const nonKeys = new Set(["project", "locked", "region"]);
  const spans = (src) => {
    const out = [];
    const re = /ui(?:TextIn|Text|Template)\(/g;
    let m;
    while ((m = re.exec(src))) {
      let i = m.index + m[0].length;
      let depth = 1;
      while (i < src.length && depth > 0) {
        const c = src[i];
        if (c === "(") depth++;
        else if (c === ")") depth--;
        i++;
      }
      out.push(src.slice(m.index + m[0].length, i - 1));
    }
    return out;
  };
  const missing = [];
  for (const f of files) {
    const src = fs.readFileSync(new URL(f, dir), "utf8");
    for (const inner of spans(src)) {
      for (const q of inner.matchAll(/"([a-z0-9][a-z0-9-]*)"/g)) {
        const key = q[1];
        if (nonKeys.has(key)) continue;
        if (!hasUiKey("vi", key) || !hasUiKey("en", key)) missing.push(`${key} (${f})`);
      }
    }
  }
  assert.deepEqual(missing, [], "locale keys used in src must exist in both catalogs");
});

test("modules that call a locale helper import it", () => {
  const dir = new URL("../src/", import.meta.url);
  const helpers = ["uiText", "uiTemplate", "uiTextIn", "uiTextCanonical", "uiTemplateCanonical"];
  const missing = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".js") && n !== "ui-locale.js")) {
    const src = fs.readFileSync(new URL(f, dir), "utf8");
    const importBlock = src.split("\n").filter((l) => l.includes("ui-locale.js")).join("\n");
    for (const h of helpers) {
      if (new RegExp(`\\b${h}\\(`).test(src) && !importBlock.includes(h)) missing.push(`${h} in ${f}`);
    }
  }
  assert.deepEqual(missing, [], "a module that calls a locale helper must import it");
});

// Batch 2: the typography panel, region fields panel and the five profile
// panes moved from hard-coded Vietnamese markup to the catalog. Their template
// literals must not carry Vietnamese copy any more (comments may).
const VIETNAMESE_LETTERS = /[\u00C0-\u00C3\u00C8-\u00CA\u00CC-\u00CD\u00D2-\u00D5\u00D9-\u00DA\u00DD\u00E0-\u00E3\u00E8-\u00EA\u00EC-\u00ED\u00F2-\u00F5\u00F9-\u00FA\u00FD\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01A0\u01A1\u01AF\u01B0\u1EA0-\u1EF9]/u;

function functionBody(source, name) {
  const start = source.search(new RegExp("function " + name + "\\b"));
  if (start < 0) return "";
  let depth = 0;
  let begun = false;
  for (let i = start; i < source.length; i++) {
    if (source[i] === "{") { depth++; begun = true; }
    else if (source[i] === "}") {
      depth--;
      if (begun && depth === 0) return source.slice(start, i + 1);
    }
  }
  return "";
}

test("batch 2 panels: typography, region fields and profile panes render through the catalog", () => {
  const names = [
    "renderGlobalFields", "renderFields", "renderProfileStylePane",
    "renderProfileCharactersPane", "renderProfileAddressPane", "renderProfileChapterPane",
    "renderProfileAssistantPane", "renderProfileHistoryPane",
  ];
  const leftovers = [];
  for (const name of names) {
    const body = functionBody(main, name);
    assert.ok(body.length > 200, name + " must exist in src/main.js");
    assert.match(body, /uiTextIn\(|uiTemplate\(/, name + " must use the locale helpers");
    // Strip comments and catalog key names, then look for Vietnamese copy.
    const code = body
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "")
      .replace(/ui(?:TextIn|Text|Template)\([^)]*\)/g, "");
    for (const line of code.split("\n")) {
      if (VIETNAMESE_LETTERS.test(line)) leftovers.push(name + ": " + line.trim().slice(0, 100));
    }
  }
  assert.deepEqual(leftovers, [], "these panel strings are still hard-coded Vietnamese");
});

test("batch 2 catalog entries are reachable in English and differ from Vietnamese", () => {
  const keys = [
    "mac-dinh-kieu-chu-cua-du-an", "co-chu-toi-da-khi-tu-co", "tu-co-chu-cho-vua",
    "nguoi-noi-nguoi-nghe", "xac-nhan-cap", "ho-so-dich-2", "bang-mau-cua-project",
    "xoa-nen-goc", "giu-nguyen-ten-rieng-khong-dich-xoa", "them-mot-dinh-vao-canh-dai-nhat",
    "thiet-lap-chung-cho-bo-truyen-tung-loai-van-ban-co-the-ghi-de", "phong-cach-chung",
    "chi-ten-la-bat-buoc-cac-truong-vai-tro-nhom-xa-hoi", "them-nhan-vat",
    "chua-co-quy-tac-xung-ho", "them-quy-tac-xung-ho", "tom-tat-chuong-ban-nhap-ai-ngu-canh",
    "ai-de-xuat-ho-so", "nap-vao-ban-nhap", "hoan-tac", "lam-lai",
  ];
  for (const key of keys) {
    const en = uiText(key, "en");
    const vi = uiText(key, "vi");
    assert.notEqual(vi, key, key + " must exist in the Vietnamese catalog");
    assert.notEqual(en, key, key + " must exist in the English catalog");
    assert.notEqual(en, vi, key + " must have its own English text");
  }
});

test("batch 2 template placeholders survive translation in both locales", () => {
  // {0}-style placeholders must be present in both languages so uiTemplate never
  // prints a raw brace placeholder.
  const templated = [
    "thieu-trang-0", "0-vung-da-dich-2", "quy-tac-dang-ap-dung",
    "duyet-ngoai-le-doi-thoai-0", "quy-tac-0", "nhan-vat-0-2",
    "ap-dung-cho-0-ai-co-the-cap-nhat-tom-tat-va-ghi-chu-nhan-vat", "0-nhan-vat-1-quy-tac",
  ];
  for (const key of templated) {
    for (const locale of ["vi", "en"]) {
      const value = uiText(key, locale);
      assert.match(value, /\{0\}/, key + " (" + locale + ") must keep {0}");
    }
  }
});

test("profile assistant draft survives a pane rebuild, including a leading newline and HTML-sensitive text, and resets on reopen", () => {
  const body = functionBody(main, "renderProfileAssistantPane");
  assert.ok(body.length > 200);
  const listeners = {};
  let elements = {};
  const pane = {
    _html: "",
    get innerHTML() { return this._html; },
    set innerHTML(value) {
      this._html = value;
      // Rebuilding the pane replaces its child elements, like the real DOM.
      elements = {};
    },
    querySelector(selector) {
      const match = selector.match(/^#(profileAssistantInstruction|profileAssistantSamples|profileRunAssistant)$/);
      if (!match) return null;
      return elements[match[1]] ||= {
        value: undefined,
        checked: undefined,
        addEventListener(type, handler) { listeners[match[1] + ":" + type] = handler; },
      };
    },
  };
  const context = {
    els: { profilePane: pane },
    escapeHtml,
    uiTextIn: (_, key) => uiText(key, "en"),
    profileAssistantSummary: "",
    profileAssistantBusy: false,
    profileAssistantInstructionDraft: "",
    profileAssistantSamplesDraft: true,
    runProfileAssistant: () => {},
  };
  runInNewContext(body + "\nthis.renderAssistant = renderProfileAssistantPane;", context);
  context.renderAssistant();
  assert.match(pane.innerHTML, /id="profileAssistantInstruction"[^>]*><\/textarea>/);
  assert.match(pane.innerHTML, /id="profileAssistantSamples" checked\//);
  assert.equal(elements.profileAssistantInstruction.value, "");
  assert.equal(elements.profileAssistantSamples.checked, true);
  const instruction = '\nKeep <tone> & "syntax"';
  listeners["profileAssistantInstruction:input"]({ target: { value: instruction } });
  listeners["profileAssistantSamples:change"]({ target: { checked: false } });
  context.renderAssistant();
  assert.ok(pane.innerHTML.includes(">\nKeep &lt;tone&gt; &amp; &quot;syntax&quot;</textarea>"));
  assert.equal(elements.profileAssistantInstruction.value, instruction);
  assert.equal(elements.profileAssistantSamples.checked, false);
  const open = functionBody(main, "openProfileModal");
  assert.match(open, /profileAssistantInstructionDraft = ""/);
  assert.match(open, /profileAssistantSamplesDraft = true/);
});

test("applying a locale also refreshes the labels and panels that bypass data-i18n", () => {
  // wire() writes the undo/redo labels before initUiLocale() runs and the
  // inspector/profile panes are rebuilt from catalog lookups, so applying a
  // locale must relabel and re-render them.
  const apply = functionBody(main, "applyUiLocaleSelection");
  assert.match(apply, /refreshHistoryLabels\(\)/, "undo/redo labels must follow the applied locale");
  assert.match(apply, /renderGlobalFields\(\)/, "typography panel must be rebuilt for the new locale");
  assert.match(apply, /renderFields\(\)/, "region fields panel must be rebuilt for the new locale");
  assert.match(apply, /renderProfilePane\(\)/, "open profile pane must be rebuilt for the new locale");
  const labels = functionBody(main, "refreshHistoryLabels");
  assert.match(labels, /uiTextIn\(null, "hoan-tac"\)/);
  assert.match(labels, /uiTextIn\(null, "lam-lai"\)/);
});

// Observe actual writes, rather than guessing JavaScript tokens from source.
// All inputs are synthetic. No browser/network, HTML parsing or project state.
function plainTextOracle(apply) {
  const htmlWrites = [];
  const mismatches = [];
  const keys = [
    "menu.save", "dan-url", "moi-dong-mot-url-trang-web-doc-qua-jina", "meo-bat",
    "khung-de-zoom", "hoan-tac-4", "bat", "o-thanh-chuong-de-bo-qua-tu-dong",
    "lay-key-mien-phi-o", "key-chi-luu-trong-may-ban", "gemini-doc-chu-truc-tiep-tu-anh",
    "ocr-theo-tung-vung", "tu-chon-font-giong-ban-goc-sau-ocr", "tang-toc-webgpu-gpu-metal",
    "nhan-bong-bong", "dung-proxy-anh-khi-host-chan-cors",
    "doc-url-trang-chuong-bang-jina-reader", "bang-thuat-ngu-bo-nho-dich-o-menu",
    "synthetic <b> & literal",
  ];
  let assertions = 0;
  function watch(obj, location) {
    Object.defineProperty(obj, "innerHTML", {
      get() { return ""; },
      set() { htmlWrites.push(location); },
    });
    return obj;
  }
  function expect(condition, label) {
    assertions++;
    if (!condition) mismatches.push(label);
  }
  for (const locale of ["en", "vi", "bogus"]) {
    const resolved = locale === "en" ? "en" : "vi";
    const groups = { plain: [], iconText: [], append: [], attrs: [] };
    const expected = (key) => key === "menu.save" ? (resolved === "en" ? "Save" : "Lưu")
      : key === "synthetic <b> & literal" ? "synthetic <b> & literal" : uiText(key, resolved);
    for (const key of keys) {
      const icon = watch({ nodeType: 1 }, "icon");
      const node = watch({ nodeType: 3, textContent: "old" }, "text node");
      const element = (children, hasIcon, location) => watch({
        childNodes: children, textContent: "unchanged",
        getAttribute(name) { return name === "data-i18n" ? key : null; },
        querySelector() { return hasIcon ? icon : null; },
        append(child) { this.childNodes.push(child); },
      }, location);
      groups.plain.push([key, element([], false, "plain")]);
      groups.iconText.push([key, element([icon, node], true, "existing icon text"), icon, node]);
      groups.append.push([key, element([icon], true, "append icon text"), icon]);
      for (const attr of UI_I18N_ATTRS) {
        const target = watch({
          getAttribute(name) { return name === "data-i18n-" + attr ? key : null; },
          setAttribute(name, value) { this[name] = value; },
        }, "attribute");
        groups.attrs.push([key, target, attr]);
      }
    }
    const doc = {
      documentElement: watch({ lang: "unset" }, "document element"),
      createTextNode: (value) => watch({ nodeType: 3, textContent: value }, "appended node"),
      querySelectorAll(selector) {
        if (selector === "[data-i18n]") return [
          ...groups.plain, ...groups.iconText, ...groups.append,
        ].map(([, element]) => element);
        return groups.attrs.filter(([, , attr]) => selector === "[data-i18n-" + attr + "]")
          .map(([, target]) => target);
      },
    };
    expect(apply(doc, locale) === resolved, "resolved locale");
    expect(doc.documentElement.lang === resolved, "document language");
    for (const [key, el] of groups.plain) expect(el.textContent === expected(key), "plain");
    for (const [key, el, icon, node] of groups.iconText) {
      expect(el.childNodes.length === 2 && el.childNodes[0] === icon && el.childNodes[1] === node
        && node.textContent === expected(key) && el.textContent === "unchanged", "icon text");
    }
    for (const [key, el, icon] of groups.append) {
      expect(el.childNodes.length === 2 && el.childNodes[0] === icon
        && el.childNodes[1].nodeType === 3 && el.childNodes[1].textContent === expected(key)
        && el.textContent === "unchanged", "icon append");
    }
    for (const [key, target, attr] of groups.attrs) expect(target[attr] === expected(key), "attribute");
  }
  return { htmlWrites, mismatches, assertions };
}

test("locale DOM-write oracle distinguishes real writes from comment/string syntax", async () => {
  const source = fs.readFileSync(new URL("../src/ui-locale.js", import.meta.url), "utf8");
  const anchor = "element.textContent = value;";
  assert.equal(source.split(anchor).length, 2, "unique current plain-text assignment");
  const worlds = [
    ["actual", anchor, "", 0],
    ["comment", anchor, "// innerHTML only in explanatory comment\n", 0],
    ["literal", anchor, 'const note = "a//b"; void note; ', 0],
    ["block comment", anchor, "/* innerHTML only in explanatory comment */ ", 0],
    ["line-marker write", anchor, 'const note = "a//b"; void note; element.innerHTML = value; ', 57],
    ["block-marker write", anchor, 'const a = "/*"; element.innerHTML = value; const b = "*/"; void a; void b; ', 57],
    ["bracket write", anchor, 'element["innerHTML"] = value; ', 57],
    ["icon branches write", "if (icon && element.childNodes?.length) {",
      "if (icon) element.innerHTML = value; ", 114],
    ["attribute write", "element.setAttribute?.(attr, uiText(key, resolved));",
      "element.innerHTML = uiText(key, resolved); ", 171],
  ];
  let falseAccepts = 0;
  let falseRejects = 0;
  for (const [name, site, prefix, count] of worlds) {
    // Execute only the exact local self-contained module and these inert
    // source mutations; all writes target the synthetic DOM above.
    assert.equal(source.split(site).length, 2, name + ' unique mutation site');
    const mutated = source.replace(site, prefix + site);
    const unsafe = count > 0;
    const mod = await import("data:text/javascript;base64," + Buffer.from(mutated, "utf8").toString("base64"));
    const result = plainTextOracle(mod.applyUiLocale);
    assert.equal(result.assertions, 348, name + " coverage");
    assert.deepEqual(result.mismatches, [], name + " plain-text behavior");
    const detected = result.htmlWrites.length > 0;
    falseAccepts += unsafe && !detected ? 1 : 0;
    falseRejects += !unsafe && detected ? 1 : 0;
    assert.equal(detected, unsafe, name);
    assert.equal(result.htmlWrites.length, count, name + " exact writes");
  }
  assert.deepEqual({ falseAccepts, falseRejects }, { falseAccepts: 0, falseRejects: 0 });
});

// Batch 3: sentences that wrap part of themselves in bold markup are built
// from per-fragment catalog entries, so applyUiLocale keeps writing plain
// textContent only (no catalog value is ever interpreted as HTML).
test("batch 3: catalogue values are applied as plain text, never as markup", () => {
  const observed = plainTextOracle(applyUiLocale);
  assert.equal(observed.assertions, 348);
  assert.deepEqual(observed.mismatches, [], "plain-text result");
  assert.deepEqual(observed.htmlWrites, [], "locale application must not write HTML");
  assert.doesNotMatch(html, /data-i18n-html/, "markup must not be stored in catalog values");
  const parts = [
    "dan-url", "moi-dong-mot-url-trang-web-doc-qua-jina", "meo-bat", "khung-de-zoom",
    "hoan-tac-4", "bat", "o-thanh-chuong-de-bo-qua-tu-dong", "lay-key-mien-phi-o",
    "key-chi-luu-trong-may-ban", "gemini-doc-chu-truc-tiep-tu-anh",
  ];
  for (const key of parts) {
    for (const locale of ["vi", "en"]) {
      const value = uiText(key, locale);
      assert.notEqual(value, key, key + " missing in " + locale);
      assert.doesNotMatch(value, /<[a-z/]|&amp;/, key + " (" + locale + ") must be plain text");
    }
    assert.notEqual(uiText(key, "en"), uiText(key, "vi"), key + " must be translated");
  }
});

test("batch 3: static Vietnamese text in index.html is marked for translation", () => {
  const VIETNAMESE = /[\u00C0-\u00C3\u00C8-\u00CA\u00CC-\u00CD\u00D2-\u00D5\u00D9-\u00DA\u00DD\u00E0-\u00E3\u00E8-\u00EA\u00EC-\u00ED\u00F2-\u00F5\u00F9-\u00FA\u00FD\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01A0\u01A1\u01AF\u01B0\u1EA0-\u1EF9]/;
  const stack = [];
  const uncovered = [];
  let i = 0;
  while (i < html.length) {
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html[i] === "<") {
      let j = i + 1;
      let quote = null;
      while (j < html.length) {
        const c = html[j];
        if (quote) { if (c === quote) quote = null; }
        else if (c === '"' || c === "'") quote = c;
        else if (c === ">") break;
        j++;
      }
      const tag = html.slice(i, j + 1);
      i = j + 1;
      const close = tag.match(/^<\/\s*([A-Za-z][\w:-]*)/);
      if (close) {
        for (let k = stack.length - 1; k >= 0; k--) {
          if (stack[k].tag === close[1].toLowerCase()) { stack.length = k; break; }
        }
        continue;
      }
      const open = tag.match(/^<\s*([A-Za-z][\w:-]*)/);
      if (!open) continue;
      const name = open[1].toLowerCase();
      const voidTags = ["input", "img", "br", "hr", "meta", "link", "source", "area", "base", "col", "embed", "param", "track", "wbr"];
      const selfClose = /\/\s*>$/.test(tag) || voidTags.includes(name);
      const covered = stack.some((s) => s.covered) || /\sdata-i18n(=|-html=)"/.test(tag);
      if (!selfClose) stack.push({ tag: name, covered });
      continue;
    }
    let k = i;
    while (k < html.length && html[k] !== "<") k++;
    const text = html.slice(i, k);
    if (VIETNAMESE.test(text) && !stack.some((s) => s.covered)) uncovered.push(text.trim().slice(0, 120));
    i = k;
  }
  assert.deepEqual(uncovered, [], "unmarked Vietnamese text in index.html");
});

test("batch 4: key dialog keeps a space between its two sentences in both locales", () => {
  const keyModal = html.slice(html.indexOf('id="keyModal"'));
  const paragraph = keyModal.slice(0, keyModal.indexOf("</p>") + 4);
  // The separating whitespace must collapse to exactly one space in rendered
  // text: the base revision's newline + indentation also matched \s+, so a
  // plain \s+ assertion stayed green on the broken markup.
  const boundary = /<\/span><\/span>([^<]*)<span><span data-i18n="gemini-doc-chu-truc-tiep-tu-anh">/.exec(paragraph);
  assert.ok(boundary, "the two key-dialog sentence groups are adjacent in index.html");
  assert.equal(boundary[1].replace(/[ \t\r\n\f]+/g, " "), " ", "rendered text keeps one space between the two sentences");
  assert.equal(boundary[1], " ", "the separator is a single space in the source, not newline/indentation");
  assert.match(paragraph, /data-i18n="lay-key-mien-phi-o"/);
  assert.match(paragraph, /data-i18n="khong-can-ocr"/);
});

test("batch 3: new labels exist in both catalogs with distinct translations", () => {
  const keys = [
    "ocr-theo-tung-vung", "tu-chon-font-giong-ban-goc-sau-ocr", "tang-toc-webgpu-gpu-metal",
    "nhan-bong-bong", "dung-proxy-anh-khi-host-chan-cors", "doc-url-trang-chuong-bang-jina-reader",
    "bang-thuat-ngu-bo-nho-dich-o-menu",
  ];
  for (const key of keys) {
    assert.ok(hasUiKey("vi", key), "vi catalog missing " + key);
    assert.ok(hasUiKey("en", key), "en catalog missing " + key);
    assert.notEqual(uiText(key, "vi"), key, key);
    assert.notEqual(uiText(key, "en"), uiText(key, "vi"), key + " must have English text");
  }
});
