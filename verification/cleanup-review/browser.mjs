// End-to-end cleanup review smoke in an installed headless Chrome/ChromeDriver.
// Only loopback assets are served; external hosts are mapped to NOTFOUND.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

const server = createServer(async (req, res) => {
  try {
    if (req.method !== "GET") return res.writeHead(405).end();
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (pathname === "/favicon.ico") return res.writeHead(204).end();
    const rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
    const file = resolve(repo, rel);
    if (file !== resolve(repo, "index.html") &&
        !file.startsWith(resolve(repo, "src") + sep) &&
        !file.startsWith(resolve(repo, "verification", "cleanup-review") + sep)) {
      return res.writeHead(404).end();
    }
    let body = await readFile(file);
    if (rel === "index.html") {
      body = Buffer.from(String(body)
        .replace(/<link[^>]*fonts\.googleapis\.com[\s\S]*?>/g, "")
        .replace(/<script[^>]*cdn\.jsdelivr\.net[^>]*><\/script>/g, ""), "utf8");
    }
    res.writeHead(200, {
      "Content-Type": contentTypes[extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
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
let driverLog = "";
let driverPort;
let sessionId;
async function driverReady() {
  return new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => rejectReady(new Error("ChromeDriver did not open a local port")), 10000);
    const read = (data) => {
      driverLog = (driverLog + data.toString()).slice(-16000);
      const match = /ChromeDriver was started successfully on port (\d+)/i.exec(driverLog);
      if (match) {
        clearTimeout(timer);
        resolveReady(Number(match[1]));
      }
    };
    driver.stdout.on("data", read);
    driver.stderr.on("data", read);
    driver.once("error", rejectReady);
    driver.once("exit", (code) => rejectReady(new Error(`ChromeDriver exited with ${code}`)));
  });
}
async function command(method, path, body, timeoutMs = 30000) {
  const response = await fetch(`http://127.0.0.1:${driverPort}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const { value } = await response.json();
  if (!response.ok) {
    throw new Error(`WebDriver ${method} ${path}: ${value?.message ?? value?.error ?? response.status}`);
  }
  return value;
}
let sessionPath;
async function run(script, args = [], timeout = 30000) {
  const result = await command("POST", sessionPath + "/execute/async", {
    script: `
      const args = arguments;
      const done = args[args.length - 1];
      Promise.resolve().then(async () => {
        ${script}
      }).then(v => done({ok:true, value:v}), e => done({ok:false, error:String(e?.stack || e)}));
    `,
    args,
  }, timeout);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

let failure = null;
try {
  driverPort = await driverReady();
  const session = await command("POST", "/session", {
    capabilities: { alwaysMatch: { browserName: "chrome",
      "goog:loggingPrefs": { browser: "ALL" }, "goog:chromeOptions": {
      args: [
        "--headless=new", "--disable-background-networking", "--disable-component-update",
        "--disable-sync", "--no-first-run", "--disable-dev-shm-usage",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      ],
    } } },
  });
  sessionId = session.sessionId;
  sessionPath = `/session/${sessionId}`;
  await command("POST", sessionPath + "/timeouts", { script: 60000, pageLoad: 15000 });
  await command("POST", sessionPath + "/url", { url: origin + "/" });
  await new Promise((resolveWait) => setTimeout(resolveWait, 1200));

  await run(`
    const { makeProject, makeChapter } = await import('/src/workspace-model.js');
    const { makeRegion } = await import('/src/regions.js');
    const { persistProject, setLastProjectId } = await import('/src/workspace.js');
    const width = 180, height = 64;
    const source = document.createElement('canvas'); source.width = width; source.height = height;
    const ctx = source.getContext('2d');
    ctx.fillStyle = 'rgb(250,250,250)'; ctx.fillRect(0,0,width,height);
    ctx.strokeStyle = 'rgb(12,12,12)'; ctx.fillStyle = 'rgb(12,12,12)';
    const regions = [];
    for (let i = 0; i < 3; i++) {
      const x0 = i * 60;
      ctx.fillRect(x0, 0, 2, height);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0 + 8, 5); ctx.lineTo(x0 + 53, 42);
      ctx.moveTo(x0 + 53, 5); ctx.lineTo(x0 + 8, 42);
      ctx.stroke();
      const region = makeRegion({ cls: 'text_free', box: { x: x0 + 6, y: 6, w: 48, h: 36 } });
      region.source = '原文 ' + (i + 1);
      region.text = 'Bản dịch ' + (i + 1);
      regions.push(region);
    }
    const blob = await new Promise((resolveBlob) => source.toBlob(resolveBlob, 'image/png'));
    const page = { id: 'p-review', name: 'review.png', width, height, mime: 'image/png',
      imageBlob: blob, cleanBlob: null, sourceUrl: null, brushMask: null, keepOriginal: false,
      thumb: source.toDataURL('image/png'), regions };
    const chapter = makeChapter({ id: 'c1', kind: 'manual', number: 1, title: 'Chương 1' });
    chapter.pages = [page]; chapter.activePageId = page.id;
    const project = makeProject({ id: 'review-smoke', name: 'Review smoke', chapters: [chapter] });
    await persistProject(project);
    await setLastProjectId(project.id);
    return { id: project.id };
  `);
  await command("POST", sessionPath + "/refresh", {});
  await new Promise((resolveWait) => setTimeout(resolveWait, 1500));
  const boot = await run(`
    for (let i = 0; i < 100; i++) {
      const img = document.getElementById('pageImg');
      if (img && img.naturalWidth === 180) return { width: img.naturalWidth, status: document.getElementById('status').textContent };
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('page did not boot: ' + document.body.innerText.slice(0, 300));
  `);
  assert.equal(boot.width, 180);
  await run(`
    const button = document.getElementById('btnInpaint');
    button.focus(); button.click(); return true;
  `);
  const review = await run(`
    const expectedDims = [[[69, 57], [69, 57], [69, 57]],
      [[78, 57], [78, 57], [78, 57]], [[69, 57], [69, 57], [69, 57]]];
    const samples = [[30, 23], [39, 23], [39, 23]];
    for (let i = 0; i < 150; i++) {
      const modal = document.getElementById('cleanupReviewModal');
      const cards = [...document.querySelectorAll('.cleanup-review-card')];
      const status = document.getElementById('status').textContent;
      if (modal && !modal.classList.contains('hidden') && cards.length === 3) {
        const canvases = cards.map(card => [...card.querySelectorAll('canvas')]);
        const painted = canvases.every((set, cardIndex) => set.length === 3 &&
          set.every((canvas, canvasIndex) =>
            canvas.width === expectedDims[cardIndex][canvasIndex][0] &&
            canvas.height === expectedDims[cardIndex][canvasIndex][1]));
        if (painted) {
          const pixels = canvases.map((set, cardIndex) => set.map((canvas) =>
            [...canvas.getContext('2d').getImageData(samples[cardIndex][0], samples[cardIndex][1], 1, 1).data]));
          const contentOK = pixels.every(([original, mask, result]) =>
            original[0] < 60 && result[0] > 200 &&
            (mask[0] !== original[0] || mask[1] !== original[1] || mask[2] !== original[2]));
          if (contentOK) {
            return { cards: cards.length, status, pixels,
              focusInside: Boolean(document.activeElement?.closest('#cleanupReviewModal')),
              modalStatus: document.getElementById('cleanupReviewStatus').textContent,
              buttons: cards.map(c => [...c.querySelectorAll('button')].map(b => [b.textContent, b.disabled])),
              canvases: canvases.map(set => set.map(canvas => [canvas.width, canvas.height])) };
          }
        }
      }
      if (/Lỗi/.test(status)) throw new Error(status);
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('review modal did not open: ' + document.getElementById('status').textContent);
  `, [], 40000);
  assert.equal(review.cards, 3, "three uncertain regions reached review");
  assert.match(review.status, /3 vùng cần duyệt nền/);
  assert.equal(review.focusInside, true, "focus moved into the review dialog");
  assert.ok(review.buttons.every((buttons) =>
    buttons.length === 3 && buttons.every(([, disabled]) => !disabled)));
  assert.deepEqual(review.canvases, [
    [[69, 57], [69, 57], [69, 57]],
    [[78, 57], [78, 57], [78, 57]],
    [[69, 57], [69, 57], [69, 57]],
  ]);
  assert.ok(review.pixels.every(([original, mask, result]) =>
    original[0] < 60 && result[0] > 200 &&
    (mask[0] !== original[0] || mask[1] !== original[1] || mask[2] !== original[2])));
  console.log("PASS: review modal rendered original, mask and result canvases for 3 fallback regions");
  const renderPolicy = await run(`
    const { loadProjectById } = await import('/src/workspace.js');
    const { renderPage } = await import('/src/render.js');
    let page;
    for (let i = 0; i < 50; i++) {
      page = (await loadProjectById('review-smoke'))?.chapters?.[0]?.pages?.[0];
      if (page?.cleanBlob && page.regions[0]?.cleanupReview?.applied) break;
      await new Promise(r => setTimeout(r, 100));
    }
    if (!page?.cleanBlob) throw new Error('pending cleanup state was not persisted');
    const image = await createImageBitmap(page.imageBlob);
    const probe = (decision) => {
      const region = { ...page.regions[0], text: 'x', cleanupReview: decision };
      const canvas = renderPage(image, [region]);
      return canvas.getContext('2d').getImageData(3, 3, 54, 42).data;
    };
    const originalCanvas = document.createElement('canvas');
    originalCanvas.width = 60; originalCanvas.height = 64;
    originalCanvas.getContext('2d').drawImage(image, 0, 0);
    const original = originalCanvas.getContext('2d').getImageData(3, 3, 54, 42).data;
    const kept = probe({ status: 'kept' });
    const withheld = probe({ status: 'pending', applied: false });
    const defaultErase = probe(undefined);
    for (let y = 3; y < 45; y++) for (let x = 3; x < 57; x++) {
      const i = ((y - 3) * 54 + (x - 3)) * 4;
      if (original[i] < 60 && kept[i] < 60 && withheld[i] < 60 && defaultErase[i] > 200) {
        return { x, y, original: original[i], kept: kept[i], withheld: withheld[i], defaultErase: defaultErase[i] };
      }
    }
    throw new Error('no distinct pixel proved render-time erasure policy');
  `);
  assert.ok(renderPolicy.original < 60 && renderPolicy.kept < 60,
    "a kept region stays original without a clean raster");
  assert.ok(renderPolicy.withheld < 60,
    "an unapplied pending proposal does not erase on its own");
  assert.ok(renderPolicy.defaultErase > 200,
    "the same region would erase without a review decision");
  console.log("PASS: kept and unapplied review decisions disable render-time erasure");

  const kept = await run(`
    const before = document.querySelectorAll('.cleanup-review-card').length;
    document.querySelector('.cleanup-review-card button[data-cleanup-action="keep"]').click();
    for (let i = 0; i < 100; i++) {
      const count = document.querySelectorAll('.cleanup-review-card').length;
      if (count === before - 1) return { count, status: document.getElementById('status').textContent };
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('keep did not resolve');
  `);
  assert.equal(kept.count, 2);
  const storedAfterKeep = await run(`
    const { loadProjectById } = await import('/src/workspace.js');
    for (let i = 0; i < 50; i++) {
      const project = await loadProjectById('review-smoke');
      const page = project?.chapters?.[0]?.pages?.[0];
      if (page?.regions?.[0]?.cleanupReview?.status === 'kept' && page.cleanBlob) {
        const bitmap = await createImageBitmap(page.cleanBlob);
        const c = document.createElement('canvas'); c.width = bitmap.width; c.height = bitmap.height;
        const ctx = c.getContext('2d'); ctx.drawImage(bitmap, 0, 0);
        const read = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
        return { states: page.regions.map(r => r.cleanupReview?.status),
          keptPixel: read(30, 23), pendingPixel: read(90, 23) };
      }
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('keep decision was not persisted');
  `);
  assert.deepEqual(storedAfterKeep.states, ["kept", "pending", "pending"]);
  assert.ok(storedAfterKeep.keptPixel[0] < 60, "keep restored original artwork inside its mask");
  assert.ok(storedAfterKeep.pendingPixel[0] > 200, "unrelated pending region kept its cleanup result");
  console.log("PASS: keep-original restored only its mask and persisted the decision");

  const accepted = await run(`
    document.querySelector('.cleanup-review-card button[data-cleanup-action="accept"]').click();
    for (let i = 0; i < 80; i++) {
      const count = document.querySelectorAll('.cleanup-review-card').length;
      if (count === 1) return { count };
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('accept did not resolve');
  `);
  assert.equal(accepted.count, 1);
  const retried = await run(`
    document.querySelector('.cleanup-review-card button[data-cleanup-action="retry"]').click();
    for (let i = 0; i < 150; i++) {
      const status = document.getElementById('cleanupReviewStatus').textContent;
      const buttons = [...document.querySelectorAll('.cleanup-review-card button')];
      if (status.includes('Đã thử lại') && buttons.length === 3 && buttons.every(b => !b.disabled)) {
        return { status, count: document.querySelectorAll('.cleanup-review-card').length };
      }
      if (status.includes('Không thử lại được')) throw new Error(status);
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('retry did not resolve: ' + document.getElementById('cleanupReviewStatus').textContent);
  `, [], 40000);
  assert.equal(retried.count, 1);
  const final = await run(`
    const { loadProjectById } = await import('/src/workspace.js');
    for (let i = 0; i < 50; i++) {
      const project = await loadProjectById('review-smoke');
      const page = project?.chapters?.[0]?.pages?.[0];
      if (page?.regions?.[1]?.cleanupReview?.status === 'accepted' &&
          page?.regions?.[2]?.cleanupReview?.status === 'pending') {
        return { states: page.regions.map(r => r.cleanupReview?.status),
          reason: page.regions[2].cleanupReview.reason,
          hasShape: Boolean(page.regions[2].cleanupReview.shape),
          reviewButton: document.getElementById('btnCleanupReview').textContent };
      }
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('review decisions were not persisted');
  `);
  assert.deepEqual(final.states, ["kept", "accepted", "pending"]);
  assert.equal(final.reason, "fallback-mask");
  assert.equal(final.hasShape, true);
  console.log("PASS: accept and retry-on-copy persisted the expected review state");
  const closed = await run(`
    document.getElementById('cleanupReviewDone').click();
    const modal = document.getElementById('cleanupReviewModal');
    return { hidden: modal.classList.contains('hidden'), active: document.activeElement?.id };
  `);
  assert.equal(closed.hidden, true);
  assert.equal(closed.active, "btnInpaint", "closing review restored focus to its trigger");

  await run(`
    const { makeProject, makeChapter } = await import('/src/workspace-model.js');
    const { makeRegion } = await import('/src/regions.js');
    const { persistProject, setLastProjectId } = await import('/src/workspace.js');
    const width = 60, height = 64;
    const source = document.createElement('canvas'); source.width = width; source.height = height;
    const ctx = source.getContext('2d');
    ctx.fillStyle = 'rgb(250,250,250)'; ctx.fillRect(0,0,width,height);
    ctx.strokeStyle = 'rgb(12,12,12)'; ctx.fillStyle = 'rgb(12,12,12)';
    ctx.fillRect(0, 0, 2, height);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(8, 5); ctx.lineTo(53, 42);
    ctx.moveTo(53, 5); ctx.lineTo(8, 42);
    ctx.stroke();
    const clean = document.createElement('canvas'); clean.width = width; clean.height = height;
    const cleanCtx = clean.getContext('2d'); cleanCtx.drawImage(source, 0, 0);
    cleanCtx.fillStyle = 'rgb(250,250,250)'; cleanCtx.fillRect(3, 3, 54, 42);
    const shape = { kind: 'rect', x: 3, y: 3, w: 54, h: 42, rot: 0 };
    const region = makeRegion({ cls: 'text_free', box: { x: 6, y: 6, w: 48, h: 36 } });
    region.source = '手編集'; region.text = 'Sửa tay';
    region.cleanupReview = { status: 'pending', reason: 'fallback-mask', shape };
    const sourceBlob = await new Promise(r => source.toBlob(r, 'image/png'));
    const cleanBlob = await new Promise(r => clean.toBlob(r, 'image/png'));
    const page = { id: 'p-manual', name: 'manual.png', width, height, mime: 'image/png',
      imageBlob: sourceBlob, cleanBlob, sourceUrl: null, brushMask: null, keepOriginal: false,
      cleanManualStrokes: [{ size: 4, pts: [[30, 23]], protectBlur: true }],
      thumb: source.toDataURL('image/png'), regions: [region] };
    const chapter = makeChapter({ id: 'c2', kind: 'manual', number: 1, title: 'Chương 1' });
    chapter.pages = [page]; chapter.activePageId = page.id;
    const project = makeProject({ id: 'review-manual', name: 'Review manual', chapters: [chapter] });
    await persistProject(project);
    await setLastProjectId(project.id);
    return true;
  `);
  await command("POST", sessionPath + "/refresh", {});
  await new Promise((resolveWait) => setTimeout(resolveWait, 1500));
  const manual = await run(`
    for (let i = 0; i < 100; i++) {
      if (document.getElementById('pageImg')?.naturalWidth === 60) break;
      await new Promise(r => setTimeout(r, 100));
    }
    const open = document.getElementById('btnCleanupReview');
    if (!open || open.classList.contains('hidden')) throw new Error('pending review entry is hidden');
    open.click();
    for (let i = 0; i < 80; i++) {
      const card = document.querySelector('.cleanup-review-card');
      if (card) {
        card.querySelector('button[data-cleanup-action="keep"]').click();
        for (let j = 0; j < 100; j++) {
          if (document.getElementById('cleanupReviewStatus').textContent.includes('Đã giữ ảnh gốc')) {
            const { loadProjectById } = await import('/src/workspace.js');
            for (let k = 0; k < 50; k++) {
              const project = await loadProjectById('review-manual');
              const page = project?.chapters?.[0]?.pages?.[0];
              if (page?.regions?.[0]?.cleanupReview?.status === 'kept' && page.cleanBlob) {
                const bitmap = await createImageBitmap(page.cleanBlob);
                const c = document.createElement('canvas'); c.width = bitmap.width; c.height = bitmap.height;
                const ctx = c.getContext('2d'); ctx.drawImage(bitmap, 0, 0);
                const read = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
                const originalBitmap = await createImageBitmap(page.imageBlob);
                const oc = document.createElement('canvas'); oc.width = 60; oc.height = 64;
                const octx = oc.getContext('2d'); octx.drawImage(originalBitmap, 0, 0);
                const readOriginal = (x, y) => [...octx.getImageData(x, y, 1, 1).data];
                let restoredPixel = null;
                scan: for (let y = 3; y < 45; y++) for (let x = 3; x < 57; x++) {
                  if (readOriginal(x, y)[0] < 60 && read(x, y)[0] < 60) {
                    restoredPixel = read(x, y); break scan;
                  }
                }
                return { protectedPixel: read(30, 23), fringePixel: read(32, 21),
                  restoredPixel,
                  protection: page.cleanManualStrokes };
              }
              await new Promise(r => setTimeout(r, 100));
            }
            throw new Error('manual-protected keep was not persisted');
          }
          await new Promise(r => setTimeout(r, 100));
        }
        throw new Error('keep did not finish');
      }
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error('manual review card did not render');
  `, [], 50000);
  assert.ok(manual.protectedPixel[0] > 200, "manual hand edit inside the mask stayed protected");
  assert.ok(manual.fringePixel[0] > 200, "the blurred brush-inpaint fringe stayed protected");
  assert.ok(manual.restoredPixel, "some original artwork inside the mask was restored");
  assert.ok(manual.restoredPixel[0] < 60, "unprotected artwork inside the mask was restored");
  assert.equal(manual.protection.length, 1);
  console.log("PASS: keep-original preserved the recorded manual stroke while restoring other pixels");
} catch (error) {
  failure = error;
  try {
    if (sessionPath) {
      const logs = await command("GET", sessionPath + "/log");
      for (const entry of logs.slice(-20)) console.error(entry.level, entry.message);
    }
  } catch { /* diagnostics only */ }
  if (driverLog) console.error(driverLog.slice(-3000));
} finally {
  if (sessionId) {
    try { await command("DELETE", `/session/${sessionId}`, undefined, 5000); } catch { /* driver is exiting */ }
  }
  if (!driver.killed) driver.kill();
  server.closeAllConnections();
  server.close();
}
if (failure) throw failure;
