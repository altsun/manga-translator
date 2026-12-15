#!/usr/bin/env node
/**
 * Bounded Chromium measurement of the real toolbar/chapterbar controls.
 * The pure finite-state CSS proof is check.mjs; this script checks the browser
 * box metrics as a separate engine-level regression.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const mount = new URL("../../", import.meta.url);
const EXPECTED_HEIGHT = 32;
const ICON_SIZES = new Set([15, 17]);
const STATES = [
  { width: 1600, visible: 13 },
  { width: 1150, visible: 13 },
  { width: 980, visible: 13 },
  { width: 860, visible: 15 },
  { width: 820, visible: 14 },
  { width: 390, visible: 14 },
];

const lucideStub = `
window.lucide = {
  createIcons() {
    for (const icon of document.querySelectorAll("i[data-lucide]")) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("width", "24");
      svg.setAttribute("height", "24");
      svg.setAttribute("class", "lucide lucide-" + icon.dataset.lucide);
      icon.replaceWith(svg);
    }
  }
};
`;

function fixtureHtml() {
  return readFileSync(new URL("../../index.html", import.meta.url), "utf8")
    .replace(/<link\s+rel="preconnect"[^>]*>\s*/g, "")
    .replace(/<link\s+href="https:\/\/fonts\.googleapis\.com[^>]*>\s*/gs, "")
    .replace(/<script[^>]+src="https:\/\/cdn\.jsdelivr\.net[^"]+"[^>]*><\/script>\s*/g, "")
    .replace("</head>", `<script src="/fixture-lucide.js"></script></head>`);
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'",
  );
  if (path === "/fixture-lucide.js") {
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" }).end(lucideStub);
    return;
  }
  if (path === "/index.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(fixtureHtml());
    return;
  }
  if (!/^\/src\/[\w.-]+\.(?:js|css)$/.test(path)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const content = await readFile(new URL(path.slice(1), mount));
    res.writeHead(200, {
      "Content-Type": path.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8",
    }).end(content);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

function browserExecutable() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const windowsCandidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  if (process.platform === "win32") {
    return windowsCandidates.find((candidate) => existsSync(candidate)) ?? "chrome";
  }
  return "chromium";
}

const profile = await mkdtemp(join(tmpdir(), "mt-control-heights-"));
const browser = spawn(browserExecutable(), [
  "--headless",
  "--disable-dev-shm-usage",
  "--disable-background-networking",
  "--disable-extensions",
  "--no-first-run",
  ...(process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
  `--user-data-dir=${profile}`,
  "--remote-debugging-pipe",
  "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });

let id = 0;
let incoming = "";
let transportError;
const pending = new Map();

function failPending(error) {
  transportError ??= error;
  for (const request of pending.values()) request.reject(transportError);
}

browser.on("error", failPending);
browser.on("exit", () => failPending(new Error("Chromium exited before the check completed")));
browser.stdio[3].on("error", failPending);
browser.stdio[4].on("error", failPending);
browser.stdio[4].setEncoding("utf8");
browser.stdio[4].on("data", (chunk) => {
  incoming += chunk;
  for (let end; (end = incoming.indexOf("\0")) !== -1;) {
    const raw = incoming.slice(0, end);
    incoming = incoming.slice(end + 1);
    try {
      const { id: responseId, error, result } = JSON.parse(raw);
      const request = pending.get(responseId);
      if (error) request?.reject(new Error(error.message));
      else request?.resolve(result);
    } catch (error) {
      failPending(error);
    }
  }
});

function cdp(method, params = {}, sessionId) {
  if (transportError) return Promise.reject(transportError);
  const requestId = ++id;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => settle(reject, new Error(`${method} timed out`)), 10000);
    function settle(callback, value) {
      clearTimeout(timer);
      pending.delete(requestId);
      callback(value);
    }
    pending.set(requestId, {
      resolve: (value) => settle(resolve, value),
      reject: (error) => settle(reject, error),
    });
    browser.stdio[3].write(`${JSON.stringify({ id: requestId, method, params, sessionId })}\0`);
  });
}

async function evaluate(expression, sessionId) {
  const response = await cdp("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }, sessionId);
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
  }
  return response.result.value;
}

const measureExpression = `(() => {
  const rows = [...document.querySelectorAll(".toolbar, .chapterbar")];
  const controls = rows.flatMap((row) => [...row.querySelectorAll("button, select, input")].map((element) => {
    const isTextInput = element.tagName === "INPUT" && element.type === "text" && !element.hidden;
    if (element.tagName === "INPUT" && !isTextInput) return null;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const visible = rect.width > 0 && rect.height > 0 && style.display !== "none";
    if (!visible) return null;
    return {
      id: element.id,
      tag: element.tagName,
      row: row.className,
      height: rect.height,
      cssHeight: style.height,
      boxSizing: style.boxSizing,
      display: style.display,
      alignItems: style.alignItems,
      justifyContent: style.justifyContent,
      icons: [...element.querySelectorAll(":scope > svg")].map((icon) => {
        const box = icon.getBoundingClientRect();
        return { width: box.width, height: box.height };
      }),
    };
  }).filter(Boolean));
  return {
    ready: Boolean(
      document.querySelector(".toolbar svg, .chapterbar svg") &&
      getComputedStyle(document.querySelector("#ocrLang")).display === "none"
    ),
    controls,
  };
})()`;

