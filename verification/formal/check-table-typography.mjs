import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { planTableTitleLayouts } from "../../src/table-title-layout.js";

// Model a scalable horizontal font with half-em glyph advances. This oracle
// enumerates legal ink positions in independently specified empty slots, not
// the planner's inference, font fitting, or width calculations.
const page = { width: 450, height: 330 };
const alphabet = "abcdefghijklmnopqrstuvwxyz";
const metrics = {
  font: "12px sans-serif", textAlign: "center", textBaseline: "alphabetic",
  measureText(text) {
    const size = Number(this.font.match(/(\d+)px/u)[1]);
    const width = Array.from(text).length * size / 2;
    return {
      width,
      actualBoundingBoxLeft: this.textAlign === "right" ? width : this.textAlign === "left" ? 0 : width / 2,
      actualBoundingBoxRight: this.textAlign === "right" ? 0 : this.textAlign === "left" ? width : width / 2,
      actualBoundingBoxAscent: size / 2, actualBoundingBoxDescent: size / 4,
    };
  },
};

function region(x, y, w, h, text, style = {}) {
  return {
    x, y, w, h, text, shape: "rect", cls: "text_free", rot: 0, source: "",
    style: { size: 40, lineHeight: 1.25, family: "sans-serif", weight: "700",
      autoFit: true, autoUppercase: false, align: "center", valign: "middle", ...style },
  };
}

function makeTable({ narrow, height, lengths, obstacle, mode, align, preferred }) {
  const header = region(200, 2, 160, 26, "CONTENTS");
  const dialogue = { ...region(15, 304, 100, 22, "Dialogue"), cls: "text_bubble" };
  const boxes = [header, dialogue];
  const expected = { chapter: [], title: [], label: [] };
  for (let i = 0; i < 5; i++) {
    const y = 45 + i * 49;
    const w = narrow ? 78 + 5 * i : 105 + 8 * i;
    const h = height + 2 * (i % 2);
    const title = region(90, y, w, h, alphabet.repeat(8).slice(0, lengths[i]), { align });
    const chapter = region(8, y, 48 + 4 * i, h, "Section " + (i + 1));
    const number = region(393 - (35 + 4 * i), y, 35 + 4 * i, h, "" + (101 + i));
    if (mode === "custom" && i === 3) title.custom = true;
    if (mode === "moved" && i === 3) title.translationPosition = { x: 320, y: 300 };
    if (mode === "fixed" && i === 3) title.style.autoFit = false;
    if (mode === "multiline" && i === 3) title.text += "\nkept break";
    if (mode === "keep" && i === 3) title.style.keep = true;
    if (mode === "not-a-table") number.text = "label";
    if (mode === "wrong-number" && i === 2) number.text = "900";
    const hasChapter = mode !== "missing-chapter" || i !== 1;
    const hasPage = mode !== "missing-label" || i !== 2;
    if (hasChapter) boxes.push(chapter);
    boxes.push(title);
    if (hasPage) boxes.push(number);
    if (obstacle && i === 1) {
      boxes.push({ ...region(260, y, 22, h, "manual"), cls: "manual" });
    }
    if (mode === "not-a-table") continue;
    if (hasChapter) expected.chapter.push({ cell: chapter, left: 8, right: 86, align: "left" });
    if (hasPage) expected.label.push({ cell: number, left: number.x, right: 393, align: "right" });
    const overridden = ["custom", "moved", "fixed", "keep", "multiline"].includes(mode) && i === 3;
    if (!overridden) {
      expected.title.push({
        cell: title, left: 90, right: align === "right" ? 90 + w
          : obstacle && i === 1 ? 256 : (hasPage ? number.x : 393 - 51) - 4,
        align: align === "right" ? "right" : "left",
      });
    }
  }
  return { boxes, expected, preferred };
}

// Compute the smallest allowable frame without consulting a layout result.
// The half-em font has zero side bearing, so at least 2px whitespace on both
// edges and sufficient line/glyph height are necessary and sufficient here.
function oracle(item, size) {
  const { cell, left, right, align } = item;
  const advance = size * cell.text.length / 2;
  if (size * 1.25 > cell.h) return null;
  for (let w = 1; w <= right - left; w++) {
    const x = align === "left" ? left : right - w;
    const first = align === "left" ? x + 2 : right - 2 - advance;
    if (first >= x + 2 && first + advance <= x + w - 2) return { w, x };
  }
  return null;
}

