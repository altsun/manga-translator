#!/usr/bin/env node
/**
 * PR #144 key-dialog punctuation BEFORE/AFTER evidence.
 *
 * Captures the Gemini key dialog at the exact PR base and AFTER revisions via
 * the closed verification/fixture-html.mjs projection in headless Chrome.
 * Synthetic state only: no import, no API key typed, no network.
 *
 * Usage:
 *   node verification/ui-locale-batch4-dialog/check-browser.mjs \
 *     --base-revision <full sha> --after-revision <full sha> \
 *     --base-tree <dir> --after-tree <dir> --out-dir DIR
 *
 * The two tree directories are exported from immutable Git objects
 * (git archive) so the PNGs render the exact revisions, not a worktree.
 */
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, index, all) => {
    if (value.startsWith("--")) pairs.push([value.slice(2), all[index + 1] ?? ""]);
    return pairs;
  }, []),
);
const required = ["base-revision", "after-revision", "base-tree", "after-tree", "out-dir"];
for (const key of required) {
  if (!args[key]) throw new Error("missing --" + key);
}
const OUT = args["out-dir"];
mkdirSync(join(OUT, "screenshots"), { recursive: true });

const VIEWPORT = { width: 1280, height: 900, deviceScaleFactor: 2 };
const THEME = "light";
const SCENARIOS = [
  { locale: "en", slug: "key-dialog-en", expected: "context — no OCR needed", expectedTitle: "Enter Gemini API key" },
  { locale: "vi", slug: "key-dialog-vi", expected: "ngữ cảnh — không cần OCR", expectedTitle: "Nhập Gemini API key" },
];

const lucideStub = `window.lucide = { createIcons() {
  for (const icon of document.querySelectorAll("i[data-lucide]")) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "24"); svg.setAttribute("height", "24");
    svg.setAttribute("class", "lucide lucide-" + icon.dataset.lucide);
    icon.replaceWith(svg);
  }
} };`;

function browserExecutable() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  return "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
}

