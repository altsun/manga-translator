import { uiTemplate } from "./ui-locale.js";
import {
  AUTO_FIT_HYPHEN_RATIO,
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
import { containment } from "./util.js";

import { detectedInkFill, usesDetectedInk } from "./detected-fill.js";
import { planTableTitleLayouts } from "./table-title-layout.js";
import { nestedLabelDuplicates } from "./nested-labels.js";
import { cleanupCrop } from "./cleanup-policy.js";
import { shapeFor } from "./cleanup-policy.js";
import { balloonLayoutBox } from "./reconstruct-cleanup.js";
import { paperNumberRegion, repairPaperGhostPixels } from "./paper-ghost.js";
import { isValidCleanupReviewShape } from "./cleanup-review.js";

let measureCtx = null;
let overlayMaskSerial = 0;
function getMeasureCtx() {
  if (!measureCtx) {
    const c = document.createElement("canvas");
    c.width = 8;
    c.height = 8;
    measureCtx = c.getContext("2d");
  }
  return measureCtx;
}

function cleanupProtectedShapes(regions) {
  const protectedShapes = [];
  for (const region of regions || []) {
    const decision = region?.cleanupReview;
    if (decision?.status !== "kept" &&
        !(decision?.status === "pending" && decision.applied !== true)) continue;
    const shape = isValidCleanupReviewShape(decision.shape)
      ? decision.shape : shapeFor(region);
    if (shape) protectedShapes.push(shape);
  }
  return protectedShapes;
}

function appendShapePath(ctx, shape) {
  if (shape.kind === "runs") {
    for (const [x, y, w] of shape.runs) ctx.rect(shape.x + x, shape.y + y, w, 1);
  } else if (shape.kind === "poly") {
    shape.pts.forEach((point, index) => index
      ? ctx.lineTo(point[0], point[1]) : ctx.moveTo(point[0], point[1]));
    ctx.closePath();
  } else if (shape.rot) {
    ctx.save();
    ctx.translate(shape.cx, shape.cy);
    ctx.rotate((shape.rot * Math.PI) / 180);
    ctx.rect(-shape.w / 2, -shape.h / 2, shape.w, shape.h);
    ctx.restore();
  } else {
    ctx.rect(shape.x, shape.y, shape.w, shape.h);
  }
}

function shapeSvgPath(shape, fill) {
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  let d;
  if (shape.kind === "runs") {
    d = shape.runs.map(([x, y, w]) => rectanglePath(shape.x + x, shape.y + y, w, 1)).join("");
  } else if (shape.kind === "poly") {
    d = `M${shape.pts.map(([x, y]) => `${x} ${y}`).join("L")}z`;
  } else if (shape.rot) {
    d = rectanglePath(-shape.w / 2, -shape.h / 2, shape.w, shape.h);
    path.setAttribute("transform", `translate(${shape.cx} ${shape.cy}) rotate(${shape.rot})`);
  } else {
    d = rectanglePath(shape.x, shape.y, shape.w, shape.h);
  }
  path.setAttribute("d", d);
  path.setAttribute("fill", fill);
  return path;
}

function contourEligible(region, width, height) {
  const { style, bubble } = region;
  if (region.cls !== "text_bubble" || !bubble || region.shape !== "rect" ||
      region.rot || region.translationPosition || !style?.autoFit || style.keep ||
      style.outline || (style.align && style.align !== "center") ||
      style.manualStyleKeys?.includes("size") ||
      ![region.x, region.y, width, height, bubble.x, bubble.y, bubble.w, bubble.h]
        .every(Number.isFinite) ||
      width <= 0 || height <= 0 || bubble.w <= 0 || bubble.h <= 0) return false;
  return true;
}

function balloonTextContour(region, width, height) {
  if (!contourEligible(region, width, height) ||
      width < 28 || height < 24 || width * 100 < region.bubble.w * 85) return null;
  const { bubble } = region;
  const insetX = Math.max(4, Math.round(bubble.w * 0.08));
  const insetY = Math.max(4, Math.round(bubble.h * 0.08));
  const rx = (Math.min(width, bubble.w) - 2 * insetX) / 2;
  const ry = (bubble.h - 2 * insetY) / 2;
  const cx = bubble.x + bubble.w / 2 - (region.x + width / 2);
  const cy = bubble.y + bubble.h / 2 - (region.y + height / 2);
  if (rx < 4 || ry < 4 || Math.abs(cx) >= rx || Math.abs(cy) >= ry) return null;
  return { rx, ry, cx, cy, frameH: height };
}

// A translated line can be much longer than its source text box. When automatic
// fitting becomes too small, this returns a display-only frame for the inner
// balloon area. Source geometry, cleanup masks and guides stay untouched.
function balloonExpansionFrame(region, width, height) {
  if (!contourEligible(region, width, height)) return null;
  const { bubble } = region;
  if (containment(region, bubble) < 0.9) return null;
  const insetX = Math.max(4, Math.round(bubble.w * 0.08));
  const insetY = Math.max(4, Math.round(bubble.h * 0.08));
  const w = bubble.w - 2 * insetX;
  const h = bubble.h - 2 * insetY;
  if (w < 16 || h < 16 || w * h <= width * height) return null;
  return { x: bubble.x + insetX, y: bubble.y + insetY, w, h };
}

// The frame is a property of the computed layout, never of the stored region.
export function layoutFrameRegion(region, layout) {
  const frame = layout?.frame;
  if (!frame || ![frame.x, frame.y, frame.w, frame.h].every(Number.isFinite) ||
      frame.w <= 0 || frame.h <= 0) return region;
  return { ...region, x: frame.x, y: frame.y, w: frame.w, h: frame.h };
}

// Bound the rendered writing rectangle after page clamping, scaling and rotation.
function placedFrameBounds(region, frame, placement) {
  if (!placement) return null;
  const angle = regionAngleDeg(region) * Math.PI / 180;
  const w = placement.scale * (Math.abs(Math.cos(angle)) * frame.w + Math.abs(Math.sin(angle)) * frame.h);
  const h = placement.scale * (Math.abs(Math.sin(angle)) * frame.w + Math.abs(Math.cos(angle)) * frame.h);
  return { x: placement.x - w / 2, y: placement.y - h / 2, w, h };
}

function finiteFrame(box) {
  return box && [box.x, box.y, box.w, box.h, box.x + box.w, box.y + box.h]
    .every(Number.isFinite) && box.w > 0 && box.h > 0;
}

function overlaps(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w &&
    a.y < b.y + b.h && b.y < a.y + a.h;
}

// A page-wide conservative reservation: source, placed writing frame (including
// table fragments), and possible balloon expansion all reserve their pixels.
// Kept/untranslated source boxes still reserve space; unknown/unbounded fixed-
// size Canvas text disables expansion, even when its stored box is distant.
function expansionReservations(region, page, titles) {
  if (!Array.isArray(page.regions) || !page.regions.includes(region)) return null;
  const boxes = [];
  const add = box => finiteFrame(box) && (boxes.push(box), true);
  for (const other of page.regions) {
    if (other === region) continue;
    if (!add(regionBounds(other))) return null;
    if (other.style?.keep || !other.text) continue;
    if (!other.style?.autoFit) return null;
    const title = titles?.get(other);
    const parts = title?.fragments ?? (title ? [title] : []);
    if (parts.length) {
      if (parts.some(part => !add(placedFrameBounds(other, part, part.placement)))) return null;
    } else {
      if (!add(placedFrameBounds(other, regionSize(other), pageTranslationPlacement(other, page)))) return null;
      const size = regionSize(other);
      const possible = balloonExpansionFrame(other, size.w, size.h);
      if (possible && !add(placedFrameBounds(other, possible,
        pageTranslationPlacement(layoutFrameRegion(other, { frame: possible }), page)))) return null;
    }
  }
  return boxes;
}

function expansionClear(region, frame, page, reservations) {
  const projected = layoutFrameRegion(region, { frame });
  const candidate = placedFrameBounds(region, frame, pageTranslationPlacement(projected, page));
  return finiteFrame(candidate) && reservations.every(box => !overlaps(candidate, box));
}

// Bounded partition of the trusted inset rectangle around the original source
// center. Every emitted rectangle is a subset of the inset and disjoint from
// every reservation. On an unknown box or exhausted search, refuse partial
// expansion. Sorting makes the result independent of page-region order.
const MAX_PARTIAL_RESERVATIONS = 128;
const MAX_PARTIAL_FRAMES = 24;
const MAX_PARTIAL_FITS = 8;
export function partialBalloonFrames(inset, anchor, sourceArea, reservations) {
  if (!finiteFrame(inset) || !anchor || ![anchor.x, anchor.y, sourceArea].every(Number.isFinite) ||
      sourceArea <= 0 || !Array.isArray(reservations) ||
      reservations.length > MAX_PARTIAL_RESERVATIONS || reservations.some(box => !finiteFrame(box))) return [];
  const containsAnchor = box => anchor.x >= box.x && anchor.x <= box.x + box.w &&
    anchor.y >= box.y && anchor.y <= box.y + box.h;
  const usable = box => finiteFrame(box) && box.w >= 16 && box.h >= 16 &&
    box.w * box.h > sourceArea && containsAnchor(box);
  if (!usable(inset)) return [];
  const compare = (a, b) => a.x - b.x || a.y - b.y || a.w - b.w || a.h - b.h;
  const blocked = reservations.filter(box => overlaps(inset, box)).sort(compare);
  let frames = [inset];
  for (const obstacle of blocked) {
    const next = [];
    for (const box of frames) {
      if (!overlaps(box, obstacle)) { next.push(box); continue; }
      // Any clear axis-aligned rectangle must be entirely on at least one
      // of these four sides. The clipped sides may overlap each other.
      next.push(
        { ...box, w: obstacle.x - box.x },
        { ...box, x: obstacle.x + obstacle.w, w: box.x + box.w - obstacle.x - obstacle.w },
        { ...box, h: obstacle.y - box.y },
        { ...box, y: obstacle.y + obstacle.h, h: box.y + box.h - obstacle.y - obstacle.h },
      );
    }
    frames = [...new Map(next.filter(usable).map(box =>
      [[box.x, box.y, box.w, box.h].join(","), box])).values()];
    // A containing clear rectangle also represents its contained candidates.
    frames = frames.filter((box, i) => !frames.some((other, j) => i !== j &&
      other.x <= box.x && other.y <= box.y &&
      other.x + other.w >= box.x + box.w && other.y + other.h >= box.y + box.h));
    if (frames.length > MAX_PARTIAL_FRAMES || !frames.length) return [];
  }
  return frames.sort((a, b) => b.w * b.h - a.w * a.h || compare(a, b));
}

export function computeLayout(region, preferredSize, page, titles) {
  const ctx = getMeasureCtx();
  const { w: width, h: height } = regionSize(region);
  const { w, h } = balloonLayoutBox(region, width, height);
  const s = region.style || {};
  const text = `${s.prefix || ""}${region.text || ""}${s.suffix || ""}`;
  const size = effectiveTextSize(region, preferredSize);
  const textTransform = regionTextTransform(region);
  const style = { ...s, textTransform, ...(size === s.size ? {} : { size }) };
  const contour = balloonTextContour(region, width, height);
  const boxed = fitText(ctx, text, w, h, style);
  const withContour = contour ? fitText(ctx, text, w, h, style, contour) : boxed;
  const inset = !withContour || withContour.overflow ? boxed : withContour;
  const baseline = inset.overflow && (w !== width || h !== height)
    ? fitText(ctx, text, width, height, style)
    : inset;
  const preferred = Number.isFinite(style.size) && style.size > 0 ? style.size : 24;
  const readable = Math.max(7, Math.ceil(Math.min(preferred, 160) * AUTO_FIT_HYPHEN_RATIO));
  if (!baseline.overflow && baseline.size >= readable) return baseline;
  const frame = balloonExpansionFrame(region, width, height);
  if (!frame) return baseline;
  const reservations = page ? expansionReservations(region, page, titles) : [];
  if (!reservations) return baseline;
  const fullClear = !page || expansionClear(region, frame, page, reservations);
  let frames = fullClear ? [frame] : [];
  if (!fullClear && page) {
    // Peers reserve this region's page-placed full frame. A raw partial
    // inset could escape that reservation if the hypothetical full frame
    // is itself clamped or scaled (e.g. an oversized imported bubble).
    // Refuse partials in that case; the unchanged full-clear path remains.
    const outer = pageTranslationPlacement(layoutFrameRegion(region, { frame }), page);
    if (!outer || outer.scale !== 1 ||
        outer.x !== frame.x + frame.w / 2 || outer.y !== frame.y + frame.h / 2) return baseline;
    const inset = { x: Math.max(0, frame.x), y: Math.max(0, frame.y),
      w: Math.min(page.width, frame.x + frame.w) - Math.max(0, frame.x),
      h: Math.min(page.height, frame.y + frame.h) - Math.max(0, frame.y) };
    const reserved = placedFrameBounds(region, frame, outer);
    if (!finiteFrame(reserved)) return baseline;
    frames = partialBalloonFrames(inset, { x: region.x + width / 2, y: region.y + height / 2 },
      width * height, reservations).filter(box => {
        const actual = placedFrameBounds(region, box,
          pageTranslationPlacement(layoutFrameRegion(region, { frame: box }), page));
        // Floating-point cancellation can move an edge even at unit scale.
        // Compare exactly the same placed bounds representation peers reserve.
        return finiteFrame(actual) && actual.x >= reserved.x && actual.y >= reserved.y &&
          actual.x + actual.w <= reserved.x + reserved.w && actual.y + actual.h <= reserved.y + reserved.h &&
          expansionClear(region, box, page, reservations);
      });
  }
  let best = baseline;
  for (const candidateFrame of frames.slice(0, MAX_PARTIAL_FITS)) {
    // The full ellipse remains centered on the detected bubble, not on the
    // clipped frame. An off-center free rectangle must retain that offset.
    const candidate = fitText(ctx, text, candidateFrame.w, candidateFrame.h, style, {
      rx: region.bubble.w / 2, ry: region.bubble.h / 2,
      cx: region.bubble.x + region.bubble.w / 2 - (candidateFrame.x + candidateFrame.w / 2),
      cy: region.bubble.y + region.bubble.h / 2 - (candidateFrame.y + candidateFrame.h / 2),
      frameH: candidateFrame.h,
    });
    if (!candidate || candidate.overflow || candidate.size < baseline.size ||
        (!fullClear && candidate.total > candidateFrame.h + 1e-6)) continue;
    if (!best.overflow && (candidate.size < best.size ||
        (candidate.size === best.size && candidate.lines.length >= best.lines.length))) continue;
    best = { ...candidate, frame: candidateFrame };
  }
  return best;
}

export function tableTitleLayouts(regions, page, preferredSize) {
  return planTableTitleLayouts(getMeasureCtx, regions, page, preferredSize);
}

function regionFills(regions, width, height, readPixels) {
  // Build selections from the original, independent of prior overlapping fills.
  return regions.flatMap((r) => {
    const decision = r?.cleanupReview;
    if (decision?.status === "kept" ||
        (decision?.status === "pending" && decision.applied !== true)) return [];
    const shape = usesDetectedInk(r) ? detectedInkFill(r, width, height, readPixels) : eraseShape(r);
    if (!shape) return [];
    return [{ shape, color: r.style.fillColor || "#ffffff",
      feather: shape.kind === "runs" ? 0 : r.style.feather || 0 }];
  });
}

function paintFill(ctx, { shape: s, color, feather }) {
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

function drawMasks(ctx, regions, readPixels) {
  const keptShapes = cleanupProtectedShapes(regions);
  if (!keptShapes.length) {
    for (const fill of regionFills(
      regions, ctx.canvas.width, ctx.canvas.height, readPixels,
    )) paintFill(ctx, fill);
    return;
  }
  const scratch = document.createElement("canvas");
  scratch.width = ctx.canvas.width;
  scratch.height = ctx.canvas.height;
  const scratchCtx = scratch.getContext("2d");
  for (const fill of regionFills(
    regions, ctx.canvas.width, ctx.canvas.height, readPixels,
  )) {
    scratchCtx.clearRect(0, 0, scratch.width, scratch.height);
    scratchCtx.globalCompositeOperation = "source-over";
    scratchCtx.filter = "none";
    paintFill(scratchCtx, fill);
    scratchCtx.globalCompositeOperation = "destination-out";
    scratchCtx.fillStyle = "#000";
    for (const shape of keptShapes) {
      scratchCtx.beginPath();
      appendShapePath(scratchCtx, shape);
      scratchCtx.fill();
    }
    scratchCtx.globalCompositeOperation = "source-over";
    ctx.drawImage(scratch, 0, 0);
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
  const keptShapes = cleanupProtectedShapes(regions);
  let mask = null;
  let maskId = null;
  if (keptShapes.length) {
    maskId = `cleanup-kept-mask-${++overlayMaskSerial}`;
    mask = document.createElementNS("http://www.w3.org/2000/svg", "mask");
    mask.setAttribute("id", maskId);
    mask.setAttribute("maskUnits", "userSpaceOnUse");
    mask.setAttribute("x", "0");
    mask.setAttribute("y", "0");
    mask.setAttribute("width", String(W));
    mask.setAttribute("height", String(H));
    const background = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    background.setAttribute("x", "0");
    background.setAttribute("y", "0");
    background.setAttribute("width", String(W));
    background.setAttribute("height", String(H));
    background.setAttribute("fill", "white");
    mask.append(background, ...keptShapes.map((shape) => shapeSvgPath(shape, "black")));
  }
  const shapes = fills.map(({ shape: s, color, feather }) => {
    const path = shapeSvgPath(s, color);
    if (feather > 0) path.style.filter = `blur(${feather}px)`;
    if (!mask) return path;
    const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
    group.setAttribute("mask", `url(#${maskId})`);
    group.append(path);
    return group;
  });
  if (mask) {
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    defs.append(mask);
    layer.replaceChildren(defs, ...shapes);
  } else {
    layer.replaceChildren(...shapes);
  }
}

function drawRegionText(ctx, region, layout, c, frame = layout.frame ?? regionSize(region)) {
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
  const keptShapes = cleanupProtectedShapes(regions);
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
      if (keptShapes.length) {
        const keptMask = document.createElement("canvas");
        keptMask.width = crop.w;
        keptMask.height = crop.h;
        const maskCtx = keptMask.getContext("2d");
        maskCtx.translate(-crop.x, -crop.y);
        maskCtx.fillStyle = "#000";
        for (const shape of keptShapes) {
          maskCtx.beginPath();
          appendShapePath(maskCtx, shape);
          maskCtx.fill();
        }
        const mask = maskCtx.getImageData(0, 0, crop.w, crop.h).data;
        for (let p = 0; p < mask.length; p += 4) {
          if (!mask[p + 3]) continue;
          repaired[p] = clean[p];
          repaired[p + 1] = clean[p + 1];
          repaired[p + 2] = clean[p + 2];
          repaired[p + 3] = clean[p + 3];
        }
      }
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
  const message = uiTemplate("trinh-duyet-khong-tao-duoc-khung-anh-0-1-px", undefined, width, height);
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
  if (ctx.isContextLost?.()) throw new Error(uiTemplate("trinh-duyet-da-mat-khung-anh-0-1-px", undefined, width, height));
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
  const page = { width: W, height: H, regions };
  const hidden = nestedLabelDuplicates(regions);
  const titles = tableTitleLayouts(regions.filter(r => !hidden.has(r)), page, preferredSize);
  for (const r of regions) {
    if (!r.text || r.style.keep || hidden.has(r)) continue;
    const title = titles.get(r);
    if (title?.fragments) {
      for (const fragment of title.fragments) drawRegionText(ctx, r, fragment.layout, fragment.placement, fragment);
    } else {
      const layout = title?.layout ?? computeLayout(r, preferredSize, page, titles);
      drawRegionText(ctx, r, layout,
        title?.placement ?? pageTranslationPlacement(layoutFrameRegion(r, layout), page), title);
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
    throw new Error(uiTemplate("khong-ma-hoa-duoc-anh-0-1-px", undefined, canvas.width, canvas.height), { cause });
  }
  if (!blob?.size || blob.type !== type) {
    throw new Error(uiTemplate("khong-ma-hoa-duoc-anh-0-1-px-2", undefined, canvas.width, canvas.height));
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
