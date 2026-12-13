import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const mount = new URL("../../", import.meta.url);
const fixture = `<body><output id="verdict">WAIT</output><script type="module">
import { createState, restore, persist } from "/src/project.js";
import { makeRegion } from "/src/regions.js";
const check = (ok, description) => { if (!ok) throw new Error(description); };
const until = async (f) => {
  for (let i = 0; i < 100; i++) {
    if (f()) return;
    await new Promise(r => setTimeout(r, 35));
  }
  throw new Error("Timed out waiting for editor");
};
try {
  localStorage.removeItem("mt-showRegionLabels");
  const state = createState();
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 400;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 320, 400);
  const blob = await new Promise(r => canvas.toBlob(r));
  const a = makeRegion({ cls: "text_bubble", box: { x: 40, y: 40, w: 80, h: 40 }, text: "…", source: "..." });
  const b = makeRegion({ cls: "manual", box: { x: 120, y: 180, w: 100, h: 40 }, text: "Hello", source: "From source" });
  b.shape = "quad";
  b.quad = [[120, 180], [220, 185], [218, 225], [120, 220]];
  state.pages = [{ id: "synthetic", name: "synthetic.png", width: 320, height: 400,
    imageBlob: blob, cleanBlob: blob, regions: [a, b] }];
  state.activeId = "synthetic";
  await restore();
  await persist(state);
  const frame = document.createElement("iframe");
  frame.width = new URLSearchParams(location.search).get("width") || 1150;
  frame.height = 720;
  frame.src = "/index.html";
  document.body.append(frame);
  const get = (q) => frame.contentDocument.querySelector(q);
  const loaded = () => get("#resultRegions .box") && get("#resultCanvas")?.width === 320;
  await until(loaded);
  const compareGeometry = () => {
    const a = get("#overlay .box");
    const b = get("#resultRegions .box");
    for (const f of ["left", "top", "width", "height", "transform"])
      check(a.style[f] === b.style[f], "rectangle " + f);
    check(get("#overlay polygon").getAttribute("points") === get("#resultRegions polygon").getAttribute("points"), "quad points");
    check(frame.contentWindow.getComputedStyle(b).pointerEvents === "none", "pointer transparency");
  };
  compareGeometry();
  check(!get("#showRegionLabels").checked && !get("#overlay .tag"), "default label hidden");
  check(!get("#resultRegions .tag, #resultRegions .handle"), "read-only result guides");
  const pixels = get("#resultCanvas").toDataURL();
  get("#showRegionLabels").click();
  check(get("#overlay .tag").textContent.includes("chữ trong bong bóng"), "show label");
  get("#cShowBoxes").click();
  check(!get("#showBoxes").checked && !get("#resultRegions .box, #overlay .box"), "hide both guides");
  check(get("#resultCanvas").toDataURL() === pixels, "guides do not modify translated pixels");
  get("#showBoxes").click();
  const prev = get("#overlay .box").style.left;
  get("#zoomIn").click();
  check(get("#overlay .box").style.left !== prev, "zoom");
  compareGeometry();
  get("#compareToggle").click();
  get("#showBoxes").click();
  check(!get("#overlay .box") && !get("#resultRegions .box"), "single-pane guides off");
  check([...frame.contentDocument.querySelectorAll("#overlay .preview")].some(n => n.textContent === "…"), "actual punctuation retained");
  frame.contentWindow.location.reload();
  await until(loaded);
  check(get("#showRegionLabels").checked && get("#overlay .tag"), "persist opt-in");
  document.querySelector("#verdict").textContent = "PASS";
} catch (error) {
  document.querySelector("#verdict").textContent = "FAIL " + error.message;
}
</script></body>`;

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'");
  if (path === "/fixture") return res.writeHead(200, {"Content-Type": "text/html; charset=utf-8"}).end(fixture);
  if (!/^\/(?:index\.html|src\/[\w.-]+\.(?:js|css))$/.test(path)) return res.writeHead(404).end();
  try {
    const content = await readFile(new URL(path.slice(1), mount));
    res.writeHead(200, {"Content-Type": path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "text/html; charset=utf-8"}).end(content);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const profile = await mkdtemp(join(tmpdir(), "mt-guides-"));
const browser = spawn(process.env.CHROME_BIN || "chromium", [
  "--headless", "--no-sandbox", "--disable-dev-shm-usage", "--disable-background-networking",
  `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank",
], { stdio: "ignore" });
let startError;
browser.on("error", err => { startError = err; });
let ws;
try {
  let port;
  for (let i = 0; i < 80 && !port; i++) {
    if (startError) throw startError;
    if (browser.exitCode !== null) throw new Error("Chromium exited before CDP was ready");
    port = (await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "")).split("\n")[0];
    if (!port) await wait(50);
  }
  assert.ok(port, "Chromium debugging port");
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === "page");
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await Promise.race([new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }), wait(3000).then(() => { throw new Error("CDP open timeout"); })]);
  let id = 0;
  async function cdp(method, params) {
    const current = ++id;
    const {result, error} = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { ws.removeEventListener("message", receive); reject(new Error(method + " timed out")); }, 3000);
      function receive({data}) {
        const message = JSON.parse(data);
        if (message.id !== current) return;
        clearTimeout(timer);
        ws.removeEventListener("message", receive);
        resolve(message);
      }
      ws.addEventListener("message", receive);
      ws.send(JSON.stringify({id: current, method, params}));
    });
    if (error) throw new Error(error.message);
    return result;
  }
  for (const width of [1150, 390]) {
    await cdp("Page.navigate", {url: `http://127.0.0.1:${server.address().port}/fixture?width=${width}`});
    let verdict;
    for (let i = 0; i < 100; i++) {
      const r = await cdp("Runtime.evaluate", {expression: `location.search === "?width=${width}" ? document.querySelector("#verdict")?.textContent : null`, returnByValue: true});
      verdict = r.result.value;
      if (verdict && verdict !== "WAIT") break;
      await wait(50);
    }
    assert.equal(verdict, "PASS", `${width}px fixture`);
  }
  console.log("Chromium desktop and narrow-layout guide checks passed.");
} finally {
  ws?.close();
  browser.kill();
  server.closeAllConnections();
  await new Promise(r => server.close(r));
  await wait(150);
  await rm(profile, {recursive: true, force: true, maxRetries: 3});
}