function verifyCase(planner, fixture) {
  const { boxes, expected, preferred } = fixture;
  const snapshot = JSON.stringify(boxes);
  const want = new Map();
  for (const [role, column] of Object.entries(expected)) {
    const supported = column.map(item => {
      const allowed = [];
      for (let size = 7; size <= preferred; size++) if (oracle(item, size)) allowed.push(size);
      return { item, allowed };
    }).filter(item => item.allowed.length);
    if (supported.length < 2) continue;
    const common = supported[0].allowed.filter(size => supported.every(item => item.allowed.includes(size))).at(-1);
    for (const { item } of supported) want.set(item.cell, { ...item, role, common, ...oracle(item, common) });
  }
  const matched = planner(() => metrics, boxes, page, preferred);
  const permuted = planner(() => metrics, [...boxes].reverse(), page, preferred);
  assert.equal(JSON.stringify(boxes), snapshot, "project mutated");
  assert.equal(metrics.textBaseline, "alphabetic", "context state leaked");
  assert.equal(matched.size, want.size, "incorrect scopes");
  assert.equal(permuted.size, matched.size, "order changed eligibility");
  const rendered = [...matched.values()];
  for (let i = 0; i < rendered.length; i++) for (let j = i + 1; j < rendered.length; j++) {
    const a = rendered[i], b = rendered[j];
    assert.ok(Math.abs(a.placement.x - b.placement.x) >= (a.w + b.w) / 2 ||
      Math.abs(a.placement.y - b.placement.y) >= (a.h + b.h) / 2, "projected frames collide");
  }
  for (const r of boxes) {
    const actual = matched.get(r);
    const predicted = want.get(r);
    if (!predicted) {
      assert.equal(actual, undefined, "unrelated, unfit or overridden region changed");
      continue;
    }
    assert.equal(actual?.role, predicted.role, "incorrect column");
    assert.equal(actual.align, predicted.align, "source edge alignment lost");
    assert.equal(actual.layout.size, predicted.common, "font size is not uniformly maximal in column");
    assert.deepEqual(actual.layout.lines, [r.text], "text wrapped, rewritten or lost");
    assert.equal(actual.h, r.h, "projection changed row height");
    assert.equal(actual.placement.y, r.y + r.h / 2, "projection drifted from source row");
    assert.equal(actual.placement.x - actual.w / 2, predicted.x, "projection lost source anchor");
    assert.equal(actual.w, predicted.w, "projection exceeded its narrow safe frame");
    assert.deepEqual(permuted.get(r), actual, "order changed layout");
  }
}

