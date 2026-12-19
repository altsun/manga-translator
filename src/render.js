import {
  fitText,
  fontString,
  eraseShape,
  pathShape,
  regionSize,
  regionAngleDeg,
  regionBounds,
  effectiveTextSize,
  pageTranslationPlacement,
  regionTextTransform,
} from "./regions.js";

import { detectedInkFill, usesDetectedInk } from "./detected-fill.js";
import { planTableTitleLayouts } from "./table-title-layout.js";
import { nestedLabelDuplicates } from "./nested-labels.js";
import { cleanupCrop } from "./cleanup-policy.js";
import { balloonLayoutBox } from "./reconstruct-cleanup.js";
import { paperNumberRegion, repairPaperGhostPixels } from "./paper-ghost.js";

let measureCtx = null;
function getMeasureCtx() {
  if (!measureCtx) {
    const c = document.createElement("canvas");
    c.width = 8;
    c.height = 8;
    measureCtx = c.getContext("2d");
  }
  return measureCtx;
}

export function computeLayout(region, preferredSize) {
  const ctx = getMeasureCtx();
  const { w: width, h: height } = regionSize(region);
  const { w, h } = balloonLayoutBox(region, width, height);
  const s = region.style || {};
  const text = `${s.prefix || ""}${region.text || ""}${s.suffix || ""}`;
  const size = effectiveTextSize(region, preferredSize);
  const textTransform = regionTextTransform(region);
  const style = { ...s, textTransform, ...(size === s.size ? {} : { size }) };
  const inset = fitText(ctx, text, w, h, style);
  return inset.overflow && (w !== width || h !== height)
    ? fitText(ctx, text, width, height, style)
    : inset;
}

export function tableTitleLayouts(regions, page, preferredSize) {
  return planTableTitleLayouts(getMeasureCtx, regions, page, preferredSize);
}

function regionFills(regions, width, height, readPixels) {
  // Build selections from the original, independent of prior overlapping fills.
  return regions.flatMap((r) => {
    const shape = usesDetectedInk(r) ? detectedInkFill(r, width, height, readPixels) : eraseShape(r);
    if (!shape) return [];
    return [{ shape, color: r.style.fillColor || "#ffffff",
      feather: shape.kind === "runs" ? 0 : r.style.feather || 0 }];
  });
}

function drawMasks(ctx, regions, readPixels) {
  for (const { shape: s, color, feather } of regionFills(
    regions, ctx.canvas.width, ctx.canvas.height, readPixels,
  )) {
    if (feather > 0) ctx.filter = `blur(${feather}px)`;
    ctx.fillStyle = color;
    if (s.kind === "poly" || s.kind === "runs") {
      pathShape(ctx, s);
      ctx.fill();
    } else if (s.rot) {
      ctx.save();
      ctx.translate(s.cx, s.cy);
      ctx.rotate((s.rot * Math.PI) / 180);
      ctx.fillRect(-s.w / 2, -s.h / 2, s.w, s.h);
      ctx.restore();
    } else {
      ctx.fillRect(s.x, s.y, s.w, s.h);
    }
    if (feather > 0) ctx.filter = "none";
  }
}


function rectanglePath(x, y, w, h) {
  return `M${x} ${y}h${w}v${h}h${-w}z`;
}

export function paintOverlayFills(layer, image, regions) {
  const W = image.naturalWidth || image.width;
  const H = image.naturalHeight || image.height;
  let sample;
  const fills = regionFills(regions, W, H, (x, y, w, h) => {
    sample ??= document.createElement("canvas");
    sample.width = w;
    sample.height = h;
    const reader = sample.getContext("2d");
    reader.drawImage(image, x, y, w, h, 0, 0, w, h);
    return reader.getImageData(0, 0, w, h).data;
  });
  const shapes = fills.map(({ shape: s, color, feather }) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    let d;
    if (s.kind === "runs") {
      d = s.runs.map(([x, y, w]) => rectanglePath(s.x + x, s.y + y, w, 1)).join("");
    } else if (s.kind === "poly") {
      d = `M${s.pts.map(([x, y]) => `${x} ${y}`).join("L")}z`;
    } else if (s.rot) {
      d = rectanglePath(-s.w / 2, -s.h / 2, s.w, s.h);
      path.setAttribute("transform", `translate(${s.cx} ${s.cy}) rotate(${s.rot})`);
    } else {
      d = rectanglePath(s.x, s.y, s.w, s.h);
    }
    path.setAttribute("d", d);
    path.setAttribute("fill", color);
    if (feather > 0) path.style.filter = `blur(${feather}px)`;
    return path;
  });
  layer.replaceChildren(...shapes);
}