async function capture({ root, revision, side, scenario }) {
  const mount = new URL("file:///" + root.replace(/\\/g, "/") + "/");
  const { projectFixtureHtml } = await import(mount + "verification/fixture-html.mjs");
  const html = projectFixtureHtml(readFileSync(new URL("./index.html", mount), "utf8"), { lucide: true }).html;

  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'");
    if (path === "/fixture-lucide.js") { res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" }).end(lucideStub); return; }
    if (path === "/index.html") { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html); return; }
    if (!/^\/src\/[\w.-]+\.(?:js|css)$/.test(path)) { res.writeHead(404).end(); return; }
    try {
      const body = await readFile(new URL(path.slice(1), mount));
      res.writeHead(200, { "Content-Type": path.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8" }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  const profile = await mkdtemp(join(tmpdir(), "mt-pr144-dialog-"));
  const browser = spawn(browserExecutable(), [
    "--headless", "--disable-dev-shm-usage", "--disable-background-networking", "--disable-extensions",
    "--no-first-run", "--force-color-profile=srgb", "--hide-scrollbars",
    `--user-data-dir=${profile}`, "--remote-debugging-pipe", "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });

  let id = 0, incoming = "", transportError;
  const pending = new Map();
  const failPending = (error) => { transportError ??= error; for (const r of pending.values()) r.reject(transportError); };
  browser.on("error", failPending);
  browser.on("exit", () => failPending(new Error("Chromium exited early")));
  browser.stdio[3].on("error", failPending);
  browser.stdio[4].setEncoding("utf8");
  browser.stdio[4].on("data", (chunk) => {
    incoming += chunk;
    for (let end; (end = incoming.indexOf("\0")) !== -1;) {
      const raw = incoming.slice(0, end); incoming = incoming.slice(end + 1);
      try {
        const { id: rid, error, result } = JSON.parse(raw);
        const req = pending.get(rid);
        if (error) req?.reject(new Error(error.message)); else req?.resolve(result);
      } catch (error) { failPending(error); }
    }
  });
  const cdp = (method, params = {}, sessionId) => {
    if (transportError) return Promise.reject(transportError);
    const rid = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => settle(reject, new Error(method + " timed out")), 20000);
      function settle(cb, value) { clearTimeout(timer); pending.delete(rid); cb(value); }
      pending.set(rid, { resolve: (value) => settle(resolve, value), reject: (error) => settle(reject, error) });
      browser.stdio[3].write(JSON.stringify({ id: rid, method, params, sessionId }) + "\0");
    });
  };
  const evaluate = async (expression, sessionId) => {
    const response = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };

  try {
    const versionInfo = await cdp("Browser.getVersion");
    const { targetInfos } = await cdp("Target.getTargets");
    const { targetId } = targetInfos.find((t) => t.type === "page");
    const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
    await cdp("Page.enable", {}, sessionId);
    await cdp("Runtime.enable", {}, sessionId);
    await cdp("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, mobile: false }, sessionId);
    await cdp("Page.navigate", { url: "http://127.0.0.1:" + server.address().port + "/index.html" }, sessionId);

    // Wait for the app's module init to wire the click handler: a click must
    // actually un-hide the dialog, not just see the elements exist.
    let ready = false;
    for (let attempt = 0; attempt < 300 && !ready; attempt++) {
      await wait(50);
      ready = await evaluate(`(() => {
        if (document.readyState !== "complete") return false;
        if (!window.lucide) return false;
        const btn = document.querySelector("#btnKey");
        const modal = document.querySelector("#keyModal");
        if (!btn || !modal || !document.querySelector("#uiLocale")) return false;
        btn.classList.remove("hidden");
        btn.click();
        return !modal.classList.contains("hidden");
      })()`, sessionId).catch(() => false);
    }
    if (!ready) throw new Error("the editor did not become ready or the key dialog did not open");

    await evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(THEME)}`, sessionId);
    // The select's change handler applies the catalog; for the default locale
    // confirm the title shows that locale's catalog text rather than assuming
    // documentElement.lang alone means applyUiLocale ran.
    let switched = false;
    for (let attempt = 0; attempt < 100 && !switched; attempt++) {
      await wait(50);
      switched = await evaluate(`(() => {
        const select = document.querySelector("#uiLocale");
        if (!select) return false;
        select.value = ${JSON.stringify(scenario.locale)};
        select.dispatchEvent(new Event("change", { bubbles: true }));
        const title = document.querySelector('#keyModal [data-i18n="nhap-gemini-api-key"]');
        return document.documentElement.lang === ${JSON.stringify(scenario.locale)} &&
          !!title && title.textContent === ${JSON.stringify(scenario.expectedTitle)};
      })()`, sessionId).catch(() => false);
    }
    if (!switched) throw new Error("locale selector did not switch to " + scenario.locale);

    if (await evaluate('document.querySelector("#keyModal").classList.contains("hidden")', sessionId)) {
      throw new Error("key dialog is not visible for locale " + scenario.locale);
    }
    await wait(300);

    const observed = await evaluate(`(() => {
      const p = document.querySelector("#keyModal p.muted");
      const title = document.querySelector('#keyModal [data-i18n="nhap-gemini-api-key"]');
      return {
        renderedText: p ? p.innerText : null,
        textLength: p ? p.innerText.length : 0,
        dialogTitle: title ? title.textContent : null,
        dialogVisible: !document.querySelector("#keyModal").classList.contains("hidden"),
        readyState: document.readyState,
        locale: document.documentElement.lang,
        theme: document.documentElement.dataset.theme,
      };
    })()`, sessionId);
    if (!observed.dialogVisible) throw new Error("key dialog is not visible for locale " + scenario.locale);

    const shot = await cdp("Page.captureScreenshot", { format: "png" }, sessionId);
    const file = side + "-" + scenario.slug + "-1280x900-" + scenario.locale + ".png";
    const bytes = Buffer.from(shot.data, "base64");
    writeFileSync(join(OUT, "screenshots", file), bytes);

    return {
      side,
      scenario: scenario.slug,
      file,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      revision,
      viewport: [VIEWPORT.width, VIEWPORT.height],
      deviceScaleFactor: VIEWPORT.deviceScaleFactor,
      theme: observed.theme,
      language: observed.locale,
      syntheticState: "fixture projection of index.html, no project or image loaded, no API key typed",
      dialogVisible: observed.dialogVisible,
      dialogVisibleConfirmed: observed.dialogVisible === true,
      dialogTitle: observed.dialogTitle,
      readyState: observed.readyState,
      renderedText: observed.renderedText,
      textLength: observed.textLength,
      expectedSeparator: scenario.expected,
      separatorObserved: observed.renderedText.includes(scenario.expected),
      browser: versionInfo.product,
    };
  } finally {
    browser.kill();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await wait(200);
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

const rows = [];
for (const scenario of SCENARIOS) {
  rows.push(await capture({ root: args["base-tree"], revision: args["base-revision"], side: "before", scenario }));
  rows.push(await capture({ root: args["after-tree"], revision: args["after-revision"], side: "after", scenario }));
}
writeFileSync(join(OUT, "screenshots", "receipt.json"), JSON.stringify({
  pr: "altsun/manga-translator#144",
  base: args["base-revision"],
  after: args["after-revision"],
  viewport: [VIEWPORT.width, VIEWPORT.height],
  deviceScaleFactor: VIEWPORT.deviceScaleFactor,
  theme: THEME,
  browser: rows[0].browser,
  screenshots: rows,
}, null, 2) + "\n");
console.log(JSON.stringify({ out: OUT, rows: rows.map((r) => ({ side: r.side, scenario: r.scenario, dialogVisible: r.dialogVisible, separatorObserved: r.separatorObserved, file: r.file })) }, null, 2));
