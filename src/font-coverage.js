const SFNT_VERSIONS = new Set([0x00010000, 0x4f54544f, 0x74727565, 0x74797031]);
const TAG_CMAP = 0x636d6170;
const TAG_TTCF = 0x74746366;
const TAG_WOFF = 0x774f4646;
const TAG_WOFF2 = 0x774f4632;
const MAX_CODEPOINT = 0x10ffff;

function range(start, end) {
  const out = [];
  for (let cp = start; cp <= end; cp++) out.push(cp);
  return out;
}

// Printable ASCII, NBSP, the complete precomposed Vietnamese alphabet and the
// đồng sign. Combining marks are excluded because standard Unicode input is
// normalized to NFC; fonts that omit NFD marks still render Vietnamese.
export const VIETNAMESE_TEXT_CODEPOINTS = Object.freeze([
  ...range(0x0020, 0x007e),
  0x00a0,
  ...range(0x00c0, 0x00c3), ...range(0x00c8, 0x00ca), ...range(0x00cc, 0x00cd),
  ...range(0x00d2, 0x00d5), ...range(0x00d9, 0x00da), 0x00dd,
  ...range(0x00e0, 0x00e3), ...range(0x00e8, 0x00ea), ...range(0x00ec, 0x00ed),
  ...range(0x00f2, 0x00f5), ...range(0x00f9, 0x00fa), 0x00fd,
  ...range(0x0102, 0x0103), ...range(0x0110, 0x0111), ...range(0x0128, 0x0129),
  ...range(0x0168, 0x0169), ...range(0x01a0, 0x01a1), ...range(0x01af, 0x01b0),
  ...range(0x1ea0, 0x1ef9),
  0x20ab,
]);

function asBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new TypeError("Font bytes must be an ArrayBuffer or typed array");
}