function drawRegionText(ctx, region, layout, c, frame = regionSize(region)) {
  if (!c || !region.text || region.style.keep) return;
  const { size, lines, lh } = layout;
  const style = region.style;
  const { w, h } = frame;
  const align = frame.align ?? style.align;
  const ang = (regionAngleDeg(region) * Math.PI) / 180;

  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(ang);
  if (c.scale !== 1) ctx.scale(c.scale, c.scale);
  if (style.autoFit) {
    ctx.beginPath();
    ctx.rect(-w / 2, -h / 2, w, h);
    ctx.clip();
  }
  ctx.font = fontString(style, size);
  ctx.textBaseline = "middle";
  ctx.textAlign = align === "left" ? "left" : align === "right" ? "right" : "center";

  const total = lines.length * lh;
  let y0;
  if (style.valign === "top") y0 = -h / 2 + lh / 2;
  else if (style.valign === "bottom") y0 = h / 2 - total + lh / 2;
  else y0 = (h - total) / 2 - h / 2 + lh / 2;
  const x = align === "left" ? -w / 2 + 2 : align === "right" ? w / 2 - 2 : 0;

  for (let i = 0; i < lines.length; i++) {
    const y = y0 + i * lh;
    if (style.outline && style.outlineWidth > 0) {
      ctx.lineWidth = style.outlineWidth;
      ctx.strokeStyle = style.outlineColor || "#ffffff";
      ctx.lineJoin = "round";
      ctx.strokeText(lines[i], x, y);
    }
    ctx.fillStyle = style.color || "#111111";
    ctx.fillText(lines[i], x, y);
  }
  ctx.restore();
}

function restoreKept(ctx, r, originalImage) {
  const b = regionBounds(r);
  ctx.save();
  const s = eraseShape({ ...r, style: { ...r.style, keep: false, eraseMode: "text" } });
  if (s) {
    pathShape(ctx, s);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(b.x, b.y, b.w, b.h);
    ctx.clip();
  }
  ctx.drawImage(originalImage, b.x, b.y, b.w, b.h, b.x, b.y, b.w, b.h);
  ctx.restore();
}

// Older saved clean layers can retain a residue of source page numbers. Repair
// only source-glyph pixels inside verified flat-paper crops, immediately
// before translated typesetting, so existing projects preview and export
// cleanly without rewriting their stored rasters or touching artwork.
function repairPaperNumberGhosts(ctx, originalImage, regions) {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  let sample = null;
  let sampleCtx = null;
  for (const region of regions) {
    if (!paperNumberRegion(region)) continue;
    const crop = cleanupCrop(region, width, height);
    if (!crop || crop.w * crop.h > 262144) continue;
    try {
      if (!sample) {
        sample = document.createElement("canvas");
        sampleCtx = sample.getContext("2d", { willReadFrequently: true });
      }
      if (!sampleCtx) return;
      if (sample.width !== crop.w) sample.width = crop.w;
      if (sample.height !== crop.h) sample.height = crop.h;
      sampleCtx.clearRect(0, 0, crop.w, crop.h);
      sampleCtx.drawImage(
        originalImage, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h,
      );
      const original = sampleCtx.getImageData(0, 0, crop.w, crop.h).data;
      const clean = ctx.getImageData(crop.x, crop.y, crop.w, crop.h).data;
      const repaired = repairPaperGhostPixels(original, clean, crop.w, crop.h, crop.focus);
      if (!repaired) continue;
      const output = ctx.createImageData(crop.w, crop.h);
      output.data.set(repaired);
      ctx.putImageData(output, crop.x, crop.y);
    } catch {
      // An unreadable or restricted crop keeps the saved clean raster intact.
    }
  }
}

