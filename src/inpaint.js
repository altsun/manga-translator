import { loadOrt } from "./browser-deps.js";
import { getOrt, fetchCached, createOrtSession } from "./detector.js";
import { pathShape, rectCorners } from "./regions.js";
import { inkMaskRuns, projectInkRuns } from "./ink-mask.js";
import { flatBackgroundColor, flatPaperColor } from "./flat-paper.js";
import { applyReconstructedTexture, balloonFringePaperColor, balloonMaskPlan, balloonPaperColor, orderCleanupTargets, screentoneCleanup, sealedWhitePaperColor } from "./reconstruct-cleanup.js";
import { compositeFeathered, restoreInpaintGrain, runsWindowMask } from "./inpaint-texture.js";
import {
  cleanupCrop,
  chooseCleanup,
  detectedEraseEligible,
  fallbackEraseShape,
  shapeFor,
} from "./cleanup-policy.js";

const MODEL_URL =
  "https://huggingface.co/Liiesl/lama-manga-onnx-quant/resolve/main/lama-manga_int8.onnx";
const SIZE = 512;
const CONTEXT_PAD = 48;

let session = null;
let bytes = null;
let sessionPromise = null;

export async function ensureInpaintModel({ onProgress, force = false } = {}) {
  if (session && !force) return session;
  if (sessionPromise && !force) return sessionPromise;
  sessionPromise = (async () => {
    await loadOrt();
    const ort = getOrt();
    if (!bytes || force) {
      bytes = await fetchCached(MODEL_URL, onProgress);
    }
    onProgress?.({ phase: "init", ratio: 1 });
    session = await createSession(ort, bytes);
    onProgress?.({ phase: "ready", ratio: 1 });
    return session;
  })();
  try {
    return await sessionPromise;
  } catch (err) {
    sessionPromise = null;
    throw err;
  }
}

async function createSession(ort, modelBytes) {
  const { session } = await createOrtSession(ort, modelBytes);
  return session;
}

export function clearInpaintModel() {
  if (session?.release) {
    try {
      session.release();
    } catch {
      /* ignore */
    }
  }
  session = null;
  sessionPromise = null;
  bytes = null;
}

function newCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function clampRect(r, W, H) {
  const x = Math.max(0, Math.floor(r.x));
  const y = Math.max(0, Math.floor(r.y));
  return { x, y, w: Math.min(W - x, Math.ceil(r.w)), h: Math.min(H - y, Math.ceil(r.h)) };
}

// Vùng cần xoá để inpaint: dùng theo hình của vùng (rect/xoay/tứ giác), luôn xoá chữ gốc.
function shapeBounds(s) {
  const pts = s.kind === "poly" ? s.pts : rectCorners({ x: 0, y: 0, w: 0, h: 0, ...rectAsRect(s) });
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
function rectAsRect(s) {
  if (!s.rot) return { x: s.x, y: s.y, w: s.w, h: s.h };
  return { x: s.cx - s.w / 2, y: s.cy - s.h / 2, w: s.w, h: s.h, rot: s.rot };
}

function expand(r, p) {
  return { x: r.x - p, y: r.y - p, w: r.w + 2 * p, h: r.h + 2 * p };
}
export function inpaintRasterWindow(bounds, width, height, contextPad = CONTEXT_PAD) {
  return clampRect(expand(bounds, contextPad), width, height);
}

// Đưa cửa sổ (win) vào ảnh vuông SxS, phần trống lấp bằng lặp viền (edge replicate).
function squareFromImage(src, win, S, ox, oy) {
  const c = newCanvas(S, S);
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, win.x, win.y, win.w, win.h, ox, oy, win.w, win.h);
  const sr = S - (ox + win.w);
  const sb = S - (oy + win.h);
  if (ox > 0) ctx.drawImage(src, win.x, win.y, 1, win.h, 0, oy, ox, win.h);
  if (sr > 0) ctx.drawImage(src, win.x + win.w - 1, win.y, 1, win.h, ox + win.w, oy, sr, win.h);
  if (oy > 0) ctx.drawImage(src, win.x, win.y, win.w, 1, ox, 0, win.w, oy);
  if (sb > 0) ctx.drawImage(src, win.x, win.y + win.h - 1, win.w, 1, ox, oy + win.h, win.w, sb);
  if (ox > 0 && oy > 0) ctx.drawImage(src, win.x, win.y, 1, 1, 0, 0, ox, oy);
  if (sr > 0 && oy > 0) ctx.drawImage(src, win.x + win.w - 1, win.y, 1, 1, ox + win.w, 0, sr, oy);
  if (ox > 0 && sb > 0) ctx.drawImage(src, win.x, win.y + win.h - 1, 1, 1, 0, oy + win.h, ox, sb);
  if (sr > 0 && sb > 0)
    ctx.drawImage(src, win.x + win.w - 1, win.y + win.h - 1, 1, 1, ox + win.w, oy + win.h, sr, sb);
  return c;
}

