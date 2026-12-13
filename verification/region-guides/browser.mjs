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
    check(frame.contentWindow.getComputedStyle(b).pointerEvents === "auto", "translation guides accept pointers");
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
  const win = frame.contentWindow;
  const pointer = (target, type, x, y) => target.dispatchEvent(
    new win.PointerEvent(type, {bubbles: true, clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1}),
  );
  const right = () => get("#resultRegions .box");
  const left = () => get("#overlay .box");
  const rightStart = right().style.left;
  const leftStart = left().style.left;
  const rightRect = right().getBoundingClientRect();
  pointer(right(), "pointerdown", rightRect.left + 10, rightRect.top + 10);
  check(left().classList.contains("selected") && right().classList.contains("selected"), "right click highlights both");
  const priorRaster = get("#resultCanvas").toDataURL();
  pointer(win, "pointermove", rightRect.left + 36, rightRect.top + 22);
  check(left().style.left === leftStart && right().style.left !== rightStart, "right drag leaves left fixed");
  await until(() => get("#resultCanvas").toDataURL() !== priorRaster);
  const placed = right().style.left;
  const pressK = () => frame.contentDocument.documentElement.dispatchEvent(
    new win.KeyboardEvent("keydown", {key:"k", bubbles:true}));
  pressK();
  check(right().classList.contains("keep"), "K enables Keep during the drag");
  pointer(win, "pointermove", rightRect.left + 80, rightRect.top + 62);
  pressK();
  pointer(win, "pointermove", rightRect.left + 110, rightRect.top + 82);
  check(!right().classList.contains("keep") && right().style.left === placed,
    "disabling Keep cannot resume the cancelled pointer gesture");
  pointer(win, "pointerup", rightRect.left + 110, rightRect.top + 82);
  let box = get("#overlay .box");
  let rect = box.getBoundingClientRect();
  pointer(box, "pointerdown", rect.left + 10, rect.top + 10);
  box = get("#overlay .box");
  const start = box.style.left;
  pointer(win, "pointermove", rect.left + 35, rect.top + 37);
  check(box === get("#overlay .box") && box.style.left !== start, "stable original during move");
  check(right().style.left === placed, "left drag leaves translated position fixed");
  pointer(win, "pointerup", rect.left + 35, rect.top + 37);
  box = get("#overlay .box");
  rect = box.getBoundingClientRect();
  pointer(box.querySelector('[data-dir="se"]'), "pointerdown", rect.right, rect.bottom);
  box = get("#overlay .box");
  const beforeResize = box.style.width;
  pointer(win, "pointermove", rect.right + 23, rect.bottom + 21);
  check(box === get("#overlay .box") && beforeResize !== box.style.width, "stable original during resize");
  check(right().style.width === box.style.width, "shared size follows resize");
  pointer(win, "pointerup", rect.right + 23, rect.bottom + 21);
  const qRight = () => get("#resultRegions polygon");
  const qLeft = () => get("#overlay polygon");
  qRight().dispatchEvent(new win.KeyboardEvent("keydown", {key:"Enter", bubbles:true}));
  check(qRight().getAttribute("aria-pressed") === "true" && qLeft().classList.contains("selected"), "quad keyboard selection");
  const xBeforeKey = qRight().getAttribute("points");
  qRight().dispatchEvent(new win.KeyboardEvent("keydown", {key:"ArrowRight", shiftKey:true, bubbles:true}));
  check(qRight().getAttribute("points") !== xBeforeKey && qRight() === frame.contentDocument.activeElement,
    "keyboard move restores focus");
  const reset = get("#btnResetTranslationPosition");
  check(reset, "inspector reset reachable from source selection");
  reset.click();
  check(qRight().getAttribute("points") === qLeft().getAttribute("points"), "inspector resets translation to source");
  const measureAnchors = () => {
    const scale = Number(get("#resultRegions svg").getAttribute("width")) / 320;
    const rectAnchor = {x:(parseFloat(right().style.left)+parseFloat(right().style.width)/2)/scale,
      y:(parseFloat(right().style.top)+parseFloat(right().style.height)/2)/scale};
    const vertices = qRight().getAttribute("points").split(" ").map(s=>s.split(",").map(Number));
    const quadAnchor = {x:vertices.reduce((sum,p)=>sum+p[0],0)/vertices.length,
      y:vertices.reduce((sum,p)=>sum+p[1],0)/vertices.length};
    return [rectAnchor,quadAnchor];
  };
  const qBefore = qRight().getAttribute("points");
  const qSource = qLeft().getAttribute("points");
  const qr = qRight().getBoundingClientRect();
  pointer(qRight(), "pointerdown", qr.left + 5, qr.top + 5);
  pointer(win, "pointermove", qr.left + 25, qr.top + 17);
  check(qBefore !== qRight().getAttribute("points") && qSource === qLeft().getAttribute("points"), "independent quad placement");
  pointer(win, "pointerup", qr.left + 25, qr.top + 17);
  const expectedAnchors = measureAnchors();
  get("#compareToggle").click();
  const preview = () => get("#overlay [data-preview-for='" + left().dataset.id + "']");
  let solo = left();
  const bounds = solo.getBoundingClientRect();
  pointer(solo.querySelector('[data-dir="se"]'), "pointerdown", bounds.right, bounds.bottom);
  solo = left();
  const oldPreview = preview();
  const anchorX = parseFloat(oldPreview.style.left) + parseFloat(oldPreview.style.width) / 2;
  pointer(win, "pointermove", bounds.right + 18, bounds.bottom + 15);
  check(solo === left(), "single-pane guide retains drag identity");
  check(oldPreview !== preview() && preview().style.width === solo.style.width, "single-pane preview follows live resize");
  check(Math.abs(parseFloat(preview().style.left) + parseFloat(preview().style.width) / 2 - anchorX) < 0.01,
    "single-pane resize keeps independent text center");
  pointer(win, "pointerup", bounds.right + 18, bounds.bottom + 15);
  get("#showBoxes").click();
  check(!get("#overlay .box") && !get("#resultRegions .box"), "single-pane guides off");
  check([...frame.contentDocument.querySelectorAll("#overlay .preview")].some(n => n.textContent === "…"), "actual punctuation retained");
  const findAnchors = (project) => [a.id,b.id].map(id =>
    project?.pages[0]?.regions.find(r => r.id === id)?.translationPosition);
  const samePosition = (p,a) => p && Math.abs(p.x-a.x)<0.02 && Math.abs(p.y-a.y)<0.02;
  let saved;
  await until(() => {
    void restore().then(p => { saved = findAnchors(p); });
    return saved?.every((p,i) => samePosition(p,expectedAnchors[i]));
  });
  frame.contentWindow.location.reload();
  await until(loaded);
  check(get("#showRegionLabels").checked && get("#overlay .tag"), "persist opt-in");
  check(measureAnchors().every((p,i) => samePosition(p,saved[i])),
    "saved and reloaded rectangle and polygon anchors match");
  check(right().style.left !== left().style.left, "independent rectangle survives reload");
  check(qRight().getAttribute("points") !== qLeft().getAttribute("points"), "independent polygon survives reload");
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
  "--headless", "--disable-dev-shm-usage", "--disable-background-networking",
  ...(process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
  `--user-data-dir=${profile}`, "--remote-debugging-pipe", "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });

let id = 0, incoming = "", transportError;
const pending = new Map();
function failPending(err) {
  transportError ??= err;
  for (const request of pending.values()) request.reject(transportError);
}
browser.on("error", failPending);
browser.on("exit", () => failPending(new Error("Chromium exited")));
browser.stdio[3].on("error", failPending);
browser.stdio[4].on("error", failPending);
browser.stdio[4].setEncoding("utf8");
browser.stdio[4].on("data", chunk => {
  incoming += chunk;
  for (let end; (end = incoming.indexOf("\0")) !== -1;) {
    const raw = incoming.slice(0, end);
    incoming = incoming.slice(end + 1);
    try {
      const {id, error, result} = JSON.parse(raw);
      const request = pending.get(id);
      if (error) request?.reject(new Error(error.message));
      else request?.resolve(result);
    } catch (err) { failPending(err); }
  }
});
function cdp(method, params = {}, sessionId) {
  if (transportError) return Promise.reject(transportError);
  const requestId = ++id;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => settle(reject, new Error(method + " timed out")), 5000);
    function settle(callback, value) {
      clearTimeout(timer);
      pending.delete(requestId);
      callback(value);
    }
    pending.set(requestId, {
      resolve: value => settle(resolve, value),
      reject: error => settle(reject, error),
    });
    browser.stdio[3].write(JSON.stringify({id: requestId, method, params, sessionId}) + "\0");
  });
}
try {
  const {targetInfos} = await cdp("Target.getTargets");
  const {targetId} = targetInfos.find(x => x.type === "page");
  const {sessionId} = await cdp("Target.attachToTarget", {targetId, flatten: true});
  for (const width of [1150, 390]) {
    await cdp("Page.navigate", {url: `http://127.0.0.1:${server.address().port}/fixture?width=${width}`}, sessionId);
    let verdict;
    for (let i = 0; i < 100; i++) {
      const r = await cdp("Runtime.evaluate", {expression: `location.search === "?width=${width}" ? document.querySelector("#verdict")?.textContent : null`, returnByValue: true}, sessionId);
      verdict = r.result.value;
      if (verdict && verdict !== "WAIT") break;
      await wait(50);
    }
    assert.equal(verdict, "PASS", `${width}px fixture`);
  }
  console.log("Chromium desktop and narrow-layout guide checks passed.");
} finally {
  browser.kill();
  server.closeAllConnections();
  await new Promise(r => server.close(r));
  await wait(150);
  await rm(profile, {recursive: true, force: true, maxRetries: 3});
}
