import {
  FONT_FAMILIES,
  applyTransform,
  fontString,
  regionAngleDeg,
  regionBounds,
} from "./regions.js";
import { effectiveTextTransform } from "./text-case.js";
import {
  MAX_MATCH_PIXELS,
  chooseBestFontMatch,
  normalizeAlphaMask,
  sourceMaskFromRgba,
} from "./font-match.js";

export const FONT_MATCH_CANDIDATES = FONT_FAMILIES.filter((font) => font.vietnamese === true);
export const FONT_MATCH_WEIGHTS = ["400", "700"];
let workCanvas = null;

export function fontMatchText(region) {
  const source = String(region?.source || "").replace(/\r\n?/g, "\n").trim();
  if (!source) return "";
  return applyTransform(source, effectiveTextTransform(region.style, source));
}

export function fontMatchEligibility(region, { onlyStale = false } = {}) {
  if (!region || region.style?.keep) return null;
  const text = fontMatchText(region);
  if (!text || !/\p{Script=Latin}/u.test(text)) return null;
  if (onlyStale && region.style?.fontMatchSource === text &&
      region.style?.styleMatchSource === text) return null;
  return text;
}

export function sourceMaskForImage(image, region, canvas = null) {
  if (Math.abs(regionAngleDeg(region)) > 0.5) return { ok: false, reason: "rotated" };
  const W = image.naturalWidth || image.width;
  const H = image.naturalHeight || image.height;
  const b = regionBounds(region);
  if (![b.x, b.y, b.w, b.h, W, H].every(Number.isFinite) || b.w <= 0 || b.h <= 0) {
    return { ok: false, reason: "invalid-bounds" };
  }
  const pad = Math.max(4, Math.min(12, Math.round(Math.min(b.w, b.h) * 0.08)));
  const x = Math.max(0, Math.floor(b.x - pad));
  const y = Math.max(0, Math.floor(b.y - pad));
  const right = Math.min(Math.floor(W), Math.ceil(b.x + b.w + pad));
  const bottom = Math.min(Math.floor(H), Math.ceil(b.y + b.h + pad));
  const cropW = right - x;
  const cropH = bottom - y;
  if (cropW < 5 || cropH < 5) return { ok: false, reason: "crop-too-small" };
  let scale = Math.min(1, Math.sqrt(MAX_MATCH_PIXELS / (cropW * cropH)));
  let width = Math.max(5, Math.round(cropW * scale));
  let height = Math.max(5, Math.round(cropH * scale));
  if (width * height > MAX_MATCH_PIXELS) {
    scale *= Math.sqrt(MAX_MATCH_PIXELS / (width * height));
    width = Math.max(5, Math.floor(cropW * scale));
    height = Math.max(5, Math.floor(cropH * scale));
  }
  const target = canvas || (workCanvas || (workCanvas = document.createElement("canvas")));
  target.width = width;
  target.height = height;
  const ctx = target.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { ok: false, reason: "no-canvas" };
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, x, y, cropW, cropH, 0, 0, width, height);
  return sourceMaskFromRgba(ctx.getImageData(0, 0, width, height).data, width, height);
}

export function prototypeMaskForFont(text, candidate, weight, canvas = null) {
  const lines = text.split("\n");
  if (!lines.length || lines.some((line) => line.length > 512) || lines.length > 16) return null;
  const target = canvas || (workCanvas || (workCanvas = document.createElement("canvas")));
  target.width = 8;
  target.height = 8;
  let ctx = target.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  let size = 72;
  const family = typeof candidate === "string" ? candidate : candidate.value;
  ctx.font = fontString({ family, weight, italic: false }, size);
  let maxWidth = Math.max(...lines.map((line) => ctx.measureText(line || " ").width), 1);
  if (maxWidth > 1100) {
    size = Math.max(18, Math.floor(size * 1100 / maxWidth));
    ctx.font = fontString({ family, weight, italic: false }, size);
    maxWidth = Math.max(...lines.map((line) => ctx.measureText(line || " ").width), 1);
  }
  const lineHeight = size * 1.18;
  const pad = 12;
  target.width = Math.max(8, Math.ceil(maxWidth) + pad * 2);
  target.height = Math.max(8, Math.ceil(lines.length * lineHeight) + pad * 2);
  ctx = target.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.font = fontString({ family, weight, italic: false }, size);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#000000";
  lines.forEach((line, index) => {
    ctx.fillText(line, target.width / 2, pad + lineHeight * (index + 0.5));
  });
  const rgba = ctx.getImageData(0, 0, target.width, target.height).data;
  const alpha = new Uint8Array(target.width * target.height);
  for (let i = 0, p = 0; p < alpha.length; i += 4, p++) alpha[p] = rgba[i + 3];
  return normalizeAlphaMask(alpha, target.width, target.height);
}

export async function findFontMatchesInImage(image, regions, {
  onlyStale = false,
  yieldBetween = null,
} = {}) {
  const matches = [];
  let eligible = 0;
  for (const region of regions) {
    const text = fontMatchEligibility(region, { onlyStale });
    if (!text) continue;
    eligible++;
    const sourceMask = sourceMaskForImage(image, region);
    if (!sourceMask.ok) continue;
    const candidates = [];
    for (const font of FONT_MATCH_CANDIDATES) {
      for (const weight of FONT_MATCH_WEIGHTS) {
        const mask = prototypeMaskForFont(text, font, weight);
        if (mask?.ok) candidates.push({ family: font.value, label: font.label, weight, mask });
      }
    }
    const pick = chooseBestFontMatch(sourceMask, candidates);
    const style = sourceMask.style || null;
    if (pick?.accepted || style) matches.push({ region, pick, style, text });
    if (yieldBetween) await yieldBetween();
  }
  return { matches, eligible };
}