function readU16(bytes, offset) {
  if (!Number.isInteger(offset) || offset < 0 || offset + 2 > bytes.length) {
    throw new RangeError("Truncated 16-bit font value");
  }
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readI16(bytes, offset) {
  const value = readU16(bytes, offset);
  return value & 0x8000 ? value - 0x10000 : value;
}

function readU32(bytes, offset) {
  if (!Number.isInteger(offset) || offset < 0 || offset + 4 > bytes.length) {
    throw new RangeError("Truncated 32-bit font value");
  }
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function format4Covers(bytes, base, codepoints) {
  const length = readU16(bytes, base + 2);
  const end = base + length;
  if (length < 16 || end > bytes.length) return new Set();
  const segCountX2 = readU16(bytes, base + 6);
  if (segCountX2 < 2 || (segCountX2 & 1)) return new Set();
  const segCount = segCountX2 / 2;
  const endCodes = base + 14;
  const startCodes = endCodes + segCount * 2 + 2;
  const deltas = startCodes + segCount * 2;
  const rangeOffsets = deltas + segCount * 2;
  if (rangeOffsets + segCount * 2 > end) return new Set();
  const out = new Set();
  for (const cp of codepoints) {
    if (cp < 0 || cp > 0xffff) continue;
    let lo = 0;
    let hi = segCount - 1;
    let segment = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (readU16(bytes, endCodes + mid * 2) >= cp) {
        segment = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    if (segment < 0) continue;
    const startCode = readU16(bytes, startCodes + segment * 2);
    const endCode = readU16(bytes, endCodes + segment * 2);
    if (cp < startCode || cp > endCode) continue;
    const delta = readI16(bytes, deltas + segment * 2);
    const rangeOffset = readU16(bytes, rangeOffsets + segment * 2);
    let glyph = 0;
    if (rangeOffset === 0) {
      glyph = (cp + delta) & 0xffff;
    } else {
      const glyphOffset = rangeOffsets + segment * 2 + rangeOffset + (cp - startCode) * 2;
      if (glyphOffset < rangeOffsets + segCount * 2 || glyphOffset + 2 > end) continue;
      glyph = readU16(bytes, glyphOffset);
      if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
    }
    if (glyph !== 0) out.add(cp);
  }
  return out;
}

function format6Covers(bytes, base, codepoints) {
  const length = readU16(bytes, base + 2);
  const end = base + length;
  if (length < 10 || end > bytes.length) return new Set();
  const firstCode = readU16(bytes, base + 6);
  const entryCount = readU16(bytes, base + 8);
  if (base + 10 + entryCount * 2 > end) return new Set();
  const out = new Set();
  for (const cp of codepoints) {
    const index = cp - firstCode;
    if (index < 0 || index >= entryCount) continue;
    if (readU16(bytes, base + 10 + index * 2) !== 0) out.add(cp);
  }
  return out;
}

function format12Covers(bytes, base, codepoints) {
  const length = readU32(bytes, base + 4);
  const end = base + length;
  if (length < 16 || end > bytes.length) return new Set();
  const groupCount = readU32(bytes, base + 12);
  const groups = base + 16;
  if (groups + groupCount * 12 > end) return new Set();
  const out = new Set();
  for (const cp of codepoints) {
    if (cp < 0 || cp > MAX_CODEPOINT) continue;
    let lo = 0;
    let hi = groupCount - 1;
    let group = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const offset = groups + mid * 12;
      if (readU32(bytes, offset + 4) >= cp) {
        group = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    if (group < 0) continue;
    const offset = groups + group * 12;
    const start = readU32(bytes, offset);
    const groupEnd = readU32(bytes, offset + 4);
    const startGlyph = readU32(bytes, offset + 8);
    if (cp < start || cp > groupEnd || groupEnd > MAX_CODEPOINT) continue;
    const glyph = startGlyph + cp - start;
    if (glyph > 0 && glyph <= 0xffff) out.add(cp);
  }
  return out;
}

export function cmapCoversCodepoints(input, codepoints = VIETNAMESE_TEXT_CODEPOINTS) {
  const bytes = asBytes(input);
  const wanted = [...new Set(codepoints)].filter((cp) => Number.isInteger(cp) && cp >= 0 && cp <= MAX_CODEPOINT);
  if (!wanted.length || readU16(bytes, 0) !== 0 || readU16(bytes, 2) < 1) return false;
  const recordCount = readU16(bytes, 2);
  if (4 + recordCount * 8 > bytes.length) return false;
  const covered = new Set();
  for (let i = 0; i < recordCount; i++) {
    const record = 4 + i * 8;
    const platform = readU16(bytes, record);
    const encoding = readU16(bytes, record + 2);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    const base = readU32(bytes, record + 4);
    if (base + 2 > bytes.length) continue;
    const format = readU16(bytes, base);
    let found;
    if (format === 4) found = format4Covers(bytes, base, wanted);
    else if (format === 6) found = format6Covers(bytes, base, wanted);
    else if (format === 12) found = format12Covers(bytes, base, wanted);
    else continue;
    for (const cp of found) covered.add(cp);
    if (covered.size === wanted.length) return true;
  }
  return wanted.every((cp) => covered.has(cp));
}

function sfntCovers(bytes, directoryOffset, codepoints) {
  if (directoryOffset + 12 > bytes.length) return false;
  if (!SFNT_VERSIONS.has(readU32(bytes, directoryOffset))) return false;
  const tableCount = readU16(bytes, directoryOffset + 4);
  if (directoryOffset + 12 + tableCount * 16 > bytes.length) return false;
  for (let i = 0; i < tableCount; i++) {
    const record = directoryOffset + 12 + i * 16;
    if (readU32(bytes, record) !== TAG_CMAP) continue;
    const offset = readU32(bytes, record + 8);
    const length = readU32(bytes, record + 12);
    if (offset + length > bytes.length) return false;
    return cmapCoversCodepoints(bytes.subarray(offset, offset + length), codepoints);
  }
  return false;
}

function collectionCovers(bytes, codepoints) {
  if (bytes.length < 12) return false;
  const count = readU32(bytes, 8);
  if (count < 1 || 12 + count * 4 > bytes.length) return false;
  for (let i = 0; i < count; i++) {
    if (sfntCovers(bytes, readU32(bytes, 12 + i * 4), codepoints)) return true;
  }
  return false;
}

async function inflate(bytes) {
  if (typeof DecompressionStream !== "function" || typeof Response !== "function") return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

async function woffCovers(bytes, codepoints) {
  if (bytes.length < 44) return false;
  const tableCount = readU16(bytes, 12);
  if (44 + tableCount * 20 > bytes.length) return false;
  for (let i = 0; i < tableCount; i++) {
    const record = 44 + i * 20;
    if (readU32(bytes, record) !== TAG_CMAP) continue;
    const offset = readU32(bytes, record + 4);
    const compressedLength = readU32(bytes, record + 8);
    const originalLength = readU32(bytes, record + 12);
    if (offset + compressedLength > bytes.length || compressedLength > originalLength) return false;
    const stored = bytes.subarray(offset, offset + compressedLength);
    const cmap = compressedLength === originalLength ? stored : await inflate(stored);
    return !!cmap && cmap.length === originalLength && cmapCoversCodepoints(cmap, codepoints);
  }
  return false;
}

export async function fontBytesSupportVietnamese(input, codepoints = VIETNAMESE_TEXT_CODEPOINTS) {
  try {
    const bytes = asBytes(input);
    if (bytes.length < 4 || !codepoints.length) return false;
    const signature = readU32(bytes, 0);
    if (signature === TAG_WOFF2) return false;
    if (signature === TAG_WOFF) return await woffCovers(bytes, codepoints);
    if (signature === TAG_TTCF) return collectionCovers(bytes, codepoints);
    return sfntCovers(bytes, 0, codepoints);
  } catch {
    return false;
  }
}

export async function fontDataSupportsVietnamese(fontData, codepoints = VIETNAMESE_TEXT_CODEPOINTS) {
  try {
    if (!fontData || typeof fontData.blob !== "function") return false;
    const blob = await fontData.blob();
    return await fontBytesSupportVietnamese(await blob.arrayBuffer(), codepoints);
  } catch {
    return false;
  }
}
