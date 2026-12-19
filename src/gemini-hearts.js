import { preserveTrailingNumber } from "./translation-text.js";

const HEART = /[♡♥❤][\uFE0E\uFE0F]?/gu;
const splitLines = text => text.split(/\r\n?|\n/);
const hearts = text => text.match(HEART) || [];
const heartLine = text => hearts(text).length > 0 && !text.replace(HEART, "").trim();

export function geminiHeartOnly(text) {
  return heartLine(text);
}

export function sameGeminiHeartMarks(source, translation) {
  return hearts(source).join("") === hearts(translation).join("");
}

// The source transcription, not the translated text or a neighboring crop,
// determines whether standalone trailing hearts may be added.
export function reconcileGeminiHearts(source, translation) {
  const text = translation.trim();
  if (!text) return "";
  const sourceMarks = hearts(source);
  const strip = value => splitLines(value).filter(line => !heartLine(line))
    .map(line => line.replace(HEART, "").trimEnd()).join("\n").trim();
  if (!sourceMarks.length) {
    return preserveTrailingNumber(source, hearts(text).length ? strip(text) : text);
  }
  const lines = splitLines(source.trim());
  const suffix = [];
  while (lines.length && heartLine(lines.at(-1))) suffix.unshift(hearts(lines.pop()).join(""));
  const spoken = lines.join("\n");
  if (!suffix.length || !spoken.trim() || hearts(spoken).length) {
    return preserveTrailingNumber(source, text);
  }
  const translated = preserveTrailingNumber(spoken, hearts(text).length ? strip(text) : text);
  return translated ? [translated, ...suffix].join("\n") : "";
}

// Admit only a small strip beneath the existing crop, within its own detected
// balloon. A competing text rectangle can only shorten or veto that strip.
export function geminiHeartBandEnd(box, bubble, bottom, left, right, imageHeight, neighbors) {
  const valid = r => r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0;
  if (!valid(box) || !valid(bubble) || ![bottom, left, right, imageHeight].every(Number.isFinite) ||
      right <= left || bubble.x > box.x || bubble.y > box.y ||
      bubble.x + bubble.w < box.x + box.w || bubble.y + bubble.h < box.y + box.h) return bottom;
  let end = Math.max(bottom, Math.min(imageHeight, Math.floor(bubble.y + bubble.h - 2),
    bottom + Math.min(44, Math.ceil(box.h * .4))));
  for (const other of neighbors) {
    if (!valid(other) || other.x >= right || other.x + other.w <= left ||
        other.y >= end || other.y + other.h <= bottom) continue;
    end = Math.max(bottom, Math.min(end, Math.floor(other.y - 2)));
  }
  return end;
}