// Canvas dimensions and getContext() can both succeed even when the backing
// raster cannot be drawn (browser size limits or memory pressure).
export function pageCanvasContext(canvas, width, height) {
  const message = `Trình duyệt không tạo được khung ảnh ${width}×${height}px.`;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) throw new Error(message);
  try {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx || canvas.width !== width || canvas.height !== height || ctx.isContextLost?.()) throw new Error(message);
    const sample = ctx.createImageData(1, 1);
    sample.data[3] = 255;
    ctx.putImageData(sample, 0, 0);
    if (ctx.getImageData(0, 0, 1, 1).data[3] !== 255) throw new Error(message);
    ctx.clearRect(0, 0, 1, 1);
    return ctx;
  } catch (cause) {
    throw new Error(message, { cause });
  }
}

export function assertPageCanvasAlive(ctx, width, height) {
  if (ctx.isContextLost?.()) throw new Error(`Trình duyệt đã mất khung ảnh ${width}×${height}px.`);
}

export function renderPage(image, regions, { skipErase = false, originalImage = null, preferredSize } = {}) {
  // Region coordinates always refer to the decoded original page. A legacy
  // archive can carry a full-page cleaned raster with a different resolution.
  const pageImage = originalImage ?? image;
  const W = pageImage.naturalWidth || pageImage.width;
  const H = pageImage.naturalHeight || pageImage.height;
  const canvas = document.createElement("canvas");
  const ctx = pageCanvasContext(canvas, W, H);
  ctx.drawImage(image, 0, 0, W, H);

  // Nếu nền đã xoá chữ (inpaint): khôi phục lại vùng "giữ nguyên" từ ảnh gốc.
  if (skipErase && originalImage) {
    for (const r of regions) {
      if (!r.style?.keep) continue;
      restoreKept(ctx, r, originalImage);
    }
    repairPaperNumberGhosts(ctx, originalImage, regions);
  }

  if (!skipErase) drawMasks(ctx, regions, (x, y, w, h) => ctx.getImageData(x, y, w, h).data);
  const page = { width: W, height: H };
  const hidden = nestedLabelDuplicates(regions);
  const titles = tableTitleLayouts(regions.filter(r => !hidden.has(r)), page, preferredSize);
  for (const r of regions) {
    if (!r.text || r.style.keep || hidden.has(r)) continue;
    const title = titles.get(r);
    if (title?.fragments) {
      for (const fragment of title.fragments) drawRegionText(ctx, r, fragment.layout, fragment.placement, fragment);
    } else {
      drawRegionText(ctx, r, title?.layout ?? computeLayout(r, preferredSize),
        title?.placement ?? pageTranslationPlacement(r, page), title);
    }
  }
  assertPageCanvasAlive(ctx, W, H);
  return canvas;
}

export async function exportPageBlob(image, regions, { type = "image/png", quality, skipErase = false, originalImage = null, preferredSize } = {}) {
  const canvas = renderPage(image, regions, { skipErase, originalImage, preferredSize });
  let blob;
  try {
    blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  } catch (cause) {
    throw new Error(`Không mã hóa được ảnh ${canvas.width}×${canvas.height}px.`, { cause });
  }
  if (!blob?.size || blob.type !== type) {
    throw new Error(`Không mã hóa được ảnh ${canvas.width}×${canvas.height}px.`);
  }
  return blob;
}

export function makeThumb(image, maxWidth = 120) {
  const W = image.naturalWidth || image.width;
  const H = image.naturalHeight || image.height;
  const scale = Math.min(1, maxWidth / W);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(W * scale));
  canvas.height = Math.max(1, Math.round(H * scale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}
