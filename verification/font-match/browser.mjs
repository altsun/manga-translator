#!/usr/bin/env node
/**
 * Real-browser regression for the source-lettering matcher.
 * Renders synthetic source lettering with known built-in Google Fonts, then
 * checks that the on-device matcher recovers the same family and weight.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const mount = new URL("../../", import.meta.url);
const indexHtml = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const fontHref = /href="(https:\/\/fonts\.googleapis\.com\/css2\?[^"]+)"/u
  .exec(indexHtml)?.[1]?.replaceAll("&amp;", "&");
assert.ok(fontHref, "index.html must declare the Google Fonts stylesheet");
const appHtml = indexHtml
  .replace(/<link rel="preconnect"[^>]*>\s*/gu, "")
  .replace(/<link\s+href="https:\/\/fonts\.googleapis\.com[^>]*>\s*/gsu, "")
  .replace(/<script[^>]+src="https:\/\/cdn\.jsdelivr\.net[^"]+"[^>]*><\/script>\s*/gu, "");

const fixture = `<!doctype html><html lang="vi"><meta charset="utf-8">
<link rel="stylesheet" href="${fontHref}">
<pre id="result">WAIT</pre>
<script type="module">
import { FONT_MATCH_CANDIDATES, FONT_MATCH_WEIGHTS, prototypeMaskForFont, sourceMaskForImage } from "/src/font-match-browser.js";
import { chooseBestFontMatch } from "/src/font-match.js";
import { fontFamilyName } from "/src/regions.js";
try {
  const text = "Hải cẩu";
  await Promise.all(FONT_MATCH_CANDIDATES.flatMap((font) =>
    FONT_MATCH_WEIGHTS.map((weight) => document.fonts.load(weight + " 72px " + font.value, text))
  ));
  await document.fonts.ready;
  const targets = [
    ["Pangolin", "400"], ["Itim", "400"],
    ["Playpen Sans", "400"], ["Playpen Sans", "700"],
    ["Shantell Sans", "400"], ["Shantell Sans", "700"],
    ["Fuzzy Bubbles", "400"], ["Fuzzy Bubbles", "700"],
    ["Be Vietnam Pro", "700"], ["Baloo 2", "700"],
  ];
  const prototypes = FONT_MATCH_CANDIDATES.flatMap((font) =>
    FONT_MATCH_WEIGHTS.map((weight) => ({
      family: font.value, label: font.label, weight,
      mask: prototypeMaskForFont(text, font, weight),
    }))
  ).filter((candidate) => candidate.mask?.ok);
  const paint = (font, weight) => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 140;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#111111";
    ctx.font = weight + " 64px " + font.value;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 320, 70);
    return canvas;
  };
  const results = [];
  for (const [family, weight] of targets) {
    const font = FONT_MATCH_CANDIDATES.find((candidate) => fontFamilyName(candidate.value) === family);
    const canvas = paint(font, weight);
    const region = { x: 40, y: 20, w: 560, h: 100, rot: 0, shape: "rect", style: {}, source: text };
    const source = sourceMaskForImage(canvas, region);
    const pick = chooseBestFontMatch(source, prototypes);
    results.push({
      target: family, weight, accepted: !!pick?.accepted,
      picked: pick ? fontFamilyName(pick.family) : null,
      pickedWeight: pick?.weight ?? null,
      score: pick?.score ?? null,
      margin: pick?.margin ?? null,
    });
  }
  const blank = document.createElement("canvas");
  blank.width = 300;
  blank.height = 100;
  blank.getContext("2d").fillStyle = "#ffffff";
  blank.getContext("2d").fillRect(0, 0, 300, 100);
  const blankMask = sourceMaskForImage(blank, { x: 20, y: 10, w: 260, h: 80, rot: 0, shape: "rect", style: {} });
  const rotatedMask = sourceMaskForImage(blank, { x: 20, y: 10, w: 260, h: 80, rot: 15, shape: "rect", style: {} });
  const styled = document.createElement("canvas");
  styled.width = 640;
  styled.height = 140;
  const styledCtx = styled.getContext("2d", { willReadFrequently: true });
  styledCtx.fillStyle = "#404040";
  styledCtx.fillRect(0, 0, styled.width, styled.height);
  styledCtx.font = 'italic 700 64px "Playpen Sans"';
  styledCtx.textAlign = "center";
  styledCtx.textBaseline = "middle";
  styledCtx.lineJoin = "round";
  styledCtx.lineWidth = 6;
  styledCtx.strokeStyle = "#000000";
  styledCtx.strokeText("Chapter 1", 320, 70);
  styledCtx.fillStyle = "#ffffff";
  styledCtx.fillText("Chapter 1", 320, 70);
  const styledMask = sourceMaskForImage(styled, {
    x: 40, y: 20, w: 560, h: 100, rot: 0, shape: "rect", style: {}, source: "Chapter 1",
  });
  window.__result = {
    results,
    faces: prototypes.length,
    blankReason: blankMask.reason,
    rotatedReason: rotatedMask.reason,
    styled: styledMask.style || null,
  };
  document.querySelector("#result").textContent = JSON.stringify(window.__result);
} catch (error) {
  window.__result = { error: error.stack || String(error) };
  document.querySelector("#result").textContent = JSON.stringify(window.__result);
}
</script></html>`;

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/fixture.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(fixture);
    return;
  }
  if (path === "/app.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(appHtml);
    return;
  }
  if (!/^\/src\/[\w.-]+\.js$/u.test(path)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const content = await readFile(new URL(path.slice(1), mount));
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" }).end(content);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

function browserExecutable() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  if (process.platform === "win32") return candidates.find(existsSync) ?? "chrome";
  return "chromium";
}

