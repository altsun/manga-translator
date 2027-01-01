import { uid, rect, unionRects, centerInside, containment, area, pad, clamp } from "./util.js";
import { effectiveTextTransform } from "./text-case.js";
import {
  TYPOGRAPHY_POLICY_VERSION,
  isDetectedTypographyKey,
  isManualTypographyKey,
} from "./typography-policy.js";
import { uiTextIn } from "./ui-locale.js";

export const FONT_FAMILIES = [
  { get label() { return uiTextIn(null, "be-vietnam-pro-khuyen-nghi"); }, value: "'Be Vietnam Pro', 'Noto Sans', sans-serif", vietnamese: true },
  { label: "M PLUS Rounded 1c (manga)", value: "'M PLUS Rounded 1c', 'Noto Sans JP', sans-serif", vietnamese: true },
  { get label() { return uiTextIn(null, "baloo-2-bo-tron"); }, value: "'Baloo 2', 'Be Vietnam Pro', sans-serif", vietnamese: true },
  { get label() { return uiTextIn(null, "patrick-hand-viet-tay"); }, value: "'Patrick Hand', 'Be Vietnam Pro', sans-serif", vietnamese: true },
  { get label() { return uiTextIn(null, "pangolin-viet-tay-gon"); }, value: "'Pangolin', 'Be Vietnam Pro', sans-serif", vietnamese: true },
  { get label() { return uiTextIn(null, "itim-viet-tay-mem"); }, value: "'Itim', 'Be Vietnam Pro', sans-serif", vietnamese: true },
  { get label() { return uiTextIn(null, "playpen-sans-viet-tay-tu-nhien"); }, value: "'Playpen Sans', 'Be Vietnam Pro', sans-serif", vietnamese: true },
  { get label() { return uiTextIn(null, "shantell-sans-viet-tay-hoat-hinh"); }, value: "'Shantell Sans', 'Be Vietnam Pro', sans-serif", vietnamese: true },
  { get label() { return uiTextIn(null, "fuzzy-bubbles-bong-bong"); }, value: "'Fuzzy Bubbles', 'Be Vietnam Pro', sans-serif", vietnamese: true },
  { get label() { return uiTextIn(null, "mali-viet-tay"); }, value: "'Mali', 'Be Vietnam Pro', sans-serif", vietnamese: true },
  { get label() { return uiTextIn(null, "nunito-bo-tron"); }, value: "'Nunito', 'Be Vietnam Pro', sans-serif", vietnamese: true },
  { label: "Quicksand", value: "'Quicksand', 'Be Vietnam Pro', sans-serif", vietnamese: true },
  { label: "Noto Sans", value: "'Noto Sans', sans-serif", vietnamese: true },
  { get label() { return uiTextIn(null, "comic-neue-khong-co-tieng-viet"); }, value: "'Comic Neue', 'Be Vietnam Pro', sans-serif", vietnamese: false },
  { label: "system-ui", value: "system-ui, -apple-system, sans-serif", vietnamese: false },
];

export const DEFAULT_FONT = FONT_FAMILIES[0].value;

export function isForeignToVietnamese(direction) {
  const value = String(direction ?? "").trim().toLowerCase();
  const separator = value.lastIndexOf("-");
  if (separator <= 0 || separator === value.length - 1) return false;
  const source = value.slice(0, separator);
  const target = value.slice(separator + 1);
  return target === "vi" && source !== "vi";
}

export function selectableFontFamilies(direction) {
  if (!isForeignToVietnamese(direction)) return FONT_FAMILIES;
  return FONT_FAMILIES.filter((font) => font.vietnamese === true);
}

export function fontFamilyForDirection(family, direction) {
  if (!isForeignToVietnamese(direction)) return family;
  const builtIn = FONT_FAMILIES.find((font) => font.value === family);
  return builtIn && builtIn.vietnamese !== true ? DEFAULT_FONT : family;
}