function squareMask(shape, win, S, ox, oy) {
  const c = newCanvas(S, S);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, S, S);
  ctx.save();
  ctx.translate(ox - win.x, oy - win.y);
  ctx.fillStyle = "#fff";
  pathShape(ctx, shape);
  ctx.fill();
  ctx.restore();
  return c;
}

function resizeCanvas(src, size, smooth) {
  const c = newCanvas(size, size);
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = smooth;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, size, size);
  return c;
}

// Sparse runs already carry native-resolution grain/feather compositing in
// their tile. Other protected shapes keep the exact detector clip.
export function blendInpaintRegion(ctx, tile, win, shape, preserveBorder) {
  if (!preserveBorder || shape.kind === "runs") {
    ctx.drawImage(tile, win.x, win.y);
    return;
  }
  ctx.save();
  try {
    pathShape(ctx, shape);
    ctx.clip();
    ctx.drawImage(tile, win.x, win.y);
  } finally {
    ctx.restore();
  }
}

/**
 * Xoá chữ bằng LaMa manga int8 (input 512 cố định), theo từng cửa sổ quanh mỗi vùng.
 * Returns the original-size canvas, aggregate counts, and one reviewable
 * outcome per input region. Outcome shapes use absolute page coordinates.
 */
export async function inpaintImage(image, regions, { onProgress, contextPad = CONTEXT_PAD } = {}) {
  const W = image.naturalWidth || image.width;
  const H = image.naturalHeight || image.height;

  const output = newCanvas(W, H);
  const octx = output.getContext("2d");
  octx.drawImage(image, 0, 0);

  let skipped = 0;
  let fallback = 0;
  const targets = [];
  const protectedCrops = [];
  const outcomes = regions.map(() => ({ status: "ignored", review: false }));
  const kept = regions.filter(r => r.style?.keep).map(r => shapeBounds(shapeFor(r)));
  const intersectsKept = ({ x, y, w, h }) => kept.some(k =>
    ![k.x, k.y, k.w, k.h].every(Number.isFinite) ||
    x < k.x + k.w && x + w > k.x && y < k.y + k.h && y + h > k.y);
  for (const [regionIndex, r] of regions.entries()) {
    if (r.style?.keep || r.style?.eraseMode === "none" ||
        r.cleanupReview?.status === "kept") continue;
    const shape = shapeFor(r);
    const bb = shapeBounds(shape);
    if (bb.w < 3 || bb.h < 3) continue;
    const detectedText = r.cls === "text_bubble" || r.cls === "text_free";
    const preserveBorder = detectedText && r.style?.eraseMode === "text";
    if (!preserveBorder || !detectedEraseEligible(r)) {
      targets.push({ shape, bb, preserveBorder, regionIndex });
      outcomes[regionIndex] = { status: "pending", review: false, shape };
      continue;
    }

    const fallbackShape = r.shape === "rect" && !r.rot ? fallbackEraseShape(r) : shape;
    const cropBox = r.shape === "rect" && !r.rot ? cleanupCrop(r, W, H) : null;
    let runs = null;
    let paper = null;
    let requireSparseModel = false;
    if (cropBox && cropBox.w >= 5 && cropBox.h >= 5 && cropBox.w * cropBox.h <= 262144) {
      try {
        // Analyse beyond the tight detector edge so clipped glyph strokes are
        // not mistaken for bubble/panel artwork.
        const pixels = octx.getImageData(cropBox.x, cropBox.y, cropBox.w, cropBox.h).data;
        runs = inkMaskRuns(pixels, cropBox.w, cropBox.h, {
          inpaintFringe: true,
          focus: cropBox.focus,
          adaptivePolarity: true,
        });
        if (runs) paper = flatPaperColor(pixels, cropBox.w, cropBox.h, runs, { allowQuantized: true });
        if (!paper && !intersectsKept(cropBox)) {
          const plan = balloonMaskPlan(pixels, cropBox.w, cropBox.h, cropBox.focus, runs);
          if (plan?.ambiguousRimContact) {
            // Protect the inspected crop, not just the detector region: the
            // refused component may extend beyond its proposed erase shape.
            protectedCrops.push(cropBox);
            skipped++;
            outcomes[regionIndex] = { status: "skipped", review: true, reason: "legacy-conflict" };
            continue;
          }
          const balloon = r.cls === "text_bubble" && r.bubble;
          const sealed = plan?.runs && !plan.needsLegacy && !plan.legacyConflict &&
            sealedWhitePaperColor(pixels, cropBox.w, cropBox.h, plan.runs);
          if (balloon && plan?.needsLegacy) {
            // Never publish a known partial cleanup, or trade missing text
            // for artwork damage to obtain a successful region count.
            if (plan.legacyConflict) {
              skipped++;
              outcomes[regionIndex] = { status: "skipped", review: true, reason: "legacy-conflict" };
              continue;
            }
            requireSparseModel = true;
          } else if (plan?.runs && (balloon || sealed)) {
            runs = plan.runs;
            if (balloon) {
              paper = balloonPaperColor(pixels, cropBox.w, cropBox.h, runs);
              if (!paper && !plan.legacyConflict) {
                paper = balloonFringePaperColor(pixels, cropBox.w, cropBox.h, runs);
              }
            }
            paper ||= sealed;
          }
        }
      } catch {
        // An unreadable sparse-mask sample still has a bounded geometric fallback.
      }
    }

    if (!paper && !requireSparseModel && cropBox) {
      const sample = cleanupCrop(r, W, H, 12);
      if (sample && sample.w * sample.h <= 262144 && !intersectsKept(sample)) {
        try {
          const original = octx.getImageData(sample.x, sample.y, sample.w, sample.h).data;
          const sparse = runs && { x: cropBox.x - sample.x, y: cropBox.y - sample.y, runs };
          const texture = screentoneCleanup(original, sample.w, sample.h, sample.focus, sparse);
          if (texture) {
            targets.push({ sample, original, texture, regionIndex });
            outcomes[regionIndex] = { status: "pending", review: false };
            continue;
          }
        } catch {
          // Ambiguous or unreadable screentone remains on the existing path.
        }
      }
    }

    const choice = chooseCleanup(runs, fallbackShape);
    if (choice.kind === "runs") {
      const sparseBox = { x: cropBox.x, y: cropBox.y, w: cropBox.w, h: cropBox.h };
      targets.push({
        shape: { kind: "runs", ...sparseBox, runs: choice.runs },
        bb: sparseBox,
        preserveBorder: true,
        paper,
        regionIndex,
      });
      outcomes[regionIndex] = { status: "pending", review: false, shape: targets.at(-1).shape };
    } else if (choice.kind === "fallback") {
      let fallbackPaper = null;
      if (choice.shape.kind === "rect" && !choice.shape.rot) {
        const paperBox = clampRect(choice.shape, W, H);
        if (paperBox.w >= 8 && paperBox.h >= 8) {
          try {
            const fallbackPixels = octx.getImageData(
              paperBox.x, paperBox.y, paperBox.w, paperBox.h,
            ).data;
            fallbackPaper = flatBackgroundColor(fallbackPixels, paperBox.w, paperBox.h);
          } catch {
            // Textured fallback regions continue through LaMa.
          }
        }
      }
      targets.push({
        shape: choice.shape,
        bb: shapeBounds(choice.shape),
        preserveBorder: true,
        paper: fallbackPaper,
        fallback: true,
        regionIndex,
      });
      outcomes[regionIndex] = {
        status: "pending", review: true, reason: "fallback-mask", shape: choice.shape,
      };
      fallback++;
    } else {
      skipped++;
      outcomes[regionIndex] = { status: "skipped", review: true, reason: "no-supported-mask" };
    }
  }
  if (!targets.length) return { canvas: output, processed: 0, skipped, flat: 0, fallback, outcomes };
  let processed = 0;
  let flat = 0;
  let sess;
  let reconstructed = 0;
  let textureOwnership;
  const ordered = orderCleanupTargets(targets);

  for (let i = 0; i < ordered.length; i++) {
    const {
      shape, bb, preserveBorder, paper, sample, original, texture,
      regionIndex, fallback: isFallback,
    } = ordered[i];
    const outcome = outcomes[regionIndex];
    // All refusal decisions are known before any rendering. Check each
    // route's full write envelope, not the shape's nominal detector box.
    const win = texture || paper ? null : clampRect(expand(bb, contextPad), W, H);
    const footprint = texture ? sample : paper ? expand(bb, 1) : win;
    if (protectedCrops.length && protectedCrops.some(({ x, y, w, h }) =>
        ![footprint.x, footprint.y, footprint.w, footprint.h].every(Number.isFinite) ||
        footprint.x < x + w && footprint.x + footprint.w > x &&
        footprint.y < y + h && footprint.y + footprint.h > y)) {
      skipped++;
      if (isFallback) fallback--;
      if (outcome) {
        delete outcome.shape;
        Object.assign(outcome, { status: "skipped", review: true, reason: "legacy-conflict" });
      }
      continue;
    }
    if (texture) {
      const current = octx.getImageData(sample.x, sample.y, sample.w, sample.h);
      textureOwnership ??= new Uint8Array(W * H);
      applyReconstructedTexture(current.data, original, texture, textureOwnership, sample, W);
      octx.putImageData(current, sample.x, sample.y);
      reconstructed++;
      processed++;
      if (outcome) outcome.status = "texture";
      onProgress?.({ phase: "inpaint", ratio: (i + 1) / targets.length });
      continue;
    }
    if (paper) {
      octx.save();
      try {
        octx.fillStyle = `rgb(${paper.join(", ")})`;
        pathShape(octx, shape);
        octx.fill();
      } finally {
        octx.restore();
      }
      flat++;
      processed++;
      if (outcome) outcome.status = isFallback ? "fallback" : "flat";
      onProgress?.({ phase: "inpaint", ratio: (i + 1) / targets.length });
      continue;
    }
    if (win.w <= 0 || win.h <= 0) {
      skipped++;
      if (outcome) Object.assign(outcome, { status: "skipped", review: true, reason: "invalid-window" });
      continue;
    }
    const S = Math.max(64, Math.max(win.w, win.h));
    const ox = Math.floor((S - win.w) / 2);
    const oy = Math.floor((S - win.h) / 2);

    const n = SIZE * SIZE;
    let mask;
    if (shape.kind === "runs") {
      mask = projectInkRuns(shape.runs, S, shape.x + ox - win.x, shape.y + oy - win.y, SIZE);
    } else {
      const sqMask = squareMask(shape, win, S, ox, oy);
      const md = resizeCanvas(sqMask, SIZE, false).getContext("2d").getImageData(0, 0, SIZE, SIZE).data;
      mask = new Uint8Array(n);
      for (let p = 0; p < n; p++) mask[p] = md[p * 4] > 127 ? 1 : 0;
      if (!mask.includes(1)) mask = null;
    }
    if (!mask) {
      skipped++;
      if (outcome) Object.assign(outcome, { status: "skipped", review: true, reason: "empty-model-mask" });
      continue;
    }

    sess ??= await ensureInpaintModel({ onProgress });
    const ort = getOrt();
    const sqImg = squareFromImage(image, win, S, ox, oy);
    const img512 = resizeCanvas(sqImg, SIZE, true);
    const id = img512.getContext("2d").getImageData(0, 0, SIZE, SIZE).data;
    const input = new Float32Array(4 * n);
    for (let p = 0; p < n; p++) {
      const mk = mask[p];
      const inv = 1 - mk;
      input[p] = (id[p * 4] / 255) * inv;
      input[n + p] = (id[p * 4 + 1] / 255) * inv;
      input[2 * n + p] = (id[p * 4 + 2] / 255) * inv;
      input[3 * n + p] = mk;
    }

    const tensor = new ort.Tensor("float32", input, [1, 4, SIZE, SIZE]);
    const out = await sess.run({ [sess.inputNames[0]]: tensor });
    const res = out[sess.outputNames[0]].data; // 3*SIZE*SIZE

    const outCanvas = newCanvas(SIZE, SIZE);
    const octx2 = outCanvas.getContext("2d");
    const oimg = octx2.createImageData(SIZE, SIZE);
    for (let p = 0; p < n; p++) {
      oimg.data[p * 4] = Math.max(0, Math.min(255, res[p] * 255));
      oimg.data[p * 4 + 1] = Math.max(0, Math.min(255, res[n + p] * 255));
      oimg.data[p * 4 + 2] = Math.max(0, Math.min(255, res[2 * n + p] * 255));
      oimg.data[p * 4 + 3] = 255;
    }
    octx2.putImageData(oimg, 0, 0);

    // 512 -> S -> cắt đúng cửa sổ
    const sqOut = newCanvas(S, S);
    sqOut.getContext("2d").drawImage(outCanvas, 0, 0, S, S);
    const winRes = newCanvas(win.w, win.h);
    winRes
      .getContext("2d")
      .drawImage(sqOut, ox, oy, win.w, win.h, 0, 0, win.w, win.h);

    if (shape.kind === "runs") {
      const nativeMask = runsWindowMask(shape, win);
      const native = newCanvas(win.w, win.h);
      const nativeCtx = native.getContext("2d", { willReadFrequently: true });
      nativeCtx.drawImage(image, win.x, win.y, win.w, win.h, 0, 0, win.w, win.h);
      const original = nativeCtx.getImageData(0, 0, win.w, win.h).data;
      const tileCtx = winRes.getContext("2d", { willReadFrequently: true });
      const modeled = tileCtx.getImageData(0, 0, win.w, win.h);
      const grained = nativeMask && restoreInpaintGrain(modeled.data, original, nativeMask, win.w, win.h);
      // A later context window can cover an earlier repaired glyph. Keep the
      // accumulated output where this tile has no weight; use the untouched
      // source above only for sampling grain.
      const current = octx.getImageData(win.x, win.y, win.w, win.h).data;
      const composite = grained && compositeFeathered(
        current, grained, nativeMask, win.w, win.h, { feather: 1 },
      );
      if (!composite) {
        skipped++;
        if (outcome) Object.assign(outcome, { status: "skipped", review: true, reason: "composite-failed" });
        continue;
      }
      modeled.data.set(composite);
      tileCtx.putImageData(modeled, 0, 0);
    } else {
      // Keep the existing soft blend and exact clip for non-sparse shapes.
      const feath = newCanvas(win.w, win.h);
      const fctx = feath.getContext("2d");
      fctx.filter = "blur(4px)";
      fctx.fillStyle = "#fff";
      fctx.save();
      fctx.translate(-win.x, -win.y);
      pathShape(fctx, shape);
      fctx.fill();
      fctx.restore();
      fctx.filter = "none";

      const wctx = winRes.getContext("2d");
      wctx.globalCompositeOperation = "destination-in";
      wctx.drawImage(feath, 0, 0);
      wctx.globalCompositeOperation = "source-over";
    }

    blendInpaintRegion(octx, winRes, win, shape, preserveBorder);
    processed++;
    if (outcome) outcome.status = isFallback ? "fallback" : "model";
    onProgress?.({ phase: "inpaint", ratio: (i + 1) / targets.length });
  }

  for (const r of regions) {
    const keptShape = r.cleanupReview?.status === "kept"
      ? (r.cleanupReview.shape ?? shapeFor(r)) : null;
    if (!keptShape) continue;
    octx.save();
    try {
      pathShape(octx, keptShape);
      octx.clip();
      octx.globalCompositeOperation = "copy";
      octx.drawImage(image, 0, 0);
    } finally {
      octx.restore();
    }
  }
  for (const outcome of outcomes) {
    if (outcome.status !== "fallback" || !outcome.shape) continue;
    const bb = shapeBounds(outcome.shape);
    const x = Math.max(0, Math.floor(bb.x));
    const y = Math.max(0, Math.floor(bb.y));
    const right = Math.min(W, Math.ceil(bb.x + bb.w));
    const bottom = Math.min(H, Math.ceil(bb.y + bb.h));
    const w = right - x, h = bottom - y;
    if (w < 1 || h < 1) {
      outcome.applied = false;
      continue;
    }
    const output = octx.getImageData(x, y, w, h).data;
    const originalCanvas = newCanvas(w, h);
    originalCanvas.getContext("2d").drawImage(image, x, y, w, h, 0, 0, w, h);
    const original = originalCanvas.getContext("2d").getImageData(0, 0, w, h).data;
    const maskCanvas = newCanvas(w, h);
    const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
    if (!maskCtx.canvas) continue;
    const previousFill = maskCtx.fillStyle;
    maskCtx.fillStyle = "#fff";
    let local = outcome.shape;
    if (local.kind === "runs") local = { ...local, x: local.x - x, y: local.y - y };
    else if (local.kind === "poly") local = { ...local, pts: local.pts.map(([px, py]) => [px - x, py - y]) };
    else if (local.rot) local = { ...local, cx: local.cx - x, cy: local.cy - y };
    else local = { ...local, x: local.x - x, y: local.y - y };
    pathShape(maskCtx, local);
    maskCtx.fill();
    const mask = maskCtx.getImageData(0, 0, w, h).data;
    maskCtx.fillStyle = previousFill;
    let visible = false;
    for (let p = 0; p < w * h; p++) {
      if (!mask[p * 4 + 3]) continue;
      const k = p * 4;
      if (output[k] !== original[k] || output[k + 1] !== original[k + 1] ||
          output[k + 2] !== original[k + 2] || output[k + 3] !== original[k + 3]) {
        visible = true;
        break;
      }
    }
    if (!visible) outcome.applied = false;
  }
  onProgress?.({ phase: "done", ratio: 1 });
  return { canvas: output, processed, skipped, flat, fallback, reconstructed, outcomes };
}

