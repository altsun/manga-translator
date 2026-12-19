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
  while (lines.length) {
    const last = lines.at(-1);
    if (heartLine(last)) suffix.unshift(hearts(lines.pop()).join(""));
    else if (!last.trim()) lines.pop();
    else break;
  }
  const spoken = lines.join("\n");
  if (!suffix.length || !spoken.trim() || hearts(spoken).length) {
    return preserveTrailingNumber(source, text);
  }
  const translated = preserveTrailingNumber(spoken, hearts(text).length ? strip(text) : text);
  return translated ? [translated, ...suffix].join("\n") : "";
}
