// Native-size headless Chrome check for contour layout glyph clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const contentTypes = { ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8" };
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (pathname === "/favicon.ico") return res.writeHead(204).end();
    if (pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end("<!doctype html><meta charset=utf-8><body></body>");
    }
    const rel = decodeURIComponent(pathname.slice(1));
    const file = resolve(repo, rel);
    if (!file.startsWith(resolve(repo, "src") + sep) &&
        !file.startsWith(resolve(repo, "verification", "balloon-contour") + sep)) {
      return res.writeHead(404).end();
    }
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": contentTypes[extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;

const driver = spawn(process.env.CHROMEDRIVER || "chromedriver",
  ["--port=0", "--allowed-ips=127.0.0.1"], { stdio: ["ignore", "pipe", "pipe"] });
let driverLog = "", driverPort, sessionId, sessionPath;
async function driverReady() {
  return new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => rejectReady(new Error("ChromeDriver did not open a local port")), 10000);
    const read = (data) => {
      driverLog = (driverLog + data.toString()).slice(-8000);
      const match = /ChromeDriver was started successfully on port (\d+)/i.exec(driverLog);
      if (match) { clearTimeout(timer); resolveReady(Number(match[1])); }
    };
    driver.stdout.on("data", read);
    driver.stderr.on("data", read);
    driver.once("error", rejectReady);
    driver.once("exit", (code) => rejectReady(new Error(`ChromeDriver exited with ${code}`)));
  });
}
async function command(method, path, body, timeoutMs = 30000) {
  const response = await fetch(`http://127.0.0.1:${driverPort}${path}`, {
    method, headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(timeoutMs),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const { value } = await response.json();
  if (!response.ok) throw new Error(`WebDriver ${method} ${path}: ${value?.message ?? value?.error ?? response.status}`);
  return value;
}
async function run(script, args = [], timeout = 30000) {
  const result = await command("POST", sessionPath + "/execute/async", {
    script: `
      const args = arguments;
      const done = args[args.length - 1];
      Promise.resolve().then(async () => { ${script} })
        .then(v => done({ok:true, value:v}), e => done({ok:false, error:String(e?.stack || e)}));
    `, args,
  }, timeout);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

let failure = null;
try {
  driverPort = await driverReady();
  const session = await command("POST", "/session", {
    capabilities: { alwaysMatch: { browserName: "chrome", "goog:chromeOptions": {
      args: ["--headless=new", "--disable-background-networking", "--disable-component-update",
        "--disable-sync", "--no-first-run", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
    } } },
  });
  sessionId = session.sessionId;
  sessionPath = `/session/${sessionId}`;
  await command("POST", sessionPath + "/url", { url: origin + "/" });
  await new Promise((resolveWait) => setTimeout(resolveWait, 500));
  const results = await run(`
    const { defaultStyle, fontString, applyTransform } = await import('/src/regions.js');
    const { computeLayout, exportPageBlob } = await import('/src/render.js');
    const cases = [
      { name: 'wide-bubble-contour', width: 180, height: 140, preferred: 26,
        region: { x: 20, y: 30, w: 140, h: 80 },
        bubble: { x: 12, y: 12, w: 156, h: 116 },
        text: 'Tiếng Việt có dấu: gộp thử bong bóng.', expectContour: true },
      { name: 'contour-expansion', width: 220, height: 240, preferred: 24,
        region: { x: 70, y: 70, w: 88, h: 32 },
        bubble: { x: 66, y: 14, w: 91, h: 188 },
        text: 'TÊN TEN!!', expectContour: true },
    ];
    const out = [];
    for (const fixture of cases) {
      const { width, height, preferred, bubble } = fixture;
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = width; pageCanvas.height = height;
      const source = pageCanvas.getContext('2d');
      source.fillStyle = '#fff'; source.fillRect(0, 0, width, height);
      source.strokeStyle = '#c0c0c0'; source.lineWidth = 2;
      source.beginPath();
      source.ellipse(bubble.x + bubble.w / 2, bubble.y + bubble.h / 2,
        bubble.w / 2 - 3, bubble.h / 2 - 3, 0, 0, Math.PI * 2);
      source.stroke();
      const region = {
        cls: 'text_bubble', shape: 'rect', ...fixture.region, bubble,
        text: fixture.text,
        style: { ...defaultStyle(preferred), autoFit: true, color: '#111', align: 'center' },
      };
      const layout = computeLayout(region, preferred);
      const blob = await exportPageBlob(pageCanvas, [region], { preferredSize: preferred, skipErase: true });
      const bitmap = await createImageBitmap(blob);
      const output = document.createElement('canvas');
      output.width = bitmap.width; output.height = bitmap.height;
      const ctx = output.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const image = ctx.getImageData(0, 0, width, height).data;
      let minX = width, minY = height, maxX = -1, maxY = -1, ink = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        if (image[p] < 80 && image[p + 1] < 80 && image[p + 2] < 80) {
          ink++; minX = Math.min(minX, x); minY = Math.min(minY, y);
          maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
        }
      }
      const measure = document.createElement('canvas').getContext('2d');
      measure.font = fontString(region.style, layout.size);
      let widest = 0, anyTailClipped = false;
      for (const [index, line] of layout.lines.entries()) {
        const metrics = measure.measureText(line);
        widest = Math.max(widest, metrics.width);
        const allowance = layout.lineWidths ? layout.lineWidths[index] : layout.frame.w - 4;
        anyTailClipped ||= (metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight) > allowance + 1;
      }
      out.push({ name: fixture.name, expectContour: fixture.expectContour,
        native: [bitmap.width, bitmap.height], expected: [width, height],
        size: layout.size, lines: layout.lines, lineWidths: layout.lineWidths, frame: layout.frame,
        ink, bounds: [minX, minY, maxX, maxY], widest,
        transformed: applyTransform(region.text, region.style.textTransform),
        anyTailClipped });
    }
    return out;
  `, [], 60000);
  for (const result of results) {
    assert.deepEqual(result.native, result.expected, `${result.name} keeps native page dimensions`);
    assert.ok(result.ink > 100, `${result.name} contains the rendered dialogue`);
    assert.ok(result.frame, `${result.name} uses an expanded bubble frame`);
    assert.equal(Array.isArray(result.lineWidths), result.expectContour,
      `${result.name} keeps the expanded curved contour`);
    assert.ok(result.bounds[0] > result.frame.x && result.bounds[1] > result.frame.y &&
      result.bounds[2] < result.frame.x + result.frame.w &&
      result.bounds[3] < result.frame.y + result.frame.h,
      `${result.name}: no dark glyph pixel touches the clipping frame boundary`);
    assert.equal(result.anyTailClipped, false,
      `${result.name}: measured actual glyph bounds fit their line allowance`);
  }
  console.log(`PASS: ${results.map((result) => `${result.name}: native ${result.native[0]}x${result.native[1]} ` +
    `export, frame ${result.frame.w}x${result.frame.h}, ${result.lines.length} lines, ${result.size}px, ` +
    `ink bounds ${result.bounds.join(",")}`).join("; ")}.`);
} catch (error) {
  failure = error;
  if (driverLog) console.error(driverLog.slice(-2000));
} finally {
  if (sessionId) { try { await command("DELETE", `/session/${sessionId}`, undefined, 5000); } catch { /* exiting */ } }
  if (!driver.killed) driver.kill();
  server.closeAllConnections();
  server.close();
}
if (failure) throw failure;
