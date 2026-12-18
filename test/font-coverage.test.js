import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync } from "node:zlib";
import {
  VIETNAMESE_TEXT_CODEPOINTS,
  cmapCoversCodepoints,
  fontBytesSupportVietnamese,
  fontDataSupportsVietnamese,
} from "../src/font-coverage.js";

const u16 = (value) => [(value >> 8) & 255, value & 255];
const u32 = (value) => [
  (value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255,
];
const bytes = (...parts) => Uint8Array.from(parts.flatMap((part) =>
  part instanceof Uint8Array || Array.isArray(part) ? [...part] : u16(part)));
const tag = (text) => [...text].map((ch) => ch.charCodeAt(0));

function codepointGroups(codepoints) {
  const sorted = [...new Set(codepoints)].sort((a, b) => a - b);
  const groups = [];
  for (const cp of sorted) {
    const last = groups.at(-1);
    if (last && cp === last.end + 1) last.end = cp;
    else groups.push({ start: cp, end: cp });
  }
  return groups.map(({ start, end }) => ({ start, end, startGlyph: 1 }));
}

function format12(groups) {
  const length = 16 + groups.length * 12;
  return bytes(
    u16(12), u16(0), u32(length), u32(0), u32(groups.length),
    ...groups.flatMap((group) => [u32(group.start), u32(group.end), u32(group.startGlyph)]),
  );
}

function cmap(...subtables) {
  const headerLength = 4 + subtables.length * 8;
  const records = [];
  const bodies = [];
  let offset = headerLength;
  for (const subtable of subtables) {
    const { platform = 3, encoding = 10, data } = subtable;
    records.push(platform, encoding, u32(offset));
    bodies.push(data);
    offset += data.length;
  }
  return bytes(u16(0), u16(subtables.length), ...records, ...bodies);
}

function sfnt(cmapTable, signature = [0, 1, 0, 0], directoryOffset = 0) {
  const tableOffset = directoryOffset + 28;
  return bytes(
    signature, u16(1), u16(0), u16(0), u16(0),
    tag("cmap"), u32(0), u32(tableOffset), u32(cmapTable.length),
    cmapTable,
  );
}

function woff(cmapTable, { compress = false } = {}) {
  const stored = compress ? Uint8Array.from(deflateSync(cmapTable)) : cmapTable;
  const tableOffset = 64;
  const length = tableOffset + stored.length;
  return bytes(
    tag("wOFF"), [0, 1, 0, 0], u32(length), u16(1), u16(0), u32(length), u16(1), u16(0),
    u32(0), u32(0), u32(0), u32(0), u32(0),
    tag("cmap"), u32(tableOffset), u32(stored.length), u32(cmapTable.length), u32(0),
    stored,
  );
}

test("format 12 coverage requires every precomposed Vietnamese codepoint", async () => {
  const complete = cmap({ data: format12(codepointGroups(VIETNAMESE_TEXT_CODEPOINTS)) });
  const font = sfnt(complete);
  assert.equal(cmapCoversCodepoints(complete), true);
  assert.equal(await fontBytesSupportVietnamese(font), true);

  const missingY = VIETNAMESE_TEXT_CODEPOINTS.filter((cp) => cp !== 0x1ef9);
  const missing = cmap({ data: format12(codepointGroups(missingY)) });
  assert.equal(cmapCoversCodepoints(missing), false);
  assert.equal(await fontBytesSupportVietnamese(sfnt(missing)), false);

  const missingDong = VIETNAMESE_TEXT_CODEPOINTS.filter((cp) => cp !== 0x20ab);
  assert.equal(cmapCoversCodepoints(cmap({ data: format12(codepointGroups(missingDong)) })), false);
});

test("format 4 delta and glyph-array lookups honor zero glyph ids and segment bounds", () => {
  const deltaTable = bytes(
    u16(4), u16(32), u16(0), u16(4), u16(4), u16(1), u16(0),
    u16(0x1ea0), u16(0xffff), u16(0),
    u16(0x0041), u16(0xffff),
    u16(1), u16(1),
    u16(0), u16(0),
  );
  assert.equal(cmapCoversCodepoints(cmap({ encoding: 1, data: deltaTable }), [0x0041]), true);
  assert.equal(cmapCoversCodepoints(cmap({ encoding: 1, data: deltaTable }), [0x1ea0]), true);
  assert.equal(cmapCoversCodepoints(cmap({ encoding: 1, data: deltaTable }), [0x0040]), false);
  assert.equal(cmapCoversCodepoints(cmap({ encoding: 1, data: deltaTable }), [0x1ea1]), false);

  const glyphArray = bytes(
    u16(4), u16(38), u16(0), u16(4), u16(4), u16(1), u16(0),
    u16(0x0043), u16(0xffff), u16(0),
    u16(0x0041), u16(0xffff),
    u16(0), u16(1),
    u16(4), u16(0),
    u16(1), u16(0), u16(2),
  );
  const table = cmap({ encoding: 1, data: glyphArray });
  for (const [cp, expected] of [[0x40, false], [0x41, true], [0x42, false], [0x43, true], [0x44, false]]) {
    assert.equal(cmapCoversCodepoints(table, [cp]), expected, `U+${cp.toString(16)}`);
  }
});

test("unicode lookup ignores non-Unicode records and unions multiple subtables", () => {
  const group = format12([{ start: 0x1ea0, end: 0x1ef9, startGlyph: 1 }]);
  const partial4 = bytes(
    u16(4), u16(32), u16(0), u16(4), u16(4), u16(1), u16(0),
    u16(0x007a), u16(0xffff), u16(0),
    u16(0x0041), u16(0xffff),
    u16(1), u16(1),
    u16(0), u16(0),
  );
  const unicode = cmap({ platform: 3, encoding: 10, data: group }, { platform: 3, encoding: 1, data: partial4 });
  assert.equal(cmapCoversCodepoints(unicode, [0x0041, 0x1ea0]), true);
  const macOnly = cmap({ platform: 1, encoding: 0, data: group });
  assert.equal(cmapCoversCodepoints(macOnly, [0x1ea0]), false);
});

test("collections and WOFF containers use the same cmap oracle", async () => {
  const complete = cmap({ data: format12(codepointGroups(VIETNAMESE_TEXT_CODEPOINTS)) });
  const face = sfnt(complete, [0, 1, 0, 0], 20);
  const collection = bytes(tag("ttcf"), u32(0x00010000), u32(2), u32(20), u32(20 + face.length),
    new Uint8Array(0), face);
  assert.equal(await fontBytesSupportVietnamese(collection), true);

  assert.equal(await fontBytesSupportVietnamese(woff(complete)), true);
  assert.equal(await fontBytesSupportVietnamese(woff(complete, { compress: true })), true);
  assert.equal(await fontBytesSupportVietnamese(bytes(tag("wOF2"), new Uint8Array(60))), false);
  assert.equal(await fontBytesSupportVietnamese(new Uint8Array(20)), false);
});

test("FontData failures fail closed and valid blobs are accepted", async () => {
  const complete = cmap({ data: format12(codepointGroups(VIETNAMESE_TEXT_CODEPOINTS)) });
  const font = sfnt(complete);
  assert.equal(await fontDataSupportsVietnamese({
    blob: async () => ({ arrayBuffer: async () => font.buffer }),
  }), true);
  assert.equal(await fontDataSupportsVietnamese({ blob: async () => { throw new Error("denied"); } }), false);
  assert.equal(await fontDataSupportsVietnamese({}), false);
});
