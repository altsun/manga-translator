import { flatBrushPixels } from "./flat-brush-policy.js";
import { inkMaskRuns } from "./ink-mask.js";

const MAX_PIXELS = 262144;
const MAX_TEXT_LENGTH = 2048;
const CLOSING_DELIMITER = /[\]\)}」』〉》】〕〗］）｝»”]$/u;
const WHOLE_NUMBER = /^[.\s·…]*([0-9０-９]{1,5})[.\s·…]*$/u;

function terminalNumber(value, { source = false } = {}) {
  if (typeof value !== "string" || value.length > MAX_TEXT_LENGTH ||
      /[\r\n\u2028\u2029]/u.test(value)) return null;
  const core = (source ? value.replace(/[.\u3002\uff0e\u00b7\u2026\s]+$/u, "")
    : value.replace(/\s+$/u, "")).normalize("NFKC");
  const match = core.match(/([0-9０-９]{1,5})$/u);
  if (!match) return null;
  const prefix = core.slice(0, -match[1].length);
  if (!prefix || /[\p{L}\p{N}]$/u.test(prefix)) return null;
  const body = prefix.replace(/[^\S\r\n]+$/u, "");
  if (!body.trim()) return null;
  if (prefix.length === body.length && !CLOSING_DELIMITER.test(body)) return null;
  return match[1].normalize("NFKC");
}

function wholeNumber(value) {
  if (typeof value !== "string" || value.length > MAX_TEXT_LENGTH ||
      /[\r\n\u2028\u2029]/u.test(value)) return null;
  const match = value.normalize("NFKC").match(WHOLE_NUMBER);
  return match?.[1].normalize("NFKC") ?? null;
}

// Only detected page-number labels (or a legacy title+page cell whose two
// strings end in the same number) are eligible for automatic paper repair.
export function paperNumberRegion(region) {
  if (region?.cls !== "text_free" || region.shape !== "rect" || region.rot ||
      region.style?.keep || region.style?.eraseMode !== "text" || region.style?.fill === false ||
      !(region.text || "").trim()) return false;
  const sourceWhole = wholeNumber(region.source);
  const textWhole = wholeNumber(region.text);
  if (sourceWhole || textWhole) return true;
  const sourceTail = terminalNumber(region.source, { source: true });
  const textTail = terminalNumber(region.text);
  return !!sourceTail && sourceTail === textTail;
}

// A saved clean layer can still contain a faint copy of a source page number
// after a stale or imperfect inpaint. Recover the source glyph footprint,
// then reuse the already-verified flat-paper policy on the clean pixels. The
// operation fails closed on textured, colored, translucent or unreadable
// crops and never mutates either input.
export function repairPaperGhostPixels(originalRgba, cleanRgba, width, height, focus = null) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 5 || height < 5 || width * height > MAX_PIXELS ||
      originalRgba?.length !== 4 * width * height || cleanRgba?.length !== 4 * width * height) return null;
  const runs = inkMaskRuns(originalRgba, width, height, { inpaintFringe: true, focus });
  if (!runs?.length) return null;
  const mask = new Uint8ClampedArray(4 * width * height);
  for (const [x, y, length] of runs) {
    for (let column = x; column < x + length; column++) mask[(y * width + column) * 4] = 255;
  }
  return flatBrushPixels(cleanRgba, mask, width, height);
}