// Inpaint theo mask raster (cọ tẩy): xoá đúng vùng đã tô.
export async function inpaintRaster(image, maskCanvas, { onProgress, contextPad = CONTEXT_PAD } = {}) {
  const sess = await ensureInpaintModel({ onProgress });
  const ort = getOrt();
  const inName = sess.inputNames[0];
  const outName = sess.outputNames[0];
  const W = image.naturalWidth || image.width;
  const H = image.naturalHeight || image.height;

  const md = maskCanvas.getContext("2d").getImageData(0, 0, W, H).data;
  let minx = W;
  let miny = H;
  let maxx = -1;
  let maxy = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (md[(y * W + x) * 4] > 127) {
        if (x < minx) minx = x;
        if (x > maxx) maxx = x;
        if (y < miny) miny = y;
        if (y > maxy) maxy = y;
      }
    }
  }
  if (maxx < 0) return null;
  const bb = { x: minx, y: miny, w: maxx - minx + 1, h: maxy - miny + 1 };
  const win = inpaintRasterWindow(bb, W, H, contextPad);
  const S = Math.max(64, Math.max(win.w, win.h));
  const ox = Math.floor((S - win.w) / 2);
  const oy = Math.floor((S - win.h) / 2);

  const sqImg = squareFromImage(image, win, S, ox, oy);
  const sqMask = newCanvas(S, S);
  const mctx = sqMask.getContext("2d");
  mctx.fillStyle = "#000";
  mctx.fillRect(0, 0, S, S);
  mctx.drawImage(maskCanvas, win.x, win.y, win.w, win.h, ox, oy, win.w, win.h);

  const img512 = resizeCanvas(sqImg, SIZE, true);
  const mask512 = resizeCanvas(sqMask, SIZE, false);
  const id = img512.getContext("2d").getImageData(0, 0, SIZE, SIZE).data;
  const mdd = mask512.getContext("2d").getImageData(0, 0, SIZE, SIZE).data;
  const n = SIZE * SIZE;
  const input = new Float32Array(4 * n);
  for (let p = 0; p < n; p++) {
    const mk = mdd[p * 4] > 127 ? 1 : 0;
    const inv = 1 - mk;
    input[p] = (id[p * 4] / 255) * inv;
    input[n + p] = (id[p * 4 + 1] / 255) * inv;
    input[2 * n + p] = (id[p * 4 + 2] / 255) * inv;
    input[3 * n + p] = mk;
  }
  onProgress?.({ phase: "inpaint", ratio: 0.3 });
  const out = await sess.run({ [inName]: new ort.Tensor("float32", input, [1, 4, SIZE, SIZE]) });
  const res = out[outName].data;

  const outCanvas = newCanvas(SIZE, SIZE);
  const octx2 = outCanvas.getContext("2d");
  const oimg = octx2.createImageData(SIZE, SIZE);
  for (let p = 0; p < n; p++) {
    oimg.data[p * 4] = Math.max(0, Math.min(255, res[p] * 255));
    oimg.data[p * 4 + 1] = Math.max(0, Math.min(255, res[n + p] * 255));
    oimg.data[p * 4 + 2] = Math.max(0, Math.min(255, res[2 * n + p] * 255));
    oimg.data[p * 4 + 3] = 255;
  }
  octx2.putImageData(oimg, 0, 0);

  const sqOut = newCanvas(S, S);
  sqOut.getContext("2d").drawImage(outCanvas, 0, 0, S, S);
  const winRes = newCanvas(win.w, win.h);
  winRes.getContext("2d").drawImage(sqOut, ox, oy, win.w, win.h, 0, 0, win.w, win.h);

  const feath = newCanvas(win.w, win.h);
  const fctx = feath.getContext("2d");
  fctx.filter = "blur(4px)";
  fctx.drawImage(maskCanvas, win.x, win.y, win.w, win.h, 0, 0, win.w, win.h);
  fctx.filter = "none";
  const wctx = winRes.getContext("2d");
  wctx.globalCompositeOperation = "destination-in";
  wctx.drawImage(feath, 0, 0);
  wctx.globalCompositeOperation = "source-over";

  const output = newCanvas(W, H);
  const octx = output.getContext("2d");
  octx.drawImage(image, 0, 0);
  octx.drawImage(winRes, win.x, win.y);
  onProgress?.({ phase: "done", ratio: 1 });
  return output;
}