function verifyMergedRow(planner, { jitter, h, preferred, separator, mode }) {
  const align = mode === "explicit-left" ? "left" : "center";
  const fixture = makeTable({
    narrow: false, height: h, lengths: [12, 17, 19, 25, 22],
    obstacle: false, mode: "ordinary", align, preferred,
  });
  const row = 2;
  const owner = fixture.expected.title[row].cell;
  const label = fixture.expected.label[row].cell;
  const chapter = fixture.expected.chapter[row].cell;
  const body = "[An unusual tale 2]";
  const digits = mode === "disagreement" ? "999" : "103";
  owner.source = "[Another title]" + (mode === "fullwidth" ? "１０３" : mode === "out-of-order" ? "999" : "103");
  owner.text = body + separator + (mode === "out-of-order" ? "999" : digits);
  owner.w = 393 + jitter - owner.x;
  const boxes = fixture.boxes.filter(cell => cell !== label || mode === "already-separate");
  if (mode === "attached-digit") owner.source = "Another title103";
  if (mode === "ocr-delimiter") owner.source = "[Another title| " + digits;
  if (mode === "trailing-mark") owner.source = "[Another title] " + digits + ". ";
  if (mode === "plain-space") owner.source = "Another title " + digits;
  if (mode === "short-rail") owner.w = 333 - owner.x;
  if (mode === "misaligned-style") owner.style.align = "right";
  if (mode === "manual") owner.custom = true;
  if (mode === "moved-chapter") chapter.translationPosition = { x: 214, y: owner.y + owner.h / 2 };

  const font = mode === "unfit-part" ? { ...metrics, measureText(text) {
    if (text === "103") return {
      width: 1000, actualBoundingBoxLeft: 1000, actualBoundingBoxRight: 0,
      actualBoundingBoxAscent: 5, actualBoundingBoxDescent: 2,
    };
    return metrics.measureText.call(this, text);
  } } : metrics;
  const original = JSON.stringify(boxes);
  const plans = planner(() => font, boxes, page, preferred);
  const expectedValid = ["supported", "fullwidth", "ocr-delimiter", "trailing-mark", "plain-space",
    "explicit-left"].includes(mode);
  const merged = plans.get(owner);
  assert.equal(JSON.stringify(boxes), original, "fused row modified the owner archive");
  assert.ok([...plans.keys()].every(cell => boxes.includes(cell)), "virtual rail became a region owner");
  if (!expectedValid) {
    assert.equal(merged?.fragments, undefined, "number falsely recovered from an uncertain or edited source");
    if (mode === "unfit-part") assert.equal(merged, undefined, "half of the row was silently dropped");
    return;
  }
  assert.equal(merged?.fragments.length, 2, "confirmed merged line did not split for display");
  assert.equal(merged.separator, separator, "combined text lost its original separator");
  const [title, pageLabel] = merged.fragments;
  assert.equal(title.layout.lines[0], body, "title punctuation/digits were changed");
  assert.equal(pageLabel.layout.lines[0], "103", "page marker changed");
  const railEnd = 393, railStart = 393 - 51;
  const makeOracleCell = (text, c, left, right, align) => ({ cell: { ...c, text }, left, right, align });
  const titlePeers = fixture.expected.title.filter((_, i) => i !== row);
  const titleSlot = makeOracleCell(body, owner, 90, railStart - 4, "left");
  const rightBound = makeOracleCell(digits, owner, railStart, railEnd, "right");
  const findSize = (own, peers) => {
    const slots = [own, ...peers];
    for (let size = preferred; size >= 7; size--) {
      if (slots.every(slot => oracle(slot, size))) return size;
    }
    return null;
  };
  const expectedTitle = findSize(titleSlot, titlePeers);
  const expectedPage = findSize(rightBound, fixture.expected.label.filter((_, i) => i !== row));
  assert.equal(title.layout.size, expectedTitle, "fused title did not join the largest safe shared font");
  assert.equal(pageLabel.layout.size, expectedPage, "fused label did not join the page-number font");
  assert.equal(title.placement.x - title.w / 2, 90, "fused title start drifted");
  assert.equal(pageLabel.placement.x + pageLabel.w / 2, railEnd, "fused page rail drifted");
  assert.ok(pageLabel.placement.x - pageLabel.w / 2 - (title.placement.x + title.w / 2) >= 4,
    "title and number projections overlap");
}

