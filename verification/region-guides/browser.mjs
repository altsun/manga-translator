import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const mount = new URL("../../", import.meta.url);
const zipAsset = process.env.MT_JSZIP_PATH ? await readFile(process.env.MT_JSZIP_PATH) : null;
if (process.argv.includes("--smoke") && !zipAsset) throw new Error("Set MT_JSZIP_PATH to an offline JSZip browser bundle for PNG/ZIP smoke checks.");
const zipScript = zipAsset ? '<script src="/fixture-jszip.js"></script>' : "";
const fixture = `<body><output id="verdict">WAIT</output>${zipScript}<script type="module">
import {
  makeProject, migrateLegacyProject, createReaderProject, createOrAppendReaderChapter, fillReaderPage, switchChapter,
} from "/src/workspace-model.js";
import { restoreWorkspace as restore, persistProject as persist, exportWorkspaceProject } from "/src/workspace.js";
import { exportProject, importProject } from "/src/project.js";
import { makeRegion, buildRegions } from "/src/regions.js";
import { splitImageTextDetectionRows } from "/src/detection-rows.js";
import { renderPage } from "/src/render.js";
const check = (ok, description) => { if (!ok) throw new Error(description); };
const until = async (f) => {
  for (let i = 0; i < 100; i++) {
    if (await f()) return;
    await new Promise(r => setTimeout(r, 35));
  }
  throw new Error("Timed out waiting for editor: " + String(f).slice(0, 160));
};
try {
  localStorage.removeItem("mt-showRegionLabels");
  check(!${Boolean(zipAsset)} || globalThis.JSZip, "offline JSZip did not load");
  const state = makeProject();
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
  await persist(state);
  const frame = document.createElement("iframe");
  frame.width = new URLSearchParams(location.search).get("width") || 1150;
  frame.height = 720;
  frame.src = "/index.html";
  document.body.append(frame);
  const get = (q) => frame.contentDocument?.querySelector(q);
  const loaded = () => get("#resultRegions .box") && get("#resultCanvas")?.width > 0;
  const reload = async () => {
    const prior = frame.contentDocument;
    frame.contentWindow.location.reload();
    await until(() => frame.contentDocument !== prior && loaded());
  };
  const status = () => get("#status")?.title ?? "";
  const save = async () => {
    get("#btnSave").click();
    await until(() => status() === "Đã lưu vào trình duyệt.");
  };
  await until(loaded);
  {
    const canvas = get("#resultCanvas");
    const fitWidth = parseFloat(canvas.style.width);
    const ratio = Math.min(1, (fitWidth / 320) * frame.contentWindow.devicePixelRatio);
    check(canvas.width === Math.max(1, Math.round(320 * ratio)) &&
      canvas.height === Math.max(1, Math.round(400 * ratio)),
    "compare preview uses high-quality display-resolution backing size");
  }
  const compareGeometry = () => {
    const a = get("#overlay .box");
    const b = get("#resultRegions .box");
    for (const f of ["left", "top", "width", "height", "transform"])
      check(a.style[f] === b.style[f], "rectangle " + f);
    check(get("#overlay polygon").getAttribute("points") === get("#resultRegions polygon").getAttribute("points"), "quad points");
    check(frame.contentWindow.getComputedStyle(b).pointerEvents === "auto", "translation guides accept pointers");
  };
  // Exercise real commands and DOM geometry, independent of the finite CSS model.
  {
    const rect = q => get(q).getBoundingClientRect();
    const fits = (child, parent) => child.left >= parent.left - 1 && child.right <= parent.right + 1 &&
      child.top >= parent.top - 1 && child.bottom <= parent.bottom + 1;
    const checkRows = () => {
      for (const selector of [".chapterbar", ".zoombar"]) {
        const bar = get(selector);
        check(bar.scrollWidth <= bar.clientWidth + 1, selector + " has no clipped horizontal controls");
        for (const el of bar.querySelectorAll("button, select, label")) {
          check(fits(el.getBoundingClientRect(), rect(selector)), selector + " control stays inside row");
        }
      }
      const zoom = rect(".zoombar .zone.center");
      const bar = rect(".zoombar");
      check(Math.abs(zoom.left + zoom.right - bar.left - bar.right) < 2, "zoom group is centered");
      check(fits(rect(".cb-panel"), rect("#panes")), "dock fits within panes");
      check(rect("#btnDetect").width >= 30 && rect("#btnDetect").height >= 30, "tools do not shrink");
    };
    checkRows();
    const originalHeight = rect("#panes").height;
    get("#btnBrush").click();
    const brush = rect("#brushBar");
    check(brush.height > 0 && brush.top >= rect("#panes").bottom - 1 &&
      brush.bottom <= rect(".zoombar").top + 1, "brush owns a separate row");
    checkRows();
    check(rect("#stage").height <= rect("#stageScroll").height + 1, "fit remains in the pane");
    check(rect("#stage").height === rect("#resultStage").height, "compare stages remain synchronized");
    get("#brushDone").click();
    check(Math.abs(rect("#panes").height - originalHeight) <= 1, "leaving brush restores workspace");
  }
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
  {
    get("#btnBrush").click();
    const regions = get("#resultRegions");
    check(regions.classList.contains("brushing"), "translated pane enters brush mode");
    const stageRect = get("#resultStage").getBoundingClientRect();
    const scale = parseFloat(get("#resultStage").style.width) / 320;
    const startX = Math.round(stageRect.left + 30);
    const startY = Math.round(stageRect.top + 65);
    const endX = startX + Math.round(24 * scale);
    const endY = startY + Math.round(14 * scale);
    pointer(regions, "pointerdown", startX, startY);
    pointer(win, "pointermove", endX, endY);
    pointer(win, "pointerup", endX, endY);
    const hasPaint = id => {
      const c = get(id);
      const pixels = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) return true;
      return false;
    };
    check(hasPaint("#brushLayer"), "original pane mirrors a stroke painted on the translation");
    check(hasPaint("#resultBrushLayer"), "translated pane displays its brush stroke");
    get("#btnSave").click();
    let brushed;
    await until(async () => {
      brushed = (await restore())?.pages.find(page => page.id === "synthetic")?.brushMask?.strokes?.[0];
      return !!brushed;
    });
    check(brushed.pts.length === 2 &&
      brushed.pts[0][0] === Math.round((startX - stageRect.left) / scale) &&
      brushed.pts[0][1] === Math.round((startY - stageRect.top) / scale) &&
      brushed.pts[1][0] === Math.round((endX - stageRect.left) / scale) &&
      brushed.pts[1][1] === Math.round((endY - stageRect.top) / scale),
    "translated-pane pointer uses original page coordinates");
    get("#brushClear").click();
    get("#btnSave").click();
    await until(async () => !(await restore())?.pages.find(page => page.id === "synthetic")?.brushMask);
    get("#brushDone").click();
  }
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
  // V2 also persists display settings. Save with both panes and guides visible.
  get("#showBoxes").click();
  get("#compareToggle").click();
  await save();
  const saved = findAnchors(await restore());
  check(saved.every((p,i) => samePosition(p,expectedAnchors[i])), "both anchors saved in workspace");
  await reload();
  check(get("#showRegionLabels").checked && get("#overlay .tag"), "persist opt-in");
  check(measureAnchors().every((p,i) => samePosition(p,saved[i])),
    "saved and reloaded rectangle and polygon anchors match");
  check(right().style.left !== left().style.left, "independent rectangle survives reload");
  check(qRight().getAttribute("points") !== qLeft().getAttribute("points"), "independent polygon survives reload");
  if (globalThis.JSZip) {
    const props = await restore();
    const [rectRegion, quadRegion] = props.pages[0].regions;
    // This corner is pure white until the editor applies the synthetic text edit.
    rectRegion.text = "";
    rectRegion.rot = 30;
    quadRegion.rot = -25;
    rectRegion.translationPosition = {x:-900,y:4};
    quadRegion.translationPosition = {x:410,y:490};
    // Legacy v1 archives can legally carry a differently sized cleaned image.
    const clean = document.createElement("canvas");
    clean.width = 157; clean.height = 181;
    const cleanCtx = clean.getContext("2d");
    cleanCtx.fillStyle = "#fff"; cleanCtx.fillRect(0, 0, 157, 181);
    cleanCtx.fillStyle = "#1c6fab"; cleanCtx.fillRect(66, 70, 24, 22);
    props.pages[0].cleanBlob = await new Promise(resolve => clean.toBlob(resolve));
    const kept = makeRegion({ cls: "manual", box: { x: 150, y: 165, w: 20, h: 16 }, text: "Do not draw" });
    kept.style.keep = true;
    props.pages[0].regions.push(kept);
    const safe = await importProject(await exportProject(props));
    const decodedClean = await createImageBitmap(safe.pages[0].cleanBlob);
    check(decodedClean.width===157 && decodedClean.height===181, "archive retains original cleaned raster");
    decodedClean.close();
    const [importedRect, importedQuad] = safe.pages[0].regions;
    check(importedRect.translationPosition.x === -900 && importedQuad.translationPosition.y === 490,
      "archive persists requested anchor");
    check(importedRect.x === rectRegion.x && JSON.stringify(importedQuad.quad) === JSON.stringify(quadRegion.quad),
      "archive keeps OCR geometry");
    // Feed a real v2 backup containing the legacy chapter through the editor, not a test-only state injection.
    const editor = frame.contentWindow;
    const transfer = new editor.DataTransfer();
    const backup = await exportWorkspaceProject(migrateLegacyProject(safe));
    transfer.items.add(new editor.File([backup], "edge.mtproj"));
    const input = get("#projectInput");
    input.files = transfer.files;
    input.dispatchEvent(new editor.Event("change", { bubbles: true }));
    await until(() => status().startsWith("Đã mở 1 trang") && loaded());
    const opened = await restore();
    check(opened.id !== props.id && opened.pages[0].cleanBlob.size === safe.pages[0].cleanBlob.size,
      "archive opens as a separate project with the saved clean layer");
    right().dispatchEvent(new editor.KeyboardEvent("keydown", {key:"Enter", bubbles:true}));
    const field = get("#fldText");
    check(field.value === "", "empty translation selected");
    field.value = "MM";
    field.dispatchEvent(new editor.Event("input", { bubbles:true }));
    await save();
    const savedEdit = await restore();
    check(savedEdit.id === opened.id && savedEdit.pages[0].regions[0].text === "MM" &&
      savedEdit.pages[0].regions[0].source === "...", "edit saved without overwriting OCR");
    await reload();
    check(right().getAttribute("aria-label") === "MM" && right().dataset.id === a.id,
      "reopened editor shows the saved edit on the same region");
    const stage = get("#resultStage").getBoundingClientRect();
    const projected = right().getBoundingClientRect();
    check(projected.left >= stage.left-1 && projected.top >= stage.top-1 &&
      projected.right <= stage.right+1 && projected.bottom <= stage.bottom+1, "rotated rectangle stays inside image");
    const points = qRight().getAttribute("points").split(" ").map(s=>s.split(",").map(Number));
    check(points.every(([x,y])=>x>=-0.01 && x<=320.01 && y>=-0.01 && y<=400.01), "quad stays inside image");
    const edgeWin = frame.contentWindow;
    const zoom = get("#zoomSelect");
    zoom.value = "1";
    zoom.dispatchEvent(new edgeWin.Event("change"));
    await until(() => get("#resultCanvas").width === 320 && get("#resultCanvas").height === 400);
    const png = get("#resultCanvas");
    check(png.width===320 && png.height===400, "compare canvas uses original page dimensions");
    const pixels = png.getContext("2d").getImageData(0,0,320,400).data;
    const rgbAt = (x,y) => [...pixels.slice((y*320+x)*4,(y*320+x)*4+3)].join(",");
    check(rgbAt(160,188)==="28,111,171", "cleaned background fills original page coordinates");
    check(rgbAt(160,172)==="255,255,255", "Keep restores original pixels over resampled background");
    const containsInk = (a,b,c,d) => {
      for (let y=b;y<d;y++) for (let x=a;x<c;x++) if (pixels[(y*320+x)*4]<200) return true;
      return false;
    };
    check(containsInk(0,0,100,100) && containsInk(220,290,320,400), "both edge translations paint visible text");
    const blobs = new Map(), files = new Map();
    const objectURL = edgeWin.URL.createObjectURL.bind(edgeWin.URL);
    edgeWin.URL.createObjectURL = blob => {
      const url=objectURL(blob);
      blobs.set(url,blob);
      return url;
    };
    edgeWin.HTMLAnchorElement.prototype.click = function () {files.set(this.download,blobs.get(this.href));};
    get("#btnExportPng").click();
    await until(()=>[...files.keys()].some(n=>n.endsWith(".translated.png")));
    get("#btnExportZip").click();
    await until(()=>[...files.keys()].some(n=>n.endsWith(".zip")));
    const standalone=[...files].find(([n])=>n.endsWith(".translated.png"))[1];
    const zip=await JSZip.loadAsync([...files].find(([n])=>n.endsWith(".zip"))[1]);
    const names=Object.keys(zip.files);
    check(names.length===1 && names[0].endsWith(".png"), "ZIP contains one page");
    const packed=await zip.file(names[0]).async("blob");
    const decode=async blob=>{
      const image=await createImageBitmap(blob);
      check(image.width===320 && image.height===400,"export preserves canvas size");
      const c=document.createElement("canvas"); c.width=320; c.height=400;
      const g=c.getContext("2d"); g.drawImage(image,0,0); image.close();
      return g.getImageData(0,0,320,400).data;
    };
    for (const image of [standalone, packed]) {
      const got=await decode(image);
      check(got.every((byte,i)=>byte===pixels[i]), "export pixels match preview");
    }
    const contextProto = edgeWin.CanvasRenderingContext2D.prototype;
    const putPixel = contextProto.putImageData;
    contextProto.putImageData = function (...args) {
      // Browser allocates a DOM canvas but the backing raster silently ignores writes.
      if (this.canvas.id !== "resultCanvas") putPixel.apply(this, args);
    };
    get("#compareToggle").click();
    get("#compareToggle").click();
    await until(() => status().includes("Lỗi hiển thị đối chiếu"));
    check(status().includes("synthetic.png") && status().includes("320×400"), "preview identifies failed page");
    check(png.width === 0 && !right(), "no stale raster or guides after the silent allocation failure");
    contextProto.putImageData = putPixel;
    get("#compareToggle").click();
    get("#compareToggle").click();
    await until(() => png.width===320 && right());

    const codec = edgeWin.HTMLCanvasElement.prototype;
    const toBlob = codec.toBlob;
    files.clear();
    codec.toBlob = callback => callback(null);
    get("#btnExportPng").click();
    await until(() => status().startsWith("Lỗi xuất PNG"));
    check(status().includes("synthetic.png") && files.size===0, "null PNG produces page error and no download");
    codec.toBlob = toBlob;

    // Second page fails *after* the first PNG encodes. No partial ZIP download.
    const savedTwo = await restore();
    savedTwo.pages.push({ ...savedTwo.pages[0], id:"synthetic-two", name:"second.png" });
    await persist(savedTwo);
    frame.src = "/index.html?syntheticExports=1";
    await until(() => frame.contentWindow.location.search === "?syntheticExports=1" && loaded());
    const zipWin = frame.contentWindow;
    const zipCodec = zipWin.HTMLCanvasElement.prototype;
    const encode = zipCodec.toBlob;
    let encoded = 0, downloads = 0;
    zipWin.HTMLAnchorElement.prototype.click = function () {downloads++;};
    zipCodec.toBlob = function (callback, ...options) {
      if (++encoded === 2) callback(null);
      else encode.call(this, callback, ...options);
    };
    get("#btnExportZip").click();
    await until(() => status().startsWith("Lỗi xuất ZIP") && !get("#btnExportZip").disabled);
    check(encoded===2 && downloads===0 && status().includes("second.png"), "failed second page aborts the entire ZIP");
    zipCodec.toBlob = encode;
    let finalZip;
    const zipUrl = zipWin.URL.createObjectURL.bind(zipWin.URL);
    const zipBlobs = new Map();
    zipWin.URL.createObjectURL = blob => {
      const url = zipUrl(blob);
      zipBlobs.set(url, blob);
      return url;
    };
    zipWin.HTMLAnchorElement.prototype.click = function () {
      if (this.download.endsWith(".zip")) finalZip = zipBlobs.get(this.href);
    };
    get("#btnExportZip").click();
    await until(() => finalZip && !get("#btnExportZip").disabled);
    const recoveredZip = await JSZip.loadAsync(finalZip);
    check(Object.keys(recoveredZip.files).join(",")==="001_synthetic.png,002_second.png", "recovery produces a complete ZIP");
    const persisted = await importProject(await exportProject(await restore()));
    check(persisted.pages.length===2 && persisted.pages[0].regions[0].translationPosition.x===-900,
      "canvas and encoder failures do not rewrite saved project");

    // Delete the second page while the first page's real encoder is paused.
    let releaseAfterDelete, deleteEncodes = 0;
    finalZip = undefined;
    zipWin.confirm = () => true;
    zipCodec.toBlob = function (callback, ...options) {
      if (++deleteEncodes === 1) encode.call(this, blob => { releaseAfterDelete = () => callback(blob); }, ...options);
      else encode.call(this, callback, ...options);
    };
    get("#btnExportZip").click();
    await until(() => releaseAfterDelete);
    const second = '.page-thumb[data-id="synthetic-two"] .del';
    check(get(second), "second page is present before deletion");
    get(second).click();
    await until(() => !get(second));
    releaseAfterDelete();
    await until(() => !get("#btnExportZip").disabled);
    check(deleteEncodes===1 && !finalZip, "deletion cancels ZIP before rendering the removed page");
    check(status().includes("danh sách trang thay đổi"), "deletion reports cancelled export");
    zipCodec.toBlob = encode;
    get("#btnExportZip").click();
    await until(() => finalZip && !get("#btnExportZip").disabled);
    const withoutDeleted = await JSZip.loadAsync(finalZip);
    check(Object.keys(withoutDeleted.files).join(",")==="001_synthetic.png", "retry omits the deleted page");
    for (let retry=0; retry<50 && (await restore())?.pages.length!==1; retry++) {
      await new Promise(resolve => setTimeout(resolve, 35));
    }
    check((await restore())?.pages.length===1, "deletion remains saved");

    // The real New Project control stays available while raster work is in
    // flight. Delay the first browser encoder callback until after the switch.
    for (const format of ["Zip", "Png"]) {
      const seed = migrateLegacyProject(persisted, "origin");
      await persist(seed);
      frame.src = "/index.html?switchDuring=" + format;
      await until(() => frame.contentWindow.location.search === "?switchDuring=" + format && loaded());
      const switchingWin = frame.contentWindow;
      const canvasProto = switchingWin.HTMLCanvasElement.prototype;
      const browserEncode = canvasProto.toBlob;
      let release, encoderCalls = 0, downloaded = 0;
      switchingWin.confirm = () => true;
      switchingWin.HTMLAnchorElement.prototype.click = function () {downloaded++;};
      canvasProto.toBlob = function (callback, ...options) {
        encoderCalls++;
        browserEncode.call(this, blob => {release = () => callback(blob);}, ...options);
      };
      get("#btnExport"+format).click();
      await until(() => release);
      get("#btnNewProject").click();
      await until(() => status().startsWith("Đã tạo project mới"));
      // Only delay the first encode: an unexpected second encode should still
      // complete so the fixture catches stale downloads, not an artificial hang.
      canvasProto.toBlob = function (...args) {encoderCalls++; browserEncode.apply(this,args);};
      release();
      if (format === "Zip") await until(() => !get("#btnExportZip").disabled);
      await new Promise(resolve => setTimeout(resolve, 80));
      check(encoderCalls===1 && downloaded===0, "no old pages or download after replacement: " + format);
      check(status().startsWith("Đã tạo project mới") ||
        (format === "Zip" && status().startsWith("Đã hủy xuất ZIP vì danh sách trang thay đổi")),
        "no stale export status: " + format);
      for (let retry=0; retry<50 && (await restore())?.pages.length; retry++) {
        await new Promise(resolve => setTimeout(resolve, 35));
      }
      const replacement = await restore();
      check(replacement && replacement.id !== seed.id && replacement.pages.length === 0, "replacement state remains saved");
    }
  }
  // Reset is distinct from hiding the translation or restoring only the background.
  // Deliberately give both pages the same region IDs but distinct translations.
  {
    ctx.fillStyle = "#1c6fab";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const cleaned = await new Promise(resolve => canvas.toBlob(resolve));
    const resetProject = createReaderProject({
      readerUrl: "https://synthetic.invalid", mangaSlug: "reset-" + frame.width, language: "en", name: "Page reset fixture",
    });
    const chapter = createOrAppendReaderChapter(resetProject, {
      chapter: { id: "test-chapter", number: 1 },
      readerPages: ["target", "neighbor", "missing"].map(id => ({ id, width: 320, height: 400, mime: "image/png" })),
    });
    const edited = {
      ...state.pages[0], cleanBlob: cleaned,
      brushMask: { strokes: [{ size: 10, pts: [[24, 24], [32, 44]] }] },
      sourceUrl: "https://synthetic.invalid/page1.png",
    };
    fillReaderPage(chapter, 0, edited);
    fillReaderPage(chapter, 1, {
      ...edited, name: "neighbor.png",
      sourceUrl: "https://synthetic.invalid/page2.png",
      regions: [{ ...a, text: "Neighbor translation" }],
    });
    switchChapter(resetProject, chapter.id);
    const [editedPage, neighbor, pending] = chapter.pages;
    await persist(resetProject);
    frame.src = "/index.html?pageReset=1";
    await until(() => frame.contentWindow.location.search === "?pageReset=1" && loaded());
    const reset = () => get("#btnResetPage");
    const resetEnabled = () => reset() && !reset().disabled;
    check(resetEnabled(), "edited page can be reset");
    const px = () => {
      const raster = get("#resultCanvas");
      return raster?.width ? [...raster.getContext("2d").getImageData(0,0,1,1).data].join(",") : null;
    };
    const cleanPixel = "28,111,171,255", originalPixel = "255,255,255,255";
    check(px() === cleanPixel, "edited page displays the cleaned raster");
    const bytes = async blob => blob ? [...new Uint8Array(await blob.arrayBuffer())] : null;
    const pageSnapshot = async page => {
      // Thumbnails are regenerated; include all stored page metadata and both actual image payloads.
      const { imageBlob, cleanBlob, thumb, ...meta } = page;
      const sorted = Object.fromEntries(Object.keys(meta).sort().map(key => [key, meta[key]]));
      return JSON.stringify({ meta: sorted, image: await bytes(imageBlob), clean: await bytes(cleanBlob) });
    };
    const originalEdits = await pageSnapshot(editedPage), untouched = await pageSnapshot(neighbor);
    const missing = await pageSnapshot(pending);
    const expectedReset = await pageSnapshot({ ...editedPage, regions: [], cleanBlob: null, brushMask: null });
    const persistedPages = async () => {
      const restored = await restore();
      check(restored.id === resetProject.id && restored.activeId === editedPage.id &&
        restored.activeChapterId === chapter.id && restored.pages.length === 3,
        "reset preserves project, chapter, active page and page count");
      check(await pageSnapshot(restored.pages[2]) === missing, "pending reader page and resume metadata are unchanged");
      return restored.pages;
    };
    let confirms = 0, accept = false;
    frame.contentWindow.confirm = () => { confirms++; return accept; };
    reset().click();
    check(confirms === 1 && resetEnabled() && right() && px() === cleanPixel, "cancel leaves the edited preview visible");
    await save();
    {
      const [first, second] = await persistedPages();
      check(await pageSnapshot(first) === originalEdits && await pageSnapshot(second) === untouched,
        "cancel preserves both stored pages");
    }

    accept = true;
    reset().click();
    await until(() => px() === originalPixel && !get("#overlay .box, #resultRegions .box") && reset()?.disabled);
    check(confirms === 2, "reset requires explicit confirmation");
    await until(async () => (await persistedPages())[0].regions.length === 0);
    {
      const [first, second] = await persistedPages();
      check(await pageSnapshot(first) === expectedReset, "reset clears OCR, translation, brush and clean raster only");
      check(await pageSnapshot(second) === untouched, "reset does not modify the neighboring page");
    }

    // Undo must restore both edited material and the exact cleaned raster.
    await until(() => !get("#btnUndo").disabled);
    get("#btnUndo").click();
    await until(() => px() === cleanPixel && resetEnabled() && right());
    await until(async () => (await persistedPages())[0].regions.length > 0);
    {
      const [first, second] = await persistedPages();
      check(await pageSnapshot(first) === originalEdits && await pageSnapshot(second) === untouched,
        "undo restores edits without touching the neighbor");
    }
    check(!get("#btnRedo").disabled, "redo available after undo");
    get("#btnRedo").click();
    await until(() => px() === originalPixel && !right());
    await until(async () => (await persistedPages())[0].regions.length === 0);

    const previous = frame.contentDocument;
    frame.contentWindow.location.reload();
    await until(() => frame.contentDocument !== previous &&
      status().startsWith("Đã khôi phục 2 trang") && px() === originalPixel);
    check(!get("#overlay .box, #resultRegions .box") && reset()?.disabled,
      "fresh reload still shows the unedited original");
    const [first, second] = await persistedPages();
    check(await pageSnapshot(first) === expectedReset && await pageSnapshot(second) === untouched,
      "reader page reset and untouched neighbor survive reload");
  }
  // Dense, three-column synthetic TOC; no detector, OCR or network provider.
  {
    const toc = document.createElement("canvas");
    toc.width = 1600; toc.height = 1000;
    const paint = toc.getContext("2d");
    const rows = Array.from({ length: 8 }, (_, i) => 160 + 100 * i);
    const cells = [[130, 190, "CH"], [370, 780, "Translated title"], [1330, 90, "12"]];
    const detections = [{ x: 100, y: 120, w: 1400, h: 800, cls: "text_free", score: .95 }];
    paint.fillStyle = "#fff";
    paint.fillRect(0, 0, toc.width, toc.height);
    paint.fillStyle = "#000";
    for (const y of rows) for (const [x, w] of cells) {
      for (let i = x; i < x + w; i += 24) paint.fillRect(i, y, Math.min(12, x + w - i), 22);
      if (x !== 370) detections.push({ x: x - 6, y: y - 2, w: w + 12, h: 26, cls: "text_free", score: .88 });
    }
    const ownersAt = (regions, x, y) => regions.filter(r =>
      r.x <= x && x < r.x + r.w && r.y <= y && y < r.y + r.h);
    const withoutOwnership = buildRegions(detections);
    check(ownersAt(withoutOwnership, 135, rows[0] + 6).length === 2,
      "negative control must reproduce the overlapping TOC owners");
    const layout = buildRegions(splitImageTextDetectionRows(toc, detections));
    const expectedCells = new Set();
    for (const y of rows) for (const [x, , translation] of cells) {
      const owners = ownersAt(layout, x + 5, y + 6);
      check(owners.length === 1 && owners[0].h < 40, "one tight TOC owner per cell and visual row");
      const region = owners[0];
      check(!expectedCells.has(region), "synthetic column gutters keep cell ownership distinct");
      expectedCells.add(region);
      region.text = translation;
    }
    check(expectedCells.size === layout.length, "no extra TOC regions");
    paint.fillStyle = "#fff";
    paint.fillRect(0, 0, toc.width, toc.height);
    const exported = renderPage(toc, layout, { preferredSize: 24, skipErase: true });
    const pixels = exported.getContext("2d").getImageData(0, 0, exported.width, exported.height).data;
    for (let y = 0; y < exported.height; y++) {
      if (rows.some(top => y >= top - 4 && y <= top + 26)) continue;
      const stripe = pixels.subarray(y * exported.width * 4, (y + 1) * exported.width * 4);
      check(stripe.every(value => value === 255), "TOC translation must not paint in row gutters");
    }
    for (const y of rows) {
      const regionInk = pixels.subarray(y * exported.width * 4, (y + 22) * exported.width * 4);
      check(regionInk.some(value => value < 250), "each TOC row draws translated glyphs");
    }
  }
  // Matrix recovery: every complete row proves three columns, while one
  // Chapter 7-style detection has only chapter + merged title/page boxes.
  {
    const toc = document.createElement("canvas");
    toc.width = 700; toc.height = 340;
    const paint = toc.getContext("2d");
    const rows = [40, 110, 180, 250];
    const columns = [[40, 90], [170, 300], [620, 40]];
    paint.fillStyle = "#fff";
    paint.fillRect(0, 0, toc.width, toc.height);
    paint.fillStyle = "#000";
    for (const y of rows) for (const [x, w] of columns) paint.fillRect(x, y, w, 24);
    const detections = [];
    for (const [row, y] of rows.entries()) {
      detections.push({ x: 40, y, w: 90, h: 24, cls: "text_free", score: .9 });
      if (row === 2) {
        detections.push({ x: 170, y, w: 490, h: 24, cls: "text_free", score: .9 });
      } else {
        detections.push({ x: 170, y, w: 300, h: 24, cls: "text_free", score: .9 });
        detections.push({ x: 620, y, w: 40, h: 24, cls: "text_free", score: .9 });
      }
    }
    const ownersAt = (regions, x, y) => regions.filter(r =>
      r.x <= x && x < r.x + r.w && r.y <= y && y < r.y + r.h);
    const raw = buildRegions(detections);
    const rawTitle = ownersAt(raw, 175, 190)[0];
    check(rawTitle && rawTitle === ownersAt(raw, 625, 190)[0],
      "negative control keeps the Chapter 7 title/page as one oversized region");
    const layout = buildRegions(splitImageTextDetectionRows(toc, detections));
    check(layout.length === 12, "matrix recovery splits every row into three regions");
    for (const y of rows) {
      const owners = [50, 250, 625].map(x => ownersAt(layout, x, y + 8));
      check(owners.every(found => found.length === 1) &&
        new Set(owners.map(found => found[0])).size === 3,
        "each matrix row owns chapter, title and page regions exactly once");
    }
  }
  // Older TOC projects have center-aligned default styles, noisy detector
  // boxes and occasional missing cells. Compare typed output with the source
  // table's repeated starts (chapter/title) and repeated endings (numbers).
  // Use identical glyphs for the first two titles to measure real Canvas ink
  // independently of either renderer's fit implementation.
  {
    const art = document.createElement("canvas");
    art.width = 500; art.height = 560;
    const white = art.getContext("2d");
    white.fillStyle = "#fff";
    white.fillRect(0, 0, art.width, art.height);
    const paper = await new Promise(resolve => art.toBlob(resolve));
    const rows = [66, 118, 170, 222, 274, 326, 378, 430, 482];
    const chapter = [], number = [], title = [];
    const pageNumbers = ["7", "17", "27", "39", "49", "59", "101", "111", "119"];
    function cell(box, text, source, cls = "text_free") {
      const region = makeRegion({ cls, box, text, source });
      region.style.family = "monospace";
      return region;
    }
    const textRegions = rows.flatMap((center, i) => {
      const h = [22, 30, 28, 30, 26, 28, 28, 28, 30][i];
      const text = i === 2 ? "[THE LONGER CHAPTER TITLE] 27" : i === 8 ? "H".repeat(180) : "H";
      // Legacy recognition put title and page 27 in one oversized region.
      // Its padded box extends past the right rail, while OCR damaged the
      // closing delimiter and appended a full stop after the page number.
      const mid = cell({ x: i === 3 ? 120 : 116, y: center - h/2, w: i === 2 ? 383 : i % 2 ? 166 : 192, h },
        text, i === 2 ? "[Original title 3| 27. " : "Original title " + (i + 1));
      if (i === 6) {
        mid.custom = true;
        mid.style.size = 11;
        mid.style.align = "right";
      }
      if (i === 7) mid.translationPosition = { x: 260, y: center };
      title.push(mid);
      const chapterText = i % 2 ? "CHAPTER " + (i + 1) : "CH " + (i + 1);
      const ch = cell({ x: 24, y: center - 13, w: i % 2 ? 84 : 71, h: 26 }, chapterText, chapterText);
      const digits = pageNumbers[i];
      const numberWidth = 16 * digits.length + 6;
      const num = cell({ x: 474 - numberWidth, y: center - 13, w: numberWidth, h: 26 }, digits, digits);
      chapter.push(i === 5 ? null : ch);
      number.push(i === 2 || i === 4 ? null : num);
      return [chapter[i], mid, number[i]].filter(Boolean);
    });
    const heading = cell({ x: 116, y: 8, w: 296, h: 36 }, "CONTENTS", "CONTENTS");
    const dialogue = cell({ x: 116, y: 518, w: 220, h: 40 }, "H", "H", "text_bubble");
    const book = makeProject({ name: "TOC type fixture" });
    book.display.fit = false;
    book.display.scale = 1;
    // Draw synthetic source marks with the same repeated left/right anchors.
    // This deliberately differs from the white translated-background layer.
    white.fillStyle = "#111";
    rows.forEach((y, i) => {
      if (chapter[i]) white.fillRect(24, y - 4, 42 + 14*(i%2), 8);
      white.fillRect(116, y - 4, 82 + 20*(i%3), 8);
      if (number[i] || i === 2) white.fillRect(474 - 12*pageNumbers[i].length, y - 4, 12*pageNumbers[i].length, 8);
    });
    const original = await new Promise(resolve => art.toBlob(resolve));
    book.pages = [{
      id: "toc-typography", name: "toc.png", width: art.width, height: art.height,
      imageBlob: original, cleanBlob: paper, mime: "image/png", regions: [heading, ...textRegions, dialogue],
    }];
    book.activeId = book.pages[0].id;
    await persist(book);
    frame.src = "/index.html?tocFonts=1";
    await until(() => frame.contentWindow.location.search === "?tocFonts=1" && loaded() &&
      get("#resultCanvas").width === art.width && get("#resultCanvas").height === art.height);
    const tocWin = frame.contentWindow;
    if (globalThis.JSZip) {
      // Reopen the same synthetic data as a v1 .mtproj using the editor's
      // actual open control: no group or alignment metadata in this archive.
      const input = get("#projectInput");
      const transfer = new tocWin.DataTransfer();
      transfer.items.add(new tocWin.File([await exportProject(book)], "legacy-toc.mtproj"));
      input.files = transfer.files;
      input.dispatchEvent(new tocWin.Event("change", { bubbles: true }));
      await until(() => status().startsWith("Đã mở 1 trang") && loaded());
      const zoom = get("#zoomSelect");
      zoom.value = "1";
      zoom.dispatchEvent(new tocWin.Event("change"));
      await until(() => get("#resultCanvas").width === art.width && get("#resultCanvas").height === art.height);
    }
    const compare = () => get("#resultCanvas").getContext("2d").getImageData(0, 0, art.width, art.height).data;
    const pixels = compare();
    const glyphHeight = (x, y, w, h) => {
      let top = h, bottom = -1;
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
        if (pixels[((y+dy)*art.width+x+dx)*4] < 128) {
          top = Math.min(top, dy);
          bottom = Math.max(bottom, dy);
        }
      }
      return bottom < top ? 0 : bottom - top + 1;
    };
    get("#compareToggle").click();
    const wrapperOf = (region) => {
      const preview = get('#overlay [data-preview-for="' + region.id + '"]');
      check(preview, "single-pane translation has a text preview");
      return preview;
    };
    const previewOf = region => wrapperOf(region).querySelector('[data-layout-fragment="title"]') ?? wrapperOf(region);
    const styleOf = region => tocWin.getComputedStyle(previewOf(region));
    const sizeOf = region => parseFloat(styleOf(region).fontSize);
    const auto = title.slice(0, 6);
    const autoSizes = auto.map(sizeOf);
    const nodeBounds = node => {
      const range = frame.contentDocument.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const textBounds = region => nodeBounds(previewOf(region));
    const checkColumnEdge = (column, align, edge, sourceX) => {
      const origin = get("#overlay").getBoundingClientRect().left;
      const values = column.map(region => textBounds(region)[edge] - origin);
      check(values.every(value => Math.abs(value - values[0]) <= 2 && Math.abs(value - sourceX) <= 4),
        "TOC " + align + " text anchor must match the source across varying lengths: " + values);
      check(column.every(region => styleOf(region).textAlign === align),
        "TOC defaults to source " + align + " alignment");
    };
    checkColumnEdge(auto, "left", "left", 116);
    checkColumnEdge(chapter.slice(0, 6).filter(Boolean), "left", "left", 24);
    checkColumnEdge(number.slice(0, 8).filter(Boolean), "right", "right", 474);
    check(autoSizes[0] > 7 && autoSizes.every(size => size === autoSizes[0]),
      "one readable size includes long and partial TOC rows; got " + autoSizes);
    const combined = wrapperOf(title[2]);
    const pageFragment = combined.querySelector('[data-layout-fragment="label"]');
    check(pageFragment && pageFragment.textContent === "27" &&
      previewOf(title[2]).textContent === "[THE LONGER CHAPTER TITLE]" && combined.textContent === title[2].text &&
      glyphHeight(113, 153, 301, 34) > 5,
      "merged title/page stays a single saved text and draws two visual fragments");
    const gutterLeft = nodeBounds(pageFragment).left - textBounds(title[2]).right;
    const rightRail = nodeBounds(pageFragment).right - get("#overlay").getBoundingClientRect().left;
    check(gutterLeft >= 4 && Math.abs(rightRail - 474) <= 4 &&
      parseFloat(tocWin.getComputedStyle(pageFragment).fontSize) === sizeOf(number[1]) &&
      tocWin.getComputedStyle(pageFragment).textAlign === "right" && glyphHeight(440, 153, 35, 34) > 5,
      "merged page suffix shares page rail, size and gutter");
    check(previewOf(title[8]).textContent.replaceAll(String.fromCharCode(10), "") === title[8].text,
      "an extreme outlier does not truncate saved text or shrink its peers");
    check(sizeOf(title[6]) === 11 && styleOf(title[6]).textAlign === "right" &&
      styleOf(title[7]).textAlign === "center" && sizeOf(heading) === 24 && sizeOf(dialogue) === 24,
      "manual style, moved title, heading and dialogue are not auto-aligned");
    const firstInk = glyphHeight(110, 49, 308, 34);
    const secondInk = glyphHeight(110, 101, 308, 34);
    check(firstInk > 5 && Math.abs(firstInk - secondInk) <= 1,
      "real Canvas glyphs share height across TOC rows");
    check(glyphHeight(110, 500, 318, 14) === 0 && glyphHeight(397, 49, 6, 451) === 0,
      "TOC typography leaves row and number-column gutters clear");
    get("#compareToggle").click();
    await until(() => loaded() && get("#resultCanvas").width === art.width);
    if (globalThis.JSZip) {
      const blobs = new Map(), downloads = new Map();
      const objectURL = tocWin.URL.createObjectURL.bind(tocWin.URL);
      tocWin.URL.createObjectURL = blob => {
        const url = objectURL(blob);
        blobs.set(url, blob);
        return url;
      };
      tocWin.HTMLAnchorElement.prototype.click = function () { downloads.set(this.download, blobs.get(this.href)); };
      const file = suffix => [...downloads].find(([name]) => name.endsWith(suffix))?.[1];
      get("#btnExportPng").click();
      await until(() => file(".translated.png"));
      get("#btnExportZip").click();
      await until(() => file(".zip"));
      const zip = await JSZip.loadAsync(file(".zip"));
      const [name, extra] = Object.keys(zip.files);
      check(!extra && name === "001_toc.png", "TOC ZIP includes exactly its translated page");
      for (const blob of [file(".translated.png"), await zip.file(name).async("blob")]) {
        const image = await createImageBitmap(blob);
        check(image.width === art.width && image.height === art.height, "TOC export preserves image dimensions");
        white.clearRect(0, 0, art.width, art.height);
        white.drawImage(image, 0, 0);
        image.close();
        const got = white.getImageData(0, 0, art.width, art.height).data;
        check(got.every((value, i) => value === pixels[i]), "TOC PNG and ZIP are pixel-identical to compare");
      }
    }
  }
  // A previously saved clean layer can still carry the old 101 underneath a
  // freshly typeset page number. Preview/export must remove that residue only
  // on verified flat paper; textured paper keeps the saved raster unchanged.
  {
    const makeSource = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 120; canvas.height = 64;
      const paint = canvas.getContext("2d");
      paint.fillStyle = "#fff"; paint.fillRect(0, 0, 120, 64);
      paint.fillStyle = "#111";
      for (const [x, w] of [[18, 5], [56, 7], [92, 5]]) paint.fillRect(x, 20, w, 18);
      return canvas;
    };
    const makeClean = textured => {
      const canvas = document.createElement("canvas");
      canvas.width = 120; canvas.height = 64;
      const paint = canvas.getContext("2d");
      paint.fillStyle = "#fff"; paint.fillRect(0, 0, 120, 64);
      if (textured) {
        for (let y = 0; y < 64; y += 2) {
          paint.fillStyle = y % 4 ? "rgb(249,249,249)" : "rgb(254,254,254)";
          paint.fillRect(0, y, 120, 2);
        }
      }
      paint.fillStyle = "#8a8a8a";
      for (const [x, w] of [[18, 5], [56, 7], [92, 5]]) paint.fillRect(x, 20, w, 18);
      return canvas;
    };
    const region = makeRegion({
      cls: "text_free", box: { x: 12, y: 12, w: 96, h: 32 }, source: "101", text: "7",
    });
    const original = makeSource();
    const clean = makeClean(false);
    const result = renderPage(clean, [region], { preferredSize: 24, skipErase: true, originalImage: original });
    const output = result.getContext("2d").getImageData(0, 0, 120, 64).data;
    const originalRaster = original.getContext("2d").getImageData(0, 0, 120, 64).data;
    const cleanRaster = clean.getContext("2d").getImageData(0, 0, 120, 64).data;
    const channel = (data, x, y) => data[(y * 120 + x) * 4];
    check(channel(output, 20, 25) === 255 && channel(output, 94, 25) === 255,
      "flat-paper saved clean layer loses residual 101 before translation draws");
    check(channel(originalRaster, 20, 25) === 17 && channel(cleanRaster, 20, 25) === 138,
      "automatic paper repair leaves both stored rasters unchanged");
    const textured = renderPage(makeClean(true), [region], {
      preferredSize: 24, skipErase: true, originalImage: original,
    });
    check(channel(textured.getContext("2d").getImageData(0, 0, 120, 64).data, 20, 25) === 138,
      "textured clean paper is never flattened by automatic ghost repair");
  }
  // A deleted page number can still be baked into an old saved clean layer.
  // Repair the raster through the real editor brush, with no OCR region there.
  {
    const W = 246, H = 148;
    const board = document.createElement("canvas");
    board.width = W; board.height = H;
    const paint = board.getContext("2d");
    const encode = () => new Promise(resolve => board.toBlob(resolve));
    const snapshot = () => paint.getImageData(0, 0, W, H).data;
    const draw101 = (color) => {
      paint.fillStyle = color;
      paint.fillRect(164, 43, 2, 17);
      paint.fillRect(171, 43, 10, 2);
      paint.fillRect(171, 58, 10, 2);
      paint.fillRect(171, 45, 2, 13);
      paint.fillRect(179, 45, 2, 13);
      paint.fillRect(187, 43, 2, 17);
    };
    paint.fillStyle = "#fff";
    paint.fillRect(0, 0, W, H);
    paint.fillStyle = "#111";
    paint.fillRect(121, 78, 3, 62); // panel border crosses the brush sample
    paint.fillStyle = "#d6e8bd";
    paint.fillRect(17, 85, 41, 43); // colored paper
    for (let y = 84; y < 130; y += 3) for (let x = 68; x < 109; x += 3) {
      paint.fillStyle = ((y - 84 + x - 68) / 3) % 2 ? "#fff" : "#b8b8b8";
      paint.fillRect(x, y, 3, 3); // textured neutral paper
    }
    const gold = snapshot();
    draw101("#222");
    const original = await encode();
    paint.putImageData(new ImageData(gold, W, H), 0, 0);
    draw101("#8a8a8a");
    paint.fillStyle = "#eeeeee";
    paint.fillRect(163, 43, 1, 17); // faint fringe around the ghost
    const ghost = await encode();
    const ghostBytes = snapshot();

    const keep = makeRegion({
      cls: "manual", box: {x: 12, y:35, w: 100, h:34}, text: "Retain translation", source: "OCR remains",
    });
    const book = makeProject({ name: "Baked 101 brush repair" });
    book.display.fit = false;
    book.display.scale = 1;
    book.pages = [{ id: "ghost", name: "ghost.png", width: W, height: H, mime: "image/png",
      imageBlob: original, cleanBlob: ghost, regions: [keep] }];
    book.activeId = "ghost";
    await persist(book);
    frame.src = "/index.html?flatBrush=1";
    await until(() => frame.contentWindow.location.search === "?flatBrush=1" && loaded());
    const brushWin = frame.contentWindow;
    brushWin.confirm = () => true;
    const pixel = (x, y) => get("#resultCanvas").width === W
      ? get("#resultCanvas").getContext("2d").getImageData(x, y, 1, 1).data[0] : -1;
    check(pixel(164, 47) === 138 && pixel(163, 47) === 238, "saved ghost is visible without a number region");
    get("#btnBrush").click();
    const apply = () => get("#brushApplyFlat");
    check(apply(), "explicit paper repair is available in the brush UI");
    const draw = (x, y, toX, size) => {
      get("#brushSize").value = size;
      const base = get("#stage").getBoundingClientRect();
      const event = (target, type, px) => target.dispatchEvent(new brushWin.PointerEvent(type, {
        clientX: base.left + px, clientY: base.top + y, bubbles: true,
        pointerId: 7, button: 0, buttons: type === "pointerup" ? 0 : 1,
      }));
      event(get("#overlay"), "pointerdown", x);
      event(brushWin, "pointermove", toX);
      event(brushWin, "pointerup", toX);
    };
    const drawTranslated = (x, y, toX, size) => {
      get("#brushSize").value = size;
      const base = get("#resultStage").getBoundingClientRect();
      const event = (target, type, px) => target.dispatchEvent(new brushWin.PointerEvent(type, {
        clientX: base.left + px, clientY: base.top + y, bubbles: true,
        pointerId: 8, button: 0, buttons: type === "pointerup" ? 0 : 1,
      }));
      event(get("#resultRegions"), "pointerdown", x);
      event(brushWin, "pointermove", toX);
      event(brushWin, "pointerup", toX);
    };
    const page = async () => (await restore()).pages[0];
    const decode = async blob => {
      const img = await createImageBitmap(blob);
      check(img.width === W && img.height === H, "repair keeps the original pixel dimensions");
      paint.drawImage(img, 0, 0);
      img.close();
      return snapshot();
    };
    const same = (a, b) => a.every((value, i) => value === b[i]);

    for (const [label, x, toX, y, size] of [
      ["colored", 36, 41, 103, 18],
      ["textured", 83, 88, 106, 18],
      ["crossing panel border", 116, 127, 106, 22],
    ]) {
      draw(x, y, toX, size);
      await save();
      const saved = await page();
      check(saved.brushMask?.strokes.length === 1, label + " control captures a real stroke");
      const previous = status();
      apply().click();
      await until(() => status() !== previous && !get("#status .spinner") && !apply().disabled);
      check(status().includes("Chưa thay đổi ảnh"), label + " reports a safety refusal: " + status());
      await save();
      const rejected = await page();
      check(JSON.stringify(rejected.brushMask) === JSON.stringify(saved.brushMask) &&
        same(await decode(rejected.cleanBlob), ghostBytes), label + " is rejected without editing pixels or clearing the brush");
      get("#brushClear").click();
    }
    drawTranslated(163, 51, 189, 32);
    await save();
    apply().click();
    await until(() => pixel(164, 47) === 255 && pixel(163, 47) === 255);
    await until(async () => (await page()).brushMask === null);
    const repaired = await page();
    check(same(await decode(repaired.cleanBlob), gold), "paper repair modifies only the baked ghost and its fringe");
    check(same(await decode(repaired.imageBlob), await decode(original)) &&
      JSON.stringify(repaired.regions) === JSON.stringify([keep]), "source image, OCR and translation survive repair");

    if (globalThis.JSZip) {
      const raster = get("#resultCanvas").getContext("2d").getImageData(0, 0, W, H).data;
      const blobs = new Map(), files = new Map();
      const makeUrl = brushWin.URL.createObjectURL.bind(brushWin.URL);
      brushWin.URL.createObjectURL = blob => {
        const url = makeUrl(blob);
        blobs.set(url, blob);
        return url;
      };
      brushWin.HTMLAnchorElement.prototype.click = function () { files.set(this.download, blobs.get(this.href)); };
      const file = suffix => [...files].find(([name]) => name.endsWith(suffix))?.[1];
      get("#btnExportPng").click();
      await until(() => file(".translated.png"));
      get("#btnExportZip").click();
      await until(() => file(".zip"));
      const zip = await JSZip.loadAsync(file(".zip"));
      check(Object.keys(zip.files).join(",") === "001_ghost.png", "repaired ZIP contains exactly its page");
      check(same(await decode(file(".translated.png")), raster) &&
        same(await decode(await zip.file("001_ghost.png").async("blob")), raster),
        "PNG and ZIP publish the repaired raster while retaining rendered translation");
    }

    await until(() => !get("#btnUndo").disabled);
    get("#btnUndo").click();
    await until(() => pixel(164, 47) === 138);
    await until(async () => same(await decode((await page()).cleanBlob), ghostBytes));
    check(!get("#btnRedo").disabled, "repair undo enables redo");
    get("#btnRedo").click();
    await until(() => pixel(164, 47) === 255);
    await until(async () => same(await decode((await page()).cleanBlob), gold));
    await reload();
    check(pixel(164, 47) === 255 && pixel(163, 47) === 255,
      "reloaded paint is flat and the already-deleted number stays gone");

    // Without a saved clean layer this tool must not create one: that would
    // disable the existing render-time erasure on unrelated source regions.
    const sourceInk = await decode(original);
    paint.putImageData(new ImageData(sourceInk, W, H), 0, 0);
    paint.fillStyle = "#111";
    paint.fillRect(26, 96, 3, 3);
    const unerased = await encode();
    const existingErase = makeRegion({ cls: "manual", box: {x:12,y:90,w:33,h:20}, source: "erase as usual" });
    const guarded = makeRegion({ cls: "manual", box: {x:159,y:39,w:36,h:26}, source: "Keep original 101" });
    guarded.style.keep = true;
    const guardBook = makeProject({ name: "Brush guard fixture" });
    guardBook.display.fit = false;
    guardBook.display.scale = 1;
    guardBook.pages = [
      { ...repaired, id: "no-clean", imageBlob: unerased, cleanBlob: null, regions: [keep, existingErase] },
      { ...repaired, id: "keep-region", imageBlob: original, cleanBlob: ghost, regions: [keep, guarded] },
    ];
    guardBook.activeId = "no-clean";
    await persist(guardBook);
    frame.src = "/index.html?flatBrushGuards=1";
    await until(() => frame.contentWindow.location.search === "?flatBrushGuards=1" && loaded());
    check(pixel(27, 97) === 255 && pixel(164, 47) === 34,
      "ordinary erase works on the uncleaned page while original 101 remains");
    get("#btnBrush").click();
    draw(163, 51, 189, 32);
    await save();
    apply().click();
    await until(() => status().startsWith("Chưa có nền đã xoá chữ"));
    await save();
    const withoutClean = (await restore()).pages[0];
    check(!withoutClean.cleanBlob && withoutClean.brushMask?.strokes.length === 1 && pixel(27, 97) === 255,
      "no-clean refusal preserves ordinary erase and the stroke");

    get('.page-thumb[data-id="keep-region"]').click();
    await until(() => get('.page-thumb[data-id="keep-region"].active') && loaded());
    if (get("#brushBar").classList.contains("hidden")) get("#btnBrush").click();
    draw(163, 51, 189, 32);
    await save();
    apply().click();
    await until(() => status().includes("vùng Giữ nguyên. Chưa thay đổi ảnh"));
    await save();
    const kept = (await restore()).pages[1];
    check(same(await decode(kept.cleanBlob), ghostBytes) && kept.regions[1].style.keep &&
      kept.brushMask?.strokes.length === 1, "Keep refusal preserves the saved raster, region, and stroke");
  }
  // Structured translation profile: UI edits stay in a draft until Apply and persist on save.
  {
    const setValue = (el, value, event = "input") => {
      el.value = value;
      el.dispatchEvent(new Event(event, { bubbles: true }));
    };
    get("#btnMenu").click();
    get("#btnProfile").click();
    check(!get("#profileModal").classList.contains("hidden"), "profile editor opens from the translate menu");
    get('[data-profile-tab="characters"]').click();
    get("#profileAddCharacter").click();
    setValue(get('#profilePane [data-char-field="name"]'), "Hùng");
    get("#profileAddCharacter").click();
    const names = [...frame.contentDocument.querySelectorAll('#profilePane [data-char-field="name"]')];
    setValue(names[1], "Lan");
    get('[data-profile-tab="address"]').click();
    get("#profileAddRule").click();
    const speakerIds = [...get('#profilePane [data-rule-field="speakerId"]').options]
      .map(option => option.value).filter(Boolean);
    setValue(get('#profilePane [data-rule-field="speakerId"]'), speakerIds[0], "change");
    const listenerIds = [...get('#profilePane [data-rule-field="listenerId"]').options]
      .map(option => option.value).filter(Boolean);
    setValue(get('#profilePane [data-rule-field="listenerId"]'), listenerIds[1], "change");
    setValue(get('#profilePane [data-rule-field="selfTerm"]'), "tớ");
    setValue(get('#profilePane [data-rule-field="addressTerm"]'), "cậu");
    setValue(get('#profilePane [data-rule-field="enforcement"]'), "locked", "change");
    get("#profileApply").click();
    await until(() => get("#profileModal").classList.contains("hidden"));
    await save();
    const saved = await restore();
    check(saved.translationProfile.characters.map(character => character.name).join(",") === "Hùng,Lan",
      "profile characters persist after save");
    check(saved.translationProfile.addressRules.length === 1 &&
      saved.translationProfile.addressRules[0].selfTerm === "tớ" &&
      saved.translationProfile.addressRules[0].addressTerm === "cậu" &&
      saved.translationProfile.addressRules[0].enforcement === "locked",
    "locked address rule persists after save");
  }
  document.querySelector("#verdict").textContent = "PASS";
} catch (error) {
  document.querySelector("#verdict").textContent = "FAIL " + (error.stack || error.message);
}
</script></body>`;