const profile = await mkdtemp(join(tmpdir(), "mt-font-match-"));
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
browser.on("exit", () => failPending(new Error("Chromium exited before the font matcher check completed")));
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
    const timer = setTimeout(() => settle(reject, new Error(`${method} timed out`)), 15000);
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

let browserVersion = "unknown";
let result;
try {
  browserVersion = (await cdp("Browser.getVersion")).product;
  const { targetInfos } = await cdp("Target.getTargets");
  const { targetId } = targetInfos.find((target) => target.type === "page");
  const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  await cdp("Page.enable", {}, sessionId);
  await cdp("Runtime.enable", {}, sessionId);
  await cdp("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/fixture.html` }, sessionId);
  for (let attempt = 0; attempt < 300 && !result; attempt++) {
    await wait(50);
    result = await evaluate("window.__result || null", sessionId);
  }
  assert.ok(result, "browser font matcher did not finish");
  if (result.error) throw new Error(result.error);
  assert.equal(result.blankReason, "low-contrast");
  assert.equal(result.rotatedReason, "rotated");
  assert.deepEqual(result.styled, {
    color: "#ffffff",
    outline: true,
    outlineColor: "#000000",
    outlineWidth: result.styled.outlineWidth,
    italic: true,
  });
  assert.ok(result.styled.outlineWidth >= 2 && result.styled.outlineWidth <= 8);
  for (const row of result.results) {
    assert.equal(row.accepted, true, `${row.target} ${row.weight} was not accepted`);
    assert.equal(row.picked, row.target, `${row.target} ${row.weight} picked ${row.picked} ${row.pickedWeight}`);
    assert.equal(row.pickedWeight, row.weight, `${row.target} ${row.weight} picked weight ${row.pickedWeight}`);
  }

  // Load the real application shell as well: its main module must import the
  // new matcher modules, render both toggles, and synchronize them through
  // the actual event handler.
  await cdp("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/app.html` }, sessionId);
  let appUi = null;
  for (let attempt = 0; attempt < 300; attempt++) {
    await wait(50);
    appUi = await evaluate(`(() => {
      const menu = document.querySelector("#autoFontToggle");
      const global = document.querySelector("#gAutoFont");
      const pageButton = document.querySelector("#gFontAutoPage");
      if (!menu || !global || !pageButton) return null;
      const initiallyChecked = menu.checked && global.checked;
      menu.checked = false;
      menu.dispatchEvent(new Event("change", { bubbles: true }));
      const mirroredOff = !global.checked;
      menu.checked = true;
      menu.dispatchEvent(new Event("change", { bubbles: true }));
      return {
        initiallyChecked,
        mirroredOff,
        restoredOn: menu.checked && global.checked,
        pageButton: pageButton.textContent.trim(),
      };
    })()`, sessionId);
    if (appUi) break;
  }
  assert.ok(appUi, "real application UI did not render the automatic font controls");
  assert.equal(appUi.initiallyChecked, true);
  assert.equal(appUi.mirroredOff, true);
  assert.equal(appUi.restoredOn, true);
  assert.match(appUi.pageButton, /Tự chọn font giống bản gốc/u);

  console.log(JSON.stringify({
    model: "font-match-browser",
    browser: browserVersion,
    faces: result.faces,
    recovered: result.results.length,
    cases: result.results,
    negativeControls: ["blank crop rejected", "rotated crop rejected"],
    appUi,
    verdict: "PASS",
  }, null, 2));
} finally {
  browser.kill();
  server.close();
}