export function fontFamilyName(value) {
  const first = String(value).split(",")[0].trim();
  return first.replace(/^['"]|['"]$/g, "");
}

export function defaultStyle(size) {
  return {
    family: DEFAULT_FONT,
    size: Math.round(clamp(size || 20, 8, 120)),
    weight: "700",
    italic: false,
    textTransform: "none",
    autoUppercase: true,
    color: "#111111",
    align: "center",
    valign: "middle",
    lineHeight: 1.2,
    fill: true,
    fillColor: "#ffffff",
    eraseMode: "text",
    eraseInset: 4,
    feather: 0,
    keep: false,
    autoFit: true,
    outline: false,
    outlineColor: "#ffffff",
    outlineWidth: 0,
    prefix: "",
    suffix: "",
  };
}

// A flattened polygon may have been converted to a rectangle by the editor.
export function rectangleDimensions(w, h) {
  return { w: w === 0 ? 1 : w, h: h === 0 ? 1 : h };
}

export function makeRegion({ cls = "manual", box, bubble = null, source = "", text = "", style } = {}) {
  return {
    id: uid("r"),
    cls,
    shape: "rect",
    rot: 0,
    quad: null,
    x: Math.round(box.x),
    y: Math.round(box.y),
    w: Math.round(box.w),
    h: Math.round(box.h),
    bubble: bubble
      ? { x: Math.round(bubble.x), y: Math.round(bubble.y), w: Math.round(bubble.w), h: Math.round(bubble.h) }
      : null,
    source,
    text,
    style: style || defaultStyle(box.h),
  };
}

// Góc của 4 đỉnh hình chữ nhật (đã tính xoay) theo thứ tự TL, TR, BR, BL.
export function rectCorners(r) {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const a = ((r.rot || 0) * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const hw = r.w / 2;
  const hh = r.h / 2;
  const pt = (dx, dy) => [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
  return [pt(-hw, -hh), pt(hw, -hh), pt(hw, hh), pt(-hw, hh)];
}

export function regionCenter(r) {
  if (r.shape === "quad" && r.quad) {
    let sx = 0;
    let sy = 0;
    for (const p of r.quad) {
      sx += p[0];
      sy += p[1];
    }
    return { x: sx / r.quad.length, y: sy / r.quad.length };
  }
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

// Optional absolute center in image pixels. Legacy regions start aligned.
export function validTranslationPosition(p) {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

export function translationCenter(r) {
  return validTranslationPosition(r.translationPosition) ? r.translationPosition : regionCenter(r);
}

export function pinTranslationPosition(r) {
  if (!validTranslationPosition(r.translationPosition)) r.translationPosition = regionCenter(r);
}

export function translationRegion(r) {
  if (r.style?.keep || !validTranslationPosition(r.translationPosition)) return r;
  const source = regionCenter(r);
  const dx = r.translationPosition.x - source.x;
  const dy = r.translationPosition.y - source.y;
  if (dx === 0 && dy === 0) return r;
  return { ...r, x: r.x + dx, y: r.y + dy,
    ...(r.shape === "quad" && r.quad ? { quad: r.quad.map(([x, y]) => [x + dx, y + dy]) } : {}) };
}

// Bound the rotated writing frame and the guide polygon together. The source
// geometry and stored archive anchor stay untouched; only the displayed pose
// (or the anchor from a new drag) is constrained.
export function pageTranslationPlacement(r, page, point = translationCenter(r)) {
  if (!page || !validTranslationPosition(point) ||
      ![page.width, page.height].every(v => Number.isFinite(v) && v > 0)) return null;
  const origin = regionCenter(r);
  const { w, h } = regionSize(r);
  const angle = ((regionAngleDeg(r) % 360) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
  const hx = (w / 2) * cos + (h / 2) * sin;
  const hy = (w / 2) * sin + (h / 2) * cos;
  let left = hx, right = hx, top = hy, bottom = hy;
  if (r.shape === "quad" && r.quad) {
    for (const [x, y] of r.quad) {
      left = Math.max(left, origin.x - x);
      right = Math.max(right, x - origin.x);
      top = Math.max(top, origin.y - y);
      bottom = Math.max(bottom, y - origin.y);
    }
  }
  if (![origin.x, origin.y, left, right, top, bottom].every(Number.isFinite)) return null;
  // Divide by half-spans to avoid overflow from the sum of large extents.
  const scale = Math.min(1, (page.width / 2) / (left / 2 + right / 2),
    (page.height / 2) / (top / 2 + bottom / 2));
  if (!(scale > 0)) return null;
  const fit = (v, min, max) => Math.max(min, Math.min(max, v));
  return { x: fit(point.x, left * scale, page.width - right * scale),
    y: fit(point.y, top * scale, page.height - bottom * scale), scale };
}

export function pageTranslationRegion(r, page) {
  if (r.style?.keep) return r;
  const p = pageTranslationPlacement(r, page);
  if (!p) return null;
  const origin = regionCenter(r);
  if (p.scale === 1 && p.x === origin.x && p.y === origin.y) return r;
  const x = t => p.x + (t - origin.x) * p.scale;
  const y = t => p.y + (t - origin.y) * p.scale;
  return { ...r, x: x(r.x), y: y(r.y), w: r.w * p.scale, h: r.h * p.scale,
    ...(r.shape === "quad" && r.quad ? { quad: r.quad.map(([a, b]) => [x(a), y(b)]) } : {}) };
}

export function regionAngleDeg(r) {
  // Góc của CHỮ: dùng trường "rot" (không phụ thuộc việc kéo đỉnh đa giác).
  return r.rot || 0;
}

export function regionSize(r) {
  if (r.shape === "quad" && r.quad && r.quad.length >= 2) {
    const c = regionCenter(r);
    const ang = (regionAngleDeg(r) * Math.PI) / 180;
    const cs = Math.cos(-ang);
    const sn = Math.sin(-ang);
    let minx = Infinity;
    let miny = Infinity;
    let maxx = -Infinity;
    let maxy = -Infinity;
    for (const p of r.quad) {
      const dx = p[0] - c.x;
      const dy = p[1] - c.y;
      const rx = dx * cs - dy * sn;
      const ry = dx * sn + dy * cs;
      minx = Math.min(minx, rx);
      maxx = Math.max(maxx, rx);
      miny = Math.min(miny, ry);
      maxy = Math.max(maxy, ry);
    }
    return { w: Math.max(8, maxx - minx), h: Math.max(8, maxy - miny) };
  }
  return { w: r.w, h: r.h };
}

// Bao lồi trục (bbox) của vùng, dùng cho cửa sổ inpaint / danh sách.
export function regionBounds(r) {
  const pts = r.shape === "quad" && r.quad ? r.quad : r.rot ? rectCorners(r) : [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

// Mô tả vùng cần tô/xoá. Trả về {kind:'rect',...} | {kind:'poly', pts} | null.
// - "text": tô đúng ô chữ (nới 2px) -> giữ viền bong bóng. - "bubble": tô bbox bong bóng thu vào eraseInset.
export function eraseShape(r) {
  const st = r.style || {};
  if (st.keep) return null;
  if (st.eraseMode === "none" || st.fill === false) return null;
  const ins = st.eraseInset || 0;
  if (r.shape === "quad" && r.quad) {
    return { kind: "poly", pts: r.quad.map((p) => [p[0], p[1]]) };
  }
  if (r.rot) {
    let cx = r.x + r.w / 2;
    let cy = r.y + r.h / 2;
    let w = r.w + 4;
    let h = r.h + 4;
    if (st.eraseMode === "bubble" && r.bubble) {
      cx = r.bubble.x + r.bubble.w / 2;
      cy = r.bubble.y + r.bubble.h / 2;
      w = Math.max(1, r.bubble.w - 2 * ins);
      h = Math.max(1, r.bubble.h - 2 * ins);
    }
    return { kind: "rect", cx, cy, w, h, rot: r.rot };
  }
  if (st.eraseMode === "bubble" && r.bubble) {
    const b = r.bubble;
    return { kind: "rect", x: b.x + ins, y: b.y + ins, w: Math.max(1, b.w - 2 * ins), h: Math.max(1, b.h - 2 * ins), rot: 0 };
  }
  const pad = 2;
  return { kind: "rect", x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad, rot: 0 };
}

export function regionTextTransform(r) {
  return effectiveTextTransform(r?.style, r?.source);
}

// Vẽ đường bao của một descriptor lên ctx (dùng cho fill hoặc clip).
export function pathShape(ctx, s) {
  ctx.beginPath();
  if (s.kind === "runs") {
    for (const [x, y, w] of s.runs) ctx.rect(s.x + x, s.y + y, w, 1);
  } else if (s.kind === "poly") {
    s.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
  } else if (s.rot) {
    ctx.save();
    ctx.translate(s.cx, s.cy);
    ctx.rotate((s.rot * Math.PI) / 180);
    ctx.rect(-s.w / 2, -s.h / 2, s.w, s.h);
    ctx.restore();
  } else {
    ctx.rect(s.x, s.y, s.w, s.h);
  }
}

function iou(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const uni = a.w * a.h + b.w * b.h - inter;
  return uni > 0 ? inter / uni : 0;
}

// Loại box trùng cho cùng 1 đối tượng (model đôi khi trả 2 box chồng nhau).
function nms(dets, thr = 0.6) {
  const sorted = [...dets].sort((a, b) => (b.score || 0) - (a.score || 0));
  const keep = [];
  for (const d of sorted) {
    if (keep.some((k) => iou(k, d) > thr)) continue;
    keep.push(d);
  }
  return keep;
}

export function buildRegions(dets) {
  const bubbles = nms(dets.filter((d) => d.cls === "bubble"), 0.6).sort((a, b) => area(a) - area(b));
  const texts = nms(dets.filter((d) => d.cls === "text_bubble" || d.cls === "text_free"), 0.6);
  const used = new Set();
  const regions = [];

  for (const bubble of bubbles) {
    const inside = texts.filter((t) => !used.has(t) && (centerInside(t, bubble) || containment(t, bubble) > 0.6));
    if (!inside.length) continue;
    inside.forEach((t) => used.add(t));
    const textBox = pad(unionRects(inside), 3);
    const region = makeRegion({ cls: "text_bubble", box: textBox, bubble });
    region.style.eraseMode = "text";
    regions.push(region);
  }

  for (const t of texts) {
    if (used.has(t)) continue;
    // Keep a small margin around standalone text detections too. The mask
    // analyser rejects artwork touching this outer crop, not glyphs that stop
    // exactly at the detector's tight bounding box.
    const region = makeRegion({ cls: t.cls, box: pad(rect(t.x, t.y, t.w, t.h), 3) });
    region.style.eraseMode = "text";
    regions.push(region);
  }

  // Chốt chặn: 2 vùng gần như trùng hệt (IoU > 0.85) thì bỏ cái sau.
  const deduped = [];
  for (const r of regions) {
    if (deduped.some((k) => iou(k, r) > 0.85)) continue;
    deduped.push(r);
  }
  deduped.sort((a, b) => a.y - b.y || a.x - b.x);
  return deduped;
}

const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;

function tokenize(text) {
  const tokens = [];
  const parts = text.split(/(\s+)/);
  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      tokens.push(" ");
      continue;
    }
    let buf = "";
    for (const ch of part) {
      if (CJK.test(ch)) {
        if (buf) {
          tokens.push(buf);
          buf = "";
        }
        tokens.push(ch);
      } else {
        buf += ch;
      }
    }
    if (buf) tokens.push(buf);
  }
  return tokens;
}

export function fontString(style, size) {
  return `${style.italic ? "italic " : ""}${style.weight} ${size}px ${style.family}`;
}

export function applyTransform(text, transform) {
  const t = text || "";
  if (transform === "uppercase") return t.toUpperCase();
  if (transform === "lowercase") return t.toLowerCase();
  if (transform === "capitalize") return t.replace(/(^|\s)(\S)/g, (m, sp, ch) => sp + ch.toUpperCase());
  return t;
}

// ASCII and typographic hyphens between letters are soft break points.
const COMPOUND_BREAK = /(?<=[\p{L}\p{M}][-‐])(?=\p{L})/u;
// New compound-fragment fallback is scoped to Latin names only.
const LATIN_COMPOUND_FRAGMENT = /^[\p{Script=Latin}\p{M}\p{P}]+$/u;
const MAX_COMPOUND_FRAGMENT_LENGTH = 128; // Bound newly admitted boxed and contour measurement work.
export const AUTO_FIT_HYPHEN_RATIO = 0.8;
const AUTO_HYPHEN_MIN_GRAPHEMES = 8;
const AUTO_HYPHEN_MIN_SIDE = 3;
const MAX_CONTOUR_TEXT_LENGTH = 4096;
const MAX_CONTOUR_CANDIDATES = 512;
const MAX_CONTOUR_HYPHEN_WORK = 2048;
const CONTOUR_WRAP_ABORT = Symbol("contour-wrap-abort");
const LETTER_START = /^\p{L}/u;
const ROMAJI_MORA_PATTERNS = [...new Set([
  "kya", "kyu", "kyo", "gya", "gyu", "gyo", "sha", "shi", "shu", "sho",
  "cha", "chi", "chu", "cho", "tsu", "ja", "ji", "ju", "jo", "nya", "nyu",
  "nyo", "hya", "hyu", "hyo", "bya", "byu", "byo", "pya", "pyu", "pyo",
  "mya", "myu", "myo", "rya", "ryu", "ryo",
  "ka", "ki", "ku", "ke", "ko", "ga", "gi", "gu", "ge", "go",
  "sa", "su", "se", "so", "za", "zu", "ze", "zo", "ta", "te", "to",
  "da", "de", "do", "na", "ni", "nu", "ne", "no", "ha", "hi", "fu", "he", "ho",
  "ba", "bi", "bu", "be", "bo", "pa", "pi", "pu", "pe", "po",
  "ma", "mi", "mu", "me", "mo", "ya", "yu", "yo", "ra", "ri", "ru", "re", "ro",
  "wa", "wi", "we", "wo", "fa", "fi", "fe", "fo", "va", "vi", "vu", "ve", "vo",
  "si", "ti", "tu", "zi", "di", "du", "ye", "a", "i", "u", "e", "o", "n",
])].sort((a, b) => b.length - a.length);
const graphemes = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

function graphemeUnits(text) {
  return graphemes
    ? Array.from(graphemes.segment(text), ({ segment }) => segment)
    : Array.from(text);
}

function normalizedLetter(unit) {
  return unit.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

// Return cumulative grapheme boundaries between romanized Japanese mora, or
// null when the whole letter run is not a valid romaji sequence.
function japaneseMoraCuts(units) {
  const keys = units.map(normalizedLetter);
  if (keys.some((key) => key.length !== 1)) return null;
  const text = keys.join("");
  const cuts = [];
  let pos = 0;
  while (pos < text.length) {
    if (pos + 1 < text.length && text[pos] === text[pos + 1] &&
        "kstp".includes(text[pos])) {
      pos++;
      cuts.push(pos);
      continue;
    }
    const match = ROMAJI_MORA_PATTERNS.find((mora) => text.startsWith(mora, pos));
    if (!match) return null;
    pos += match.length;
    cuts.push(pos);
  }
  return cuts.slice(0, -1);
}

// Insert one automatic hyphen at the most balanced legal letter boundary.
// The caller only enables this when auto-fit would otherwise shrink below the
// readable ratio, so fixed-size text and modest auto-fit reductions stay intact.
function autoHyphenateToken(ctx, token, maxWidth, nextWidth = maxWidth, compoundEnd = false) {
  // Only a fragment cut at an existing compound separator may carry it.
  // The separator remains in the right half; no other existing hyphen is
  // admitted, and the terminal separator does not count as a letter side.
  if (compoundEnd && !/[-‐]$/u.test(token)) return null;
  if (/[-‐]/u.test(compoundEnd ? token.slice(0, -1) : token)) return null;
  const units = graphemeUnits(token);
  const contentLength = units.length - (compoundEnd ? 1 : 0);
  if (contentLength < AUTO_HYPHEN_MIN_GRAPHEMES ||
      contentLength < AUTO_HYPHEN_MIN_SIDE * 2) return null;
  const firstLetter = units.findIndex((unit) => LETTER_START.test(unit));
  const lastLetter = units.findLastIndex((unit) => LETTER_START.test(unit));
  const core = firstLetter >= 0 && lastLetter >= firstLetter
    ? units.slice(firstLetter, lastLetter + 1) : [];
  const mora = core.length && core.every((unit) => LETTER_START.test(unit))
    ? japaneseMoraCuts(core) : null;
  const candidates = [];
  if (mora) {
    for (const cut of mora) {
      const absolute = firstLetter + cut;
      if (absolute >= AUTO_HYPHEN_MIN_SIDE &&
          contentLength - absolute >= AUTO_HYPHEN_MIN_SIDE) candidates.push(absolute);
    }
    if (!candidates.length) return null;
  } else {
    for (let cut = AUTO_HYPHEN_MIN_SIDE; cut <= contentLength - AUTO_HYPHEN_MIN_SIDE; cut++) {
      candidates.push(cut);
    }
  }
  let best = null;
  for (const cut of candidates) {
    if (!LETTER_START.test(units[cut - 1]) || !LETTER_START.test(units[cut])) continue;
    const left = units.slice(0, cut).join("") + "-";
    const right = units.slice(cut).join("");
    const leftW = ctx.measureText(left).width;
    const rightW = ctx.measureText(right).width;
    if (leftW > maxWidth || rightW > nextWidth) continue;
    const score = {
      widthDelta: Math.abs(leftW - rightW),
      centerDelta: Math.abs(cut - contentLength / 2),
      cut,
      parts: [left, right],
    };
    if (!best ||
        score.widthDelta < best.widthDelta ||
        (score.widthDelta === best.widthDelta && score.centerDelta < best.centerDelta) ||
        (score.widthDelta === best.widthDelta && score.centerDelta === best.centerDelta &&
          score.cut < best.cut)) best = score;
  }
  return best?.parts ?? null;
}

export function wrapText(ctx, tokens, maxWidth, allowHyphenation = false, bounds = null) {
  const lines = [];
  let line = "";
  const widthAt = typeof maxWidth === "function" ? maxWidth : () => maxWidth;
  const checkLine = () => {
    if (!bounds) return;
    if (lines.length > bounds.maxLines ||
        ctx.measureText(line).width > widthAt(lines.length) + 0.5) {
      throw CONTOUR_WRAP_ABORT;
    }
  };
  const push = () => {
    lines.push(line.trimEnd());
    line = "";
    if (bounds && lines.length > bounds.maxLines) throw CONTOUR_WRAP_ABORT;
  };
  const fits = (text) => ctx.measureText(text).width <= widthAt(lines.length);
  const place = (part, hyphenate = false, compoundEnd = false) => {
    if (line && !fits(line + part)) push();
    if (!line && hyphenate && !fits(part)) {
      let hyphenWork = 1;
      if (bounds?.hyphenBudget) {
        hyphenWork = graphemeUnits(part).length;
        if (bounds.hyphenBudget.remaining < hyphenWork) hyphenWork = 0;
        else bounds.hyphenBudget.remaining -= hyphenWork;
      }
      if (hyphenWork > 0) {
        const parts = autoHyphenateToken(
          ctx, part, widthAt(lines.length), widthAt(lines.length + 1), compoundEnd,
        );
        if (parts) {
          line = parts[0];
          push();
          line = parts[1];
          return;
        }
      }
    }
    line += part;
    checkLine();
  };
  for (const tok of tokens) {
    if (tok === " ") {
      if (line) line += " ";
      continue;
    }
    if (fits(line + tok)) {
      line += tok;
      checkLine();
      continue;
    }
    if (fits(tok)) {
      const destination = line ? lines.length + 1 : lines.length;
      if (ctx.measureText(tok).width <= widthAt(destination)) {
        place(tok);
        continue;
      }
    }
    // Existing hyphens are always soft break points. Only the severe-shrink
    // fallback may additionally split an oversized compound fragment, using
    // the same letter/grapheme boundaries and preserving the literal separator.
    const parts = tok.split(COMPOUND_BREAK);
    if (parts.length > 1) for (const [index, part] of parts.entries())
      place(part, allowHyphenation && part.length <= MAX_COMPOUND_FRAGMENT_LENGTH &&
        LATIN_COMPOUND_FRAGMENT.test(part), index < parts.length - 1);
    else place(tok, allowHyphenation);
  }
  push();
  return lines.length ? lines : [""];
}

// Tôn trọng ký tự xuống hàng thủ công "\n"; phần còn lại tự bẻ dòng theo bề rộng.
function wrapPreservingBreaks(ctx, text, maxWidth, allowHyphenation = false) {
  const lines = [];
  for (const segment of String(text ?? "").split(/\r\n|\r|\n/)) {
    for (const line of wrapText(ctx, tokenize(segment), maxWidth, allowHyphenation)) {
      lines.push(line);
    }
  }
  return lines.length ? lines : [""];
}

function contourLineWidths(contour, style, boxH, lh, count, safeW) {
  const total = count * lh;
  const frameH = Number.isFinite(contour.frameH) ? contour.frameH : boxH;
  const start = style.valign === "top"
    ? -frameH / 2 + lh / 2
    : style.valign === "bottom"
      ? frameH / 2 - total + lh / 2
      : (boxH - total) / 2 - boxH / 2 + lh / 2;
  return Array.from({ length: count }, (_, index) => {
    const y = start + index * lh;
    const edge = Math.max(
      Math.abs(y - contour.cy - lh / 2),
      Math.abs(y - contour.cy + lh / 2),
    );
    if (edge >= contour.ry) return 0;
    const halfChord = contour.rx * Math.sqrt(1 - (edge / contour.ry) ** 2);
    const centered = 2 * halfChord - 2 * Math.abs(contour.cx) - 4;
    return Math.min(safeW, Math.max(0, centered));
  });
}

function wrapContourLines(ctx, raw, widths, allowHyphenation, hyphenBudget) {
  const lines = [];
  for (const segment of String(raw ?? "").split(/\r\n|\r|\n/)) {
    const offset = lines.length;
    if (offset >= widths.length) return null;
    let wrapped;
    try {
      wrapped = wrapText(
        ctx,
        tokenize(segment),
        (index) => widths[offset + index] ?? 0,
        allowHyphenation,
        { maxLines: widths.length - offset, hyphenBudget },
      );
    } catch (error) {
      if (error === CONTOUR_WRAP_ABORT) return null;
      throw error;
    }
    for (const line of wrapped) lines.push(line);
    if (lines.length > widths.length) return null;
  }
  return lines.length ? lines : [""];
}

// Keep shared sizing behavior consistent when rendering, editing and saving presets.
export function effectiveTextSize(region, preferredSize) {
  if (region.style?.typographyPolicyVersion === TYPOGRAPHY_POLICY_VERSION) {
    const sizeOwned = isManualTypographyKey(region.style, "size") ||
      isDetectedTypographyKey(region.style, "size");
    if (!sizeOwned && region.style?.autoFit && Number.isFinite(preferredSize) && preferredSize > 0) {
      return preferredSize;
    }
    return region.style?.size;
  }
  if (!region.custom && region.style?.autoFit && Number.isFinite(preferredSize) && preferredSize > 0) {
    return preferredSize;
  }
  return region.style?.size;
}

export function enableCustomTextStyle(region, preferredSize) {
  if (region.custom) return;
  region.style.size = effectiveTextSize(region, preferredSize);
  region.custom = true;
}

export function fitText(ctx, text, boxW, boxH, style, contour = null) {
  const safeW = Math.max(8, boxW - 4);
  const raw = applyTransform(text || "", style.textTransform);
  const min = 7;
  const contourAllowed = Boolean(contour);
  let contourCandidates = 0;
  let contourAborted = false;
  const contourHyphenBudget = { remaining: MAX_CONTOUR_HYPHEN_WORK };

  if (!style.autoFit) {
    const size = Math.round(clamp(style.size, min, 200));
    ctx.font = fontString(style, size);
    const lines = wrapPreservingBreaks(ctx, raw, safeW);
    const lh = size * style.lineHeight;
    return { size, lines, lh, total: lines.length * lh };
  }
  if (contour && (raw.length > MAX_CONTOUR_TEXT_LENGTH ||
      !Number.isFinite(style.lineHeight) || style.lineHeight <= 0)) return null;

  const preferred = Number.isFinite(style.size) && style.size > 0 ? style.size : 24;
  const cap = Math.floor(clamp(Math.min(boxH, preferred), min, 160));
  const layoutAt = (size, allowHyphenation) => {
    ctx.font = fontString(style, size);
    const lh = size * style.lineHeight;
    if (contourAllowed && contour.ry > 0 && contour.rx > 0 &&
        Number.isFinite(lh) && lh > 0) {
      const maxLines = Math.max(1, Math.min(64, Math.floor(boxH / lh + 1e-6)));
      let firstOverflow = null;
      for (let count = 1; count <= maxLines; count++) {
        if (++contourCandidates > MAX_CONTOUR_CANDIDATES) {
          contourAborted = true;
          return null;
        }
        const widths = contourLineWidths(contour, style, boxH, lh, count, safeW);
        if (widths.some((width) => width < 8)) continue;
        const lines = wrapContourLines(ctx, raw, widths, allowHyphenation, contourHyphenBudget);
        if (!lines || lines.length !== count) continue;
        const total = count * lh;
        const measured = lines.map((line) => ctx.measureText(line).width);
        const widest = Math.max(...measured);
        const fits = total <= boxH + 1 &&
          measured.every((width, index) => width <= widths[index] + 0.5);
        const result = { size, lines, lh, total, widest, fits, lineWidths: widths };
        if (fits) return result;
        if (!firstOverflow) firstOverflow = result;
      }
      if (firstOverflow) return firstOverflow;
      if (++contourCandidates > MAX_CONTOUR_CANDIDATES) {
        contourAborted = true;
        return null;
      }
      const count = maxLines;
      const widths = contourLineWidths(contour, style, boxH, lh, count, safeW)
        .map((width) => Math.max(8, width));
      const lines = wrapContourLines(ctx, raw, widths, allowHyphenation, contourHyphenBudget);
      if (!lines) {
        return { size, lines: [], lh, total: 0, widest: 0, fits: false, lineWidths: widths };
      }
      const total = lines.length * lh;
      const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
      return { size, lines, lh, total, widest, fits: false, lineWidths: widths };
    }
    const lines = wrapPreservingBreaks(ctx, raw, safeW, allowHyphenation);
    const total = lines.length * lh;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    return {
      size, lines, lh, total, widest,
      fits: total <= boxH + 1 && widest <= safeW + 0.5,
    };
  };
  const finish = ({ size, lines, lh, total, lineWidths }) => (
    lineWidths ? { size, lines, lh, total, lineWidths } : { size, lines, lh, total }
  );
  const readable = Math.max(min, Math.ceil(cap * AUTO_FIT_HYPHEN_RATIO));
  for (let size = cap; size >= readable; size--) {
    const layout = layoutAt(size, false);
    if (!layout) break;
    if (layout.fits) return finish(layout);
  }
  if (contourAborted) return null;
  for (let size = cap; size >= min; size--) {
    const layout = layoutAt(size, true);
    if (!layout) break;
    if (layout.fits) return finish(layout);
  }
  if (contourAborted) return null;
  const last = layoutAt(min, true);
  return last ? { ...finish(last), overflow: true } : null;
}