const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'");
  if (path === "/fixture-jszip.js" && zipAsset) return res.writeHead(200, {"Content-Type":"text/javascript"}).end(zipAsset);
  if (path === "/fixture") return res.writeHead(200, {"Content-Type": "text/html; charset=utf-8"}).end(fixture);
  if (!/^\/(?:index\.html|src\/[\w.-]+\.(?:js|css))$/.test(path)) return res.writeHead(404).end();
  try {
    let content = await readFile(new URL(path.slice(1), mount));
    if (path === "/index.html" && zipAsset) content = content.toString("utf8").replace("</head>", zipScript + "</head>");
    res.writeHead(200, {"Content-Type": path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "text/html; charset=utf-8"}).end(content);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const profile = await mkdtemp(join(tmpdir(), "mt-guides-"));
const browser = spawn(process.env.CHROME_BIN || "chromium", [
  "--headless", "--disable-dev-shm-usage", "--disable-background-networking",
  "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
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
    for (let i = 0; i < 200; i++) {
      const r = await cdp("Runtime.evaluate", {expression: `location.search === "?width=${width}" ? document.querySelector("#verdict")?.textContent : null`, returnByValue: true}, sessionId);
      verdict = r.result.value;
      if (verdict && verdict !== "WAIT") break;
      await wait(50);
    }
    assert.equal(verdict, "PASS", `${width}px fixture`);
  }
  console.log("Chromium desktop and narrow-layout guide, page-reset and dense TOC checks passed." + (zipAsset ? " Includes v2 project open, text edit, save, fresh reload, rotated edges, PNG and ZIP." : ""));
} finally {
  browser.kill();
  server.closeAllConnections();
  await new Promise(r => server.close(r));
  await wait(150);
  await rm(profile, {recursive: true, force: true, maxRetries: 3});
}
