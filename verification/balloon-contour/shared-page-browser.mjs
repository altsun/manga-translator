globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
// Isolated native Chrome witness without a driver installation. No real manga.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

const chrome = process.env.CHROME_BINARY;
if (!chrome) throw new Error("Set CHROME_BINARY to a previously available Chrome executable");
const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const fixture = `
(async () => {
  const { defaultStyle, pageTranslationPlacement, regionSize, regionAngleDeg } = await import('/src/regions.js');
  const { computeLayout, layoutFrameRegion, exportPageBlob } = await import('/src/render.js');
  const { keepOriginalEnabled } = await import('/src/page-policy.js');
  const main = await (await fetch('/src/main.js')).text();
  const part = (start, end) => main.slice(main.indexOf(start), main.indexOf(end, main.indexOf(start)));
  const makePreview = new Function(
    part('function makePreview(', 'function regionSvg(') + '\\nreturn makePreview;')();
  const preview = new Function('keepOriginalEnabled', 'globalTextStyle', 'computeLayout', 'layoutFrameRegion',
    'pageTranslationPlacement', 'regionSize', 'regionAngleDeg', 'makePreview',
    part('function translatedPreview(', 'function refreshSinglePanePreview(') + '\\nreturn translatedPreview;')(
      keepOriginalEnabled, () => ({size:24}), computeLayout, layoutFrameRegion,
      pageTranslationPlacement, regionSize, regionAngleDeg, makePreview);
  const a = { id:'a',cls:'text_bubble',shape:'rect',x:1251,y:106,w:88,h:32,
    bubble:{x:1247,y:28,w:91,h:188},text:'TÊN TEN!!',
    style:{...defaultStyle(24),autoFit:true,color:'#e00000'} };
  const b = {...a,id:'b',y:146,text:'TÊN TIN!!',style:{...a.style,color:'#0000e0'}};
  const far = {...b,x:b.x-300,bubble:{...b.bubble,x:b.bubble.x-300}};
  const output = [];
  for (const [name,regions] of [['shared',[a,b]],['disjoint',[a,far]]]) {
    const before = JSON.stringify(regions);
    const page={width:1600,height:400,regions};
    const source=document.createElement('canvas');source.width=page.width;source.height=page.height;
    source.getContext('2d').fillStyle='#fff';source.getContext('2d').fillRect(0,0,page.width,page.height);
    const layouts=regions.map(r=>computeLayout(r,24,page));
    const nodes=regions.map(r=>preview(r,1,page));
    nodes.forEach(n=>document.body.appendChild(n));
    const previews=nodes.map(n=>({x:parseFloat(n.style.left),y:parseFloat(n.style.top),
      w:parseFloat(n.style.width),h:parseFloat(n.style.height),clipped:n.style.overflow==='hidden'}));
    const blob=await exportPageBlob(source,regions,{preferredSize:24,skipErase:true});
    const bitmap=await createImageBitmap(blob);
    const result=document.createElement('canvas');result.width=bitmap.width;result.height=bitmap.height;
    const ctx=result.getContext('2d');ctx.drawImage(bitmap,0,0);
    const pixels=ctx.getImageData(0,0,result.width,result.height).data;
    const ink=[{n:0,minX:1600,minY:400,maxX:-1,maxY:-1},{n:0,minX:1600,minY:400,maxX:-1,maxY:-1}];
    for(let y=0;y<400;y++) for(let x=0;x<1600;x++){
      const i=(y*1600+x)*4;const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      const k=r>120&&g<100&&b<100?0:b>120&&r<100&&g<100?1:-1;
      if(k<0)continue;const z=ink[k];z.n++;z.minX=Math.min(z.minX,x);z.minY=Math.min(z.minY,y);
      z.maxX=Math.max(z.maxX,x);z.maxY=Math.max(z.maxY,y);
    }
    output.push({name,frames:layouts.map(l=>l.frame??null),previews,ink,native:[bitmap.width,bitmap.height],
      unchanged:before===JSON.stringify(regions)});
    nodes.forEach(n=>n.remove());
  }
  await fetch('/receipt',{method:'POST',body:JSON.stringify({ok:true,output})});
})().catch(e=>fetch('/receipt',{method:'POST',body:JSON.stringify({ok:false,error:String(e)})}));
`;
let resolveReceipt;
const received = new Promise(resolve => { resolveReceipt = resolve; });
let delivered = false;
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    if (path === "/receipt" && req.method === "POST" && !delivered) {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 65536) return res.writeHead(413).end();
      }
      delivered = true;
      resolveReceipt(JSON.parse(body));
      return res.writeHead(204).end();
    }
    if (path === "/") return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      .end('<!doctype html><meta charset=utf-8><pre id="receipt">pending</pre><script type="module" src="/fixture.mjs"></script>');
    if (path === "/fixture.mjs") return res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" }).end(fixture);
    const file = resolve(repo, decodeURIComponent(path.slice(1)));
    if (!file.startsWith(resolve(repo, "src") + sep) || !file.endsWith(".js"))
      return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
    res.end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
const profile = await mkdtemp(join(tmpdir(), "mt-shared-balloon-"));
let browser;
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}/`;
  browser = spawn(chrome, ["--headless=new",
    "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", `--user-data-dir=${profile}`, origin],
  { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let stderr = "";
  browser.stdout.resume();
  browser.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-3000); });
  let timer;
  const receipt = await Promise.race([
    received,
    once(browser, "exit").then(([code]) => { throw new Error(`Chrome exited before receipt: ${code} ${stderr}`); }),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Native receipt timeout: ${stderr}`)), 45000); }),
  ]).finally(() => clearTimeout(timer));
  assert.equal(receipt.ok, true, JSON.stringify(receipt));
  const [shared, disjoint] = receipt.output;
  assert.deepEqual(shared.frames, [null, null]);
  assert.deepEqual(shared.previews, [
    { x: 1251, y: 106, w: 88, h: 32, clipped: true },
    { x: 1251, y: 146, w: 88, h: 32, clipped: true },
  ]);
  assert.ok(disjoint.frames.every(Boolean), "separate balloons retain expansion");
  for (const row of receipt.output) {
    assert.deepEqual(row.native, [1600, 400]);
    assert.equal(row.unchanged, true);
    for (const [i, ink] of row.ink.entries()) {
      const p = row.previews[i];
      assert.ok(p.clipped && ink.n > 10, "each translation has its own visible ink");
      assert.ok(ink.minX >= p.x && ink.minY >= p.y && ink.maxX < p.x + p.w &&
        ink.maxY < p.y + p.h, "native PNG ink stays inside its distinct DOM preview clip");
    }
  }
  console.log(JSON.stringify(receipt));
} finally {
  if (browser && browser.exitCode === null) {
    browser.kill();
    await Promise.race([once(browser, "exit"), new Promise(resolve => setTimeout(resolve, 2000))]);
  }
  server.closeAllConnections();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
