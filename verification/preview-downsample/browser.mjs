import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const moduleSource = await readFile(new URL("../../src/preview-downsample.js", import.meta.url));
const fixture = `<!doctype html>
<meta charset="utf-8">
<style>
  html, body { margin: 0; background: white; }
  main { display: flex; gap: 16px; padding: 16px; width: max-content; }
  img, canvas { display: block; width: 300px; height: 450px; }
</style>
<main id="row"><img id="img"><canvas id="raw"></canvas></main>
<script type="module">
  import { downsamplePreview, previewRasterSize } from "/src/preview-downsample.js";
  try {
    const W = 2000, H = 3000, TW = 300, TH = 450;
    const source = document.createElement("canvas");
    source.width = W; source.height = H;
    const ctx = source.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#666";
    for (let y = 0; y < H; y += 12) {
      for (let x = 0; x < W; x += 12) {
        ctx.beginPath();
        ctx.arc(x + (((y / 12) & 1) ? 9 : 3), y + 3, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const target = previewRasterSize(W, H, 0.15, 1);
    if (target.width !== TW || target.height !== TH) throw new Error("unexpected target size");
    const fixed = await downsamplePreview(source, target.width, target.height);
    fixed.id = "fixed";
    document.getElementById("row").append(fixed);
    const fallback = await downsamplePreview(source, target.width, target.height, {
      createImageBitmapImpl: undefined,
    });
    fallback.id = "fallback";
    document.getElementById("row").append(fallback);

    const raw = document.getElementById("raw");
    raw.width = W; raw.height = H;
    raw.getContext("2d").drawImage(source, 0, 0);

    const img = document.getElementById("img");
    const blob = await new Promise((resolve) => source.toBlob(resolve, "image/png"));
    img.src = URL.createObjectURL(blob);
    await img.decode();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    document.body.dataset.ready = "1";
  } catch (error) {
    document.body.dataset.error = String(error?.stack || error);
  }
</script>`;

const server = createServer((request, response) => {
  if (request.url === "/fixture") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(fixture);
  } else if (request.url === "/src/preview-downsample.js") {
    response.writeHead(200, { "Content-Type": "text/javascript" }).end(moduleSource);
  } else {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const profile = await mkdtemp(join(tmpdir(), "mt-preview-downsample-"));
const browser = spawn(process.env.CHROME_BIN || "chromium", [
  "--headless", "--disable-dev-shm-usage", "--disable-background-networking",
  ...(process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : []),
  `--user-data-dir=${profile}`, "--remote-debugging-pipe", "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });

let id = 0, incoming = "", transportError;
const pending = new Map();
function failPending(error) {
  transportError ??= error;
  for (const request of pending.values()) request.reject(transportError);
}
browser.on("error", failPending);
browser.on("exit", () => failPending(new Error("Chromium exited")));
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
    browser.stdio[3].write(JSON.stringify({ id: requestId, method, params, sessionId }) + "\0");
  });
}

try {
  const { targetInfos } = await cdp("Target.getTargets");
  const { targetId } = targetInfos.find((target) => target.type === "page");
  const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 482, deviceScaleFactor: 1, mobile: false,
  }, sessionId);
  await cdp("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/fixture` }, sessionId);

  let pageState;
  for (let attempt = 0; attempt < 150; attempt++) {
    const evaluated = await cdp("Runtime.evaluate", {
      expression: "({ready:document.body?.dataset.ready,error:document.body?.dataset.error})",
      returnByValue: true,
    }, sessionId);
    pageState = evaluated.result.value;
    if (pageState?.error) throw new Error(pageState.error);
    if (pageState?.ready === "1") break;
    await wait(30);
  }
  assert.equal(pageState?.ready, "1", "preview fixture did not become ready");

  const screenshot = await cdp("Page.captureScreenshot", { format: "png" }, sessionId);
  const comparison = await cdp("Runtime.evaluate", {
    expression: `(async () => {
      const bytes = Uint8Array.from(atob(${JSON.stringify(screenshot.data)}), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0); bitmap.close();
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const sample = (x, y) => {
        const offset = (y * canvas.width + x) * 4;
        return [data[offset], data[offset + 1], data[offset + 2]];
      };
      const meanDifference = (ax, bx) => {
        let total = 0, count = 0;
        for (let y = 4; y < 446; y += 2) for (let x = 4; x < 296; x += 2) {
          const a = sample(ax + x, 16 + y), b = sample(bx + x, 16 + y);
          total += Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
          count += 3;
        }
        return total / count;
      };
      return {
        imageVsFixed: meanDifference(16, 648),
        imageVsRawCss: meanDifference(16, 332),
        imageVsFallback: meanDifference(16, 964),
      };
    })()`,
    awaitPromise: true,
    returnByValue: true,
  }, sessionId);
  const { imageVsFixed, imageVsRawCss, imageVsFallback } = comparison.result.value;
  assert.ok(imageVsFixed <= 8,
    `downsampled preview differs from the source image by ${imageVsFixed.toFixed(2)} channel levels`);
  assert.ok(imageVsFallback <= 12,
    `area-filter fallback differs from the source image by ${imageVsFallback.toFixed(2)} channel levels`);
  assert.ok(imageVsRawCss >= imageVsFixed * 4 + 5,
    `negative control did not expose CSS-scaling moire (${imageVsRawCss.toFixed(2)} vs ${imageVsFixed.toFixed(2)})`);
  console.log(`Preview downsampling: fixed image difference ${imageVsFixed.toFixed(2)}; ` +
    `area-filter fallback ${imageVsFallback.toFixed(2)}; ` +
    `native-canvas CSS-scaling control ${imageVsRawCss.toFixed(2)}.`);
} finally {
  browser.kill();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await wait(150);
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