let version = "unknown";
let measured = 0;
try {
  const versionInfo = await cdp("Browser.getVersion");
  version = versionInfo.product;
  const { targetInfos } = await cdp("Target.getTargets");
  const { targetId } = targetInfos.find((target) => target.type === "page");
  const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  await cdp("Page.enable", {}, sessionId);
  await cdp("Runtime.enable", {}, sessionId);
  await cdp("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/index.html` }, sessionId);

  let ready = false;
  let lastMeasurement = null;
  let lastEvaluateError = null;
  for (let attempt = 0; attempt < 150 && !ready; attempt++) {
    await wait(40);
    try {
      lastMeasurement = await evaluate(measureExpression, sessionId);
      ready = lastMeasurement.ready;
      lastEvaluateError = null;
    } catch (error) {
      lastEvaluateError = error.message;
    }
  }
  if (!ready) {
    const diagnostic = await evaluate(`(async () => ({
      href: location.href,
      readyState: document.readyState,
      lucide: typeof window.lucide,
      lucideIcons: document.querySelectorAll("i[data-lucide]").length,
      toolbarIcons: document.querySelectorAll(".toolbar svg, .chapterbar svg").length,
      links: [...document.querySelectorAll("link[rel=stylesheet]")].map((link) => link.href),
      sheets: [...document.styleSheets].map((sheet) => ({
        href: sheet.href,
        rules: (() => { try { return sheet.cssRules.length; } catch (error) { return error.message; } })(),
      })),
      resources: performance.getEntriesByType("resource").map((entry) => ({
        name: entry.name,
        decodedBodySize: entry.decodedBodySize,
        transferSize: entry.transferSize,
      })),
      cssResponse: await fetch("./src/style.css").then(async (response) => ({
        status: response.status,
        type: response.headers.get("content-type"),
        length: (await response.text()).length,
      })),
    }))()`, sessionId).catch((error) => ({ error: error.message }));
    console.error(JSON.stringify({ diagnostic, lastMeasurement, lastEvaluateError }, null, 2));
  }
  assert.equal(ready, true, "the real editor loaded and rendered its toolbar icons");

  for (const { width, visible: expectedVisible } of STATES) {
    await cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    }, sessionId);
    for (const theme of ["light", "dark"]) {
      await evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`, sessionId);
      const { controls } = await evaluate(measureExpression, sessionId);
      measured += controls.length;
      assert.equal(
        controls.length,
        expectedVisible,
        `visible control count at ${width}px (${theme}): ${controls.map((control) => control.id).join(", ")}`,
      );
      const heights = new Set(controls.map((control) => control.height));
      assert.deepEqual([...heights], [EXPECTED_HEIGHT], `one outer height at ${width}px (${theme})`);
      for (const control of controls) {
        const label = `${control.tag}#${control.id || "?"} at ${width}px (${theme})`;
        assert.equal(control.cssHeight, `${EXPECTED_HEIGHT}px`, `CSS height: ${label}`);
        assert.equal(control.boxSizing, "border-box", `box sizing: ${label}`);
        if (control.tag === "BUTTON") {
          assert.ok(["inline-flex", "flex"].includes(control.display), `flex display: ${label}`);
          assert.equal(control.alignItems, "center", `vertical alignment: ${label}`);
          assert.equal(control.justifyContent, "center", `horizontal alignment: ${label}`);
          for (const icon of control.icons) {
            assert.equal(icon.width, icon.height, `square icon: ${label}`);
            assert.ok(ICON_SIZES.has(icon.width) && ICON_SIZES.has(icon.height),
              `compact icon size ${icon.width}x${icon.height}: ${label}`);
          }
        }
      }
      if (process.env.MT_SCREENSHOT_PATH && width === 1150 && theme === "light") {
        const screenshot = await cdp("Page.captureScreenshot", { format: "png" }, sessionId);
        writeFileSync(process.env.MT_SCREENSHOT_PATH, Buffer.from(screenshot.data, "base64"));
      }
    }
  }
  console.log(JSON.stringify({
    engine: version,
    method: "bounded Chromium border-box measurement",
    viewports: STATES.map((state) => state.width),
    themes: ["light", "dark"],
    measuredControlStates: measured,
    expectedHeight: EXPECTED_HEIGHT,
    verdict: "PASS",
  }, null, 2));
} finally {
  browser.kill();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await wait(200);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
