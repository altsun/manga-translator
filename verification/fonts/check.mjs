#!/usr/bin/env node
/**
 * Bounded formal audit of the built-in Vietnamese handwriting fonts.
 *
 * The offline run checks the explicit registry, stylesheet and upstream cmap
 * manifest. `--live` re-downloads the official Google Fonts CSS and TTF files,
 * checks their SHA-256 digests and re-parses every cmap table. `--generate`
 * prints a fresh manifest to stdout for review.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { FONT_FAMILIES, fontFamilyName } from "../../src/regions.js";

const ROOT = new URL("../../", import.meta.url);
const MANIFEST_URL = new URL("./coverage.json", import.meta.url);

export const REQUIRED_FONTS = Object.freeze({
  Pangolin: ["400"],
  Itim: ["400"],
  "Playpen Sans": ["400", "700"],
  "Shantell Sans": ["400", "700"],
  "Fuzzy Bubbles": ["400", "700"],
});

const REQUIRED_FACES = Object.entries(REQUIRED_FONTS).flatMap(([family, weights]) =>
  weights.map((weight) => ({ family, weight })),
);
// Google's browser CSS partitions these three NFD-only marks outside every
// Latin subset. The TTF files still contain them, and the app's Be Vietnam Pro
// fallback handles them when a pasted string is decomposed instead of NFC.
const CSS_FALLBACK_MARKS = new Set([0x0302, 0x0306, 0x031b]);

// Independent oracle: printable ASCII plus the Vietnamese alphabet in Unicode
// NFC, the combining marks Google's Vietnamese subset uses, NBSP and đồng.
function codepointsFromRanges(ranges) {
  const out = [];
  for (const [start, end] of ranges) {
    for (let cp = start; cp <= end; cp++) out.push(cp);
  }
  return out;
}

export const REQUIRED_CODEPOINTS = Object.freeze(codepointsFromRanges([
  [0x0020, 0x007e], // printable ASCII
  [0x00a0, 0x00a0], // no-break space
  [0x00c0, 0x00c3], [0x00c8, 0x00ca], [0x00cc, 0x00cd],
  [0x00d2, 0x00d5], [0x00d9, 0x00da], [0x00dd, 0x00dd],
  [0x00e0, 0x00e3], [0x00e8, 0x00ea], [0x00ec, 0x00ed],
  [0x00f2, 0x00f5], [0x00f9, 0x00fa], [0x00fd, 0x00fd],
  [0x0102, 0x0103], [0x0110, 0x0111], [0x0128, 0x0129],
  [0x0168, 0x0169], [0x01a0, 0x01a1], [0x01af, 0x01b0],
  [0x0300, 0x0303], [0x0306, 0x0306], [0x0309, 0x0309],
  [0x031b, 0x031b], [0x0323, 0x0323],
  [0x1ea0, 0x1ef9],
  [0x20ab, 0x20ab],
]));

const GENERIC_UA = "Mozilla/5.0";
const CHROME_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function normalizeRanges(codepoints) {
  const sorted = [...new Set(codepoints)].sort((a, b) => a - b);
  const ranges = [];
  for (const cp of sorted) {
    const last = ranges.at(-1);
    if (last && cp === last[1] + 1) last[1] = cp;
    else ranges.push([cp, cp]);
  }
  return ranges;
}

function inRanges(ranges, cp) {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [start, end] = ranges[mid];
    if (cp < start) hi = mid - 1;
    else if (cp > end) lo = mid + 1;
    else return true;
  }
  return false;
}

const COVERAGE_BYTES = Math.ceil(REQUIRED_CODEPOINTS.length / 8);
const COVERAGE_HEX_LENGTH = COVERAGE_BYTES * 2;

function coverageHex(ranges) {
  const bytes = Buffer.alloc(COVERAGE_BYTES);
  for (let index = 0; index < REQUIRED_CODEPOINTS.length; index++) {
    if (inRanges(ranges, REQUIRED_CODEPOINTS[index])) {
      bytes[index >> 3] |= 1 << (index & 7);
    }
  }
  return bytes.toString("hex");
}

function clearCoverageBit(hex, index) {
  const bytes = Buffer.from(hex, "hex");
  bytes[index >> 3] &= ~(1 << (index & 7));
  return bytes.toString("hex");
}

function googleFontsHref(html) {
  for (const match of html.matchAll(/<link\b[^>]*>/gs)) {
    const href = /\bhref="([^"]+)"/u.exec(match[0])?.[1];
    if (href?.startsWith("https://fonts.googleapis.com/css2?")) return href.replaceAll("&amp;", "&");
  }
  throw new Error("Google Fonts stylesheet link was not found in index.html");
}

export function declaredFamilies(html) {
  const href = googleFontsHref(html);
  const url = new URL(href);
  const families = new Map();
  for (const raw of url.searchParams.getAll("family")) {
    const [encodedName, axis] = raw.split(":");
    const family = decodeURIComponent(encodedName.replaceAll("+", " "));
    const weights = axis?.startsWith("wght@")
      ? axis.slice(5).split(";").map(String) : ["400"];
    const existing = families.get(family) ?? new Set();
    for (const weight of weights) existing.add(weight);
    families.set(family, existing);
  }
  return families;
}

export function auditRegistry(registry) {
  const failures = [];
  const labels = new Set();
  const values = new Set();
  for (const [index, font] of registry.entries()) {
    if (!font.label?.trim()) failures.push(`font ${index} has an empty label`);
    if (!font.value?.trim()) failures.push(`font ${index} has an empty stack`);
    if (labels.has(font.label)) failures.push(`duplicate label: ${font.label}`);
    if (values.has(font.value)) failures.push(`duplicate stack: ${font.value}`);
    labels.add(font.label);
    values.add(font.value);
    if (!/sans-serif$/u.test(font.value || "")) {
      failures.push(`${font.label || index} lacks a generic sans-serif fallback`);
    }
  }
  for (const family of Object.keys(REQUIRED_FONTS)) {
    const matches = registry.filter((font) => fontFamilyName(font.value) === family);
    if (matches.length !== 1) {
      failures.push(`${family} must have exactly one built-in entry (found ${matches.length})`);
      continue;
    }
    const stack = matches[0].value;
    if (!stack.startsWith(`'${family}'`) || !stack.includes("'Be Vietnam Pro'")) {
      failures.push(`${family} must lead its stack and keep the Vietnamese fallback`);
    }
    if (!matches[0].label.startsWith(`${family} (`)) {
      failures.push(`${family} label must identify the family and its Vietnamese style`);
    }
    if (matches[0].vietnamese !== true) {
      failures.push(`${family} must be marked as Vietnamese-capable for automatic matching`);
    }
  }
  return failures;
}

export function auditStylesheet(html, registry) {
  const failures = [];
  const declared = declaredFamilies(html);
  for (const font of registry) {
    const family = fontFamilyName(font.value);
    if (family === "system-ui") continue;
    if (!declared.has(family)) failures.push(`${family} is missing from the Google Fonts link`);
    else if (!declared.get(family).has("400")) failures.push(`${family} lacks weight 400`);
  }
  for (const [family, weights] of Object.entries(REQUIRED_FONTS)) {
    for (const weight of weights) {
      if (!declared.get(family)?.has(weight)) {
        failures.push(`${family} weight ${weight} is missing from the Google Fonts link`);
      }
    }
  }
  return failures;
}

export function auditManifest(manifest) {
  const failures = [];
  let checked = 0;
  for (const { family, weight } of REQUIRED_FACES) {
    const face = manifest?.fonts?.[family]?.weights?.[weight];
    if (!face) {
      failures.push(`manifest has no face for ${family} ${weight}`);
      continue;
    }
    if (typeof face.requiredCoverageHex !== "string" ||
        !new RegExp(`^[0-9a-f]{${COVERAGE_HEX_LENGTH}}$`, "u").test(face.requiredCoverageHex)) {
      failures.push(`manifest coverage bitmask is malformed for ${family} ${weight}`);
      continue;
    }
    for (let index = 0; index < REQUIRED_CODEPOINTS.length; index++) {
      const cp = REQUIRED_CODEPOINTS[index];
      checked++;
      const byte = Number.parseInt(face.requiredCoverageHex.slice((index >> 3) * 2, (index >> 3) * 2 + 2), 16);
      if ((byte & (1 << (index & 7))) === 0) {
        failures.push(`${family} ${weight} is missing U+${cp.toString(16).toUpperCase().padStart(4, "0")}`);
      }
    }
  }
  return { failures, checked };
}

function requireBytes(view, offset, length, label) {
  if (offset < 0 || length < 0 || offset + length > view.byteLength) {
    throw new Error(`Truncated TTF table while reading ${label}`);
  }
}

// Parse the Unicode cmap subtables (formats 4 and 12) without external font
// libraries. Glyph id zero is the missing-glyph sentinel and is excluded.
export function parseTtfCmap(buffer) {
  const bytes = Buffer.from(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  requireBytes(view, 0, 12, "sfnt header");
  const tag = bytes.subarray(0, 4).toString("latin1");
  if (![0x00010000, 0x4f54544f, 0x74727565].includes(view.getUint32(0, false)) &&
      !["OTTO", "true"].includes(tag)) {
    throw new Error("Unsupported sfnt signature");
  }
  const tableCount = view.getUint16(4, false);
  requireBytes(view, 12, tableCount * 16, "table directory");
  let cmapOffset = -1;
  let cmapLength = 0;
  for (let i = 0; i < tableCount; i++) {
    const record = 12 + i * 16;
    if (bytes.subarray(record, record + 4).toString("latin1") === "cmap") {
      cmapOffset = view.getUint32(record + 8, false);
      cmapLength = view.getUint32(record + 12, false);
      break;
    }
  }
  if (cmapOffset < 0) throw new Error("TTF has no cmap table");
  requireBytes(view, cmapOffset, cmapLength, "cmap");
  const cmapEnd = cmapOffset + cmapLength;
  const recordCount = view.getUint16(cmapOffset + 2, false);
  requireBytes(view, cmapOffset + 4, recordCount * 8, "cmap records");
  const subtables = new Set();
  for (let i = 0; i < recordCount; i++) {
    const record = cmapOffset + 4 + i * 8;
    subtables.add(view.getUint32(record + 4, false));
  }
  const coverage = new Set();
  let parsedFormats = 0;
  for (const relativeOffset of subtables) {
    const base = cmapOffset + relativeOffset;
    requireBytes(view, base, 2, "cmap subtable format");
    if (base + 2 > cmapEnd) continue;
    const format = view.getUint16(base, false);
    if (format === 4) {
      requireBytes(view, base, 14, "cmap format 4 header");
      const length = view.getUint16(base + 2, false);
      if (length < 16 || base + length > cmapEnd) throw new Error("Invalid cmap format 4 length");
      const segmentCount = view.getUint16(base + 6, false) / 2;
      const endOffset = base + 14;
      const startOffset = endOffset + segmentCount * 2 + 2;
      const deltaOffset = startOffset + segmentCount * 2;
      const rangeOffset = deltaOffset + segmentCount * 2;
      requireBytes(view, rangeOffset, segmentCount * 2, "cmap format 4 arrays");
      for (let i = 0; i < segmentCount; i++) {
        const start = view.getUint16(startOffset + i * 2, false);
        const end = view.getUint16(endOffset + i * 2, false);
        if (start > end) throw new Error("Invalid cmap format 4 segment");
        const delta = view.getInt16(deltaOffset + i * 2, false);
        const offset = view.getUint16(rangeOffset + i * 2, false);
        for (let cp = start; cp <= end; cp++) {
          if (cp === 0xffff) continue;
          let glyph = 0;
          if (offset === 0) {
            glyph = (cp + delta) & 0xffff;
          } else {
            const glyphPosition = rangeOffset + i * 2 + offset + (cp - start) * 2;
            if (glyphPosition + 2 > base + length) throw new Error("Invalid cmap format 4 glyph index");
            glyph = view.getUint16(glyphPosition, false);
            if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
          }
          if (glyph !== 0) coverage.add(cp);
        }
      }
      parsedFormats++;
    } else if (format === 12) {
      requireBytes(view, base, 16, "cmap format 12 header");
      const length = view.getUint32(base + 4, false);
      if (length < 16 || base + length > cmapEnd) throw new Error("Invalid cmap format 12 length");
      const groupCount = view.getUint32(base + 12, false);
      requireBytes(view, base + 16, groupCount * 12, "cmap format 12 groups");
      for (let i = 0; i < groupCount; i++) {
        const group = base + 16 + i * 12;
        const start = view.getUint32(group, false);
        const end = view.getUint32(group + 4, false);
        const startGlyph = view.getUint32(group + 8, false);
        if (start > end || end > 0x10ffff) throw new Error("Invalid cmap format 12 range");
        for (let cp = start; cp <= end; cp++) {
          const glyph = startGlyph + (cp - start);
          if (glyph !== 0 && glyph <= 0xffff) coverage.add(cp);
        }
      }
      parsedFormats++;
    }
  }
  if (!parsedFormats) throw new Error("No supported Unicode cmap subtable found");
  return normalizeRanges(coverage);
}

function parseCssFontFaces(css) {
  const families = new Map();
  const blocks = css.matchAll(/@font-face\s*\{([^}]+)\}/gu);
  for (const [, body] of blocks) {
    const family = /font-family:\s*'([^']+)'/u.exec(body)?.[1];
    const weight = /font-weight:\s*(\d+)\s*;/u.exec(body)?.[1];
    if (!family || !weight) continue;
    const key = `${family}\u0000${weight}`;
    const current = families.get(key) ?? [];
    current.push(body);
    families.set(key, current);
  }
  return families;
}

function parseUnicodeRange(body) {
  const value = /unicode-range:\s*([^;]+);/u.exec(body)?.[1];
  if (!value) return [];
  const ranges = [];
  for (const token of value.split(",").map((part) => part.trim())) {
    const match = /^U\+([0-9a-f?]+)(?:-([0-9a-f]+))?$/iu.exec(token);
    if (!match) throw new Error(`Invalid unicode-range token: ${token}`);
    if (match[1].includes("?")) {
      const start = Number.parseInt(match[1].replaceAll("?", "0"), 16);
      const end = Number.parseInt(match[1].replaceAll("?", "f"), 16);
      ranges.push([start, end]);
    } else {
      const start = Number.parseInt(match[1], 16);
      const end = match[2] ? Number.parseInt(match[2], 16) : start;
      ranges.push([start, end]);
    }
  }
  return ranges;
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

async function fetchText(url, userAgent) {
  const response = await fetch(url, {
    headers: { "User-Agent": userAgent },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`GET ${url} returned HTTP ${response.status}`);
  return response.text();
}

async function fetchBytes(url) {
  const response = await fetch(url, {
    headers: { "User-Agent": GENERIC_UA },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`GET ${url} returned HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

function officialTtfUrls(css) {
  const faces = parseCssFontFaces(css);
  const urls = new Map();
  for (const { family, weight } of REQUIRED_FACES) {
    const blocks = faces.get(`${family}\u0000${weight}`) ?? [];
    const urlsForFace = blocks
      .map((body) => /src:\s*url\(([^)]+)\)\s*format\('truetype'\)/u.exec(body)?.[1])
      .filter(Boolean);
    assert.equal(urlsForFace.length, 1,
      `Google Fonts CSS must expose one TTF URL for ${family} ${weight}`);
    urls.set(`${family}\u0000${weight}`, urlsForFace[0]);
  }
  return urls;
}

async function buildManifest(html) {
  const href = googleFontsHref(html);
  const css = await fetchText(href, GENERIC_UA);
  const urls = officialTtfUrls(css);
  const manifest = {
    schemaVersion: 1,
    source: {
      stylesheet: href,
      retrieved: new Date().toISOString().slice(0, 10),
      note: "Coverage ranges are parsed from glyph-id-nonzero cmap entries in each official TTF instance.",
    },
    fonts: {},
  };
  for (const [family, weights] of Object.entries(REQUIRED_FONTS)) {
    manifest.fonts[family] = { weights: {} };
    for (const weight of weights) {
      const url = urls.get(`${family}\u0000${weight}`);
      const bytes = await fetchBytes(url);
      const coverageRanges = parseTtfCmap(bytes);
      const requiredCoverageHex = coverageHex(coverageRanges);
      const missing = REQUIRED_CODEPOINTS
        .filter((cp) => !inRanges(coverageRanges, cp))
        .map((cp) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`);
      assert.equal(missing.length, 0,
        `${family} ${weight} lacks required glyphs: ${missing.join(", ")}`);
      manifest.fonts[family].weights[weight] = {
        url,
        sha256: sha256(bytes),
        bytes: bytes.length,
        cmapEntries: coverageRanges.reduce((sum, [start, end]) => sum + end - start + 1, 0),
        requiredCoverageHex,
      };
    }
  }
  return manifest;
}

async function verifyLive(manifest, html) {
  const href = googleFontsHref(html);
  const css = await fetchText(href, GENERIC_UA);
  const official = officialTtfUrls(css);
  const checked = [];
  for (const { family, weight } of REQUIRED_FACES) {
    const key = `${family}\u0000${weight}`;
    const recorded = manifest.fonts?.[family]?.weights?.[weight];
    assert.ok(recorded, `Manifest is missing ${family} ${weight}`);
    assert.equal(recorded.url, official.get(key),
      `${family} ${weight} manifest URL is no longer the URL served by Google Fonts`);
    const bytes = await fetchBytes(recorded.url);
    assert.equal(sha256(bytes), recorded.sha256,
      `${family} ${weight} upstream bytes changed; review and refresh coverage.json`);
    assert.equal(bytes.length, recorded.bytes, `${family} ${weight} byte length changed`);
    const ranges = parseTtfCmap(bytes);
    assert.equal(coverageHex(ranges), recorded.requiredCoverageHex,
      `${family} ${weight} required-codepoint coverage differs from the reviewed manifest`);
    for (const cp of REQUIRED_CODEPOINTS) {
      assert.ok(inRanges(ranges, cp),
        `${family} ${weight} upstream cmap is missing U+${cp.toString(16).toUpperCase().padStart(4, "0")}`);
    }
    checked.push(`${family} ${weight}`);
  }

  const browserCss = await fetchText(href, CHROME_UA);
  const cssFaces = parseCssFontFaces(browserCss);
  for (const { family, weight } of REQUIRED_FACES) {
    const blocks = cssFaces.get(`${family}\u0000${weight}`) ?? [];
    const ranges = normalizeRanges(blocks.flatMap(parseUnicodeRange).flatMap(([start, end]) =>
      codepointsFromRanges([[start, end]])));
    for (const cp of REQUIRED_CODEPOINTS) {
      if (CSS_FALLBACK_MARKS.has(cp)) continue;
      assert.ok(inRanges(ranges, cp),
        `Browser Google Fonts CSS misses U+${cp.toString(16).toUpperCase().padStart(4, "0")} for ${family} ${weight}`);
    }
  }
  return checked;
}

function auditSourceWiring() {
  const failures = [];
  const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
  if (!/FONT_FAMILIES\.map\(\(f\) => fontFamilyName\(f\.value\)\)/u.test(main)) {
    failures.push("loadAppFonts must derive families from FONT_FAMILIES");
  }
  if (!/document\.fonts\.load\(`400 24px "\$\{name\}"`\)/u.test(main) ||
      !/document\.fonts\.load\(`700 24px "\$\{name\}"`\)/u.test(main)) {
    failures.push("loadAppFonts must request the 400 and 700 app weights");
  }
  if ((main.match(/const fontOptions = FONT_FAMILIES\.map\(/gu) ?? []).length !== 2) {
    failures.push("both global and per-region font selectors must be generated from FONT_FAMILIES");
  }
  return failures;
}

function verifyMutants() {
  const registry = structuredClone(FONT_FAMILIES);
  const missing = registry.filter((font) => fontFamilyName(font.value) !== "Pangolin");
  assert.ok(auditRegistry(missing).length > 0, "mutant without Pangolin must fail");

  const duplicate = structuredClone(FONT_FAMILIES);
  duplicate.push({ ...registry.find((font) => fontFamilyName(font.value) === "Itim") });
  assert.ok(auditRegistry(duplicate).length > 0, "mutant with duplicate Itim must fail");

  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const noPlaypen = html.replace("&family=Playpen+Sans:wght@400;700", "");
  assert.ok(auditStylesheet(noPlaypen, FONT_FAMILIES).length > 0,
    "stylesheet mutant without Playpen Sans must fail");

  const manifest = JSON.parse(readFileSync(MANIFEST_URL, "utf8"));
  const incomplete = structuredClone(manifest);
  const face = incomplete.fonts.Itim.weights["400"];
  face.requiredCoverageHex = clearCoverageBit(
    face.requiredCoverageHex,
    REQUIRED_CODEPOINTS.indexOf(0x1ef9),
  );
  assert.ok(auditManifest(incomplete).failures.length > 0,
    "coverage mutant without ỹ must fail");

  assert.ok(auditSourceWiring().length === 0, "production font-loading wiring is incomplete");
  return 4;
}

const args = new Set(process.argv.slice(2));
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

if (args.has("--generate")) {
  process.stdout.write(`${JSON.stringify(await buildManifest(html), null, 2)}\n`);
} else {
  const registryFailures = auditRegistry(FONT_FAMILIES);
  const stylesheetFailures = auditStylesheet(html, FONT_FAMILIES);
  const manifest = JSON.parse(readFileSync(MANIFEST_URL, "utf8"));
  const { failures: manifestFailures, checked } = auditManifest(manifest);
  const wiringFailures = auditSourceWiring();
  const failures = [...registryFailures, ...stylesheetFailures, ...manifestFailures, ...wiringFailures];
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exitCode = 1;
  } else {
    const mutantsRejected = verifyMutants();
    const live = args.has("--live") ? await verifyLive(manifest, html) : [];
    const faceCount = REQUIRED_FACES.length;
    const cmapEntries = REQUIRED_FACES.reduce((sum, { family, weight }) =>
      sum + manifest.fonts[family].weights[weight].cmapEntries, 0);
    console.log(JSON.stringify({
      model: "vietnamese-font-coverage",
      method: "exhaustive codepoint coverage audit with independent TTF cmap parser and browser CSS oracle",
      tool: `Node.js ${process.version}`,
      families: Object.keys(REQUIRED_FONTS),
      faces: faceCount,
      requiredCodepoints: REQUIRED_CODEPOINTS.length,
      coverageChecks: checked,
      upstreamCmapEntries: cmapEntries,
      negativeControlsRejected: mutantsRejected,
      liveVerifiedFaces: live,
      verdict: "PASS",
    }, null, 2));
  }
}