export async function verifyTableTypography() {
  let states = 0;
  for (const narrow of [false, true])
    for (const height of [21, 27, 33])
      for (const lengths of [[12, 17, 19, 25, 22], [12, 17, 19, 96, 40], [16, 31, 32, 33, 20]])
        for (const obstacle of [false, true])
          for (const mode of ["ordinary", "custom", "moved", "fixed", "keep", "multiline",
            "not-a-table", "wrong-number", "missing-label", "missing-chapter"])
            for (const align of ["left", "center", "right"])
              for (const preferred of [16, 24, 30]) {
                const input = { narrow, height, lengths, obstacle, mode, align, preferred };
                try { verifyCase(planTableTitleLayouts, makeTable(input)); }
                catch (cause) { throw new Error(JSON.stringify(input), { cause }); }
                states++;
              }

  const url = new URL("../../src/table-title-layout.js", import.meta.url);
  const source = (await readFile(url, "utf8")).replace('"./regions.js"', JSON.stringify(new URL("./regions.js", url).href));
  const a = { narrow: true, height: 31, lengths: [12, 21, 24, 39, 14], obstacle: false, mode: "ordinary", align: "center", preferred: 24 };
  const ambiguous = makeTable({ ...a, lengths: [10, 11, 12, 13, 14] });
  for (const { cell } of ambiguous.expected.title) cell.w = 180;
  const neutral = planTableTitleLayouts(() => metrics, ambiguous.boxes, page, 24);
  assert.equal(ambiguous.expected.title.filter(({ cell }) => neutral.get(cell)?.align === "center").length,
    5, "equal-width source boxes must not invent an edge");

  const negatives = [
    ["disable TOC", s => s.replace("if (!groups.length) return result;", "return result;"), a],
    ["force center", s => s.replace("const align = columnAlignment(group.seed, role);", 'const align = "center";'), a],
    ["ignore manual override", s => s.replace("if (!cell || cell.custom || cell.translationPosition", "if (!cell || cell.translationPosition"), { ...a, mode: "custom" }],
    ["paint through an obstacle", s => s.replace("for (const { region, box, moved } of obstacles)", "for (const { region, box, moved } of [])"), { ...a, obstacle: true, lengths: [12, 28, 19, 24, 15] }],
    ["per-cell sizing", s => s.replace("projected[i]);", "options[i].best);"), a],
    ["don't recover partial rows", s => s.replace("if (!chapter && !label) continue;", "if (!chapter || !label) continue;"), { ...a, mode: "missing-label" }],
  ];
  for (const [name, mutate, fixture] of negatives) {
    const changed = mutate(source);
    assert.notEqual(changed, source, `negative control did not edit source: ${name}`);
    const { planTableTitleLayouts: mutant } = await import("data:text/javascript;base64," + Buffer.from(changed).toString("base64"));
    assert.throws(() => verifyCase(mutant, makeTable(fixture)), assert.AssertionError, name);
  }
  let mergedStates = 0;
  for (const jitter of [-5, 0, 5, 20])
    for (const h of [21, 28, 34])
      for (const preferred of [16, 24, 30])
        for (const separator of ["", " ", "  "])
          for (const mode of ["supported", "fullwidth", "disagreement", "out-of-order",
            "manual", "moved-chapter", "already-separate", "attached-digit", "ocr-delimiter",
            "trailing-mark", "plain-space", "short-rail", "explicit-left",
            "misaligned-style", "unfit-part"]) {
            const input = { jitter, h, preferred, mode, separator };
            try { verifyMergedRow(planTableTitleLayouts, input); }
            catch (cause) { throw new Error(JSON.stringify(input), { cause }); }
            mergedStates++;
          }
  const mergedMutants = [
    ["omit fused inference", s => s.replace("observedLabel ? null : fusedContentsTitle", "true ? null : fusedContentsTitle"), "supported"],
    ["accept disagreeing OCR and translation", s => s.replace("source.number !== translated.number", "false"), "disagreement"],
    ["accept unrelated terminal digits", s => s.replace("!(previous.number < source.number && source.number < next.number)", "false"), "out-of-order"],
    ["split digits attached to a word", s => s.replace("/[\\p{L}\\p{N}]$/u.test(prefix)", "false")
      .replace("if (!separator && !CLOSING_DELIMITER.test(body)) return null;", "if (false) return null;"),
      "attached-digit"],
    ["require an intact OCR closing delimiter", s => s.replace("if (!separator && !CLOSING_DELIMITER.test(body)) return null;", "if (!CLOSING_DELIMITER.test(body)) return null;"), "ocr-delimiter"],
    ["reject an OCR trailing mark on the source", s => s.replace("terminalNumber(title.source, { source: true })", "terminalNumber(title.source)"), "trailing-mark"],
    ["require a tight merged right rail", s => s.replace("1.25 * height", "0.1 * height"), "supported"],
    ["override a mismatched explicit alignment", s => s.replace(
      'style.align === "right" || (style.align === "left" && columnAlignment(seeds, "title") !== "left")',
      "false"), "misaligned-style"],
    ["ignore moved chapter", s => s.replace("else if (moved || (", "else if (false || ("), "moved-chapter"],
    ["publish title without numeric suffix", s => s.replace("else result.delete(row.title);", "else if (!body) result.delete(row.title);"), "unfit-part"],
  ];
  for (const [name, mutate, mode] of mergedMutants) {
    const changed = mutate(source);
    assert.notEqual(changed, source, "fused negative control did not edit source: " + name);
    const { planTableTitleLayouts: mutant } = await import("data:text/javascript;base64," + Buffer.from(changed).toString("base64"));
    assert.throws(() => verifyMergedRow(mutant, { jitter: name === "require a tight merged right rail" ? 20 : 5,
      h: 28, preferred: 24, mode, separator: " " }),
      assert.AssertionError, name);
  }
  return { states, mergedStates, negativeControls: negatives.length + mergedMutants.length };
}
