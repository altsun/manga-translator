import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { planTableTitleLayouts } from "../../src/table-title-layout.js";

// Synthetic scalable font: independent positions for the actual ink, not the
// planner's word-wrapping implementation or its calculated font cap.
const page = { width: 420, height: 280 };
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
  const boxes = [region(200, 2, 160, 35, "CONTENTS"), region(15, 245, 100, 28, "Dialogue")];
  boxes[1].cls = "text_bubble";
  const titles = [];
  const wanted = [];
  for (let i = 0; i < 4; i++) {
    const y = 46 + i * 49;
    const w = narrow ? 72 + 4 * i : 102 + 7 * i;
    const h = height + 2 * (i % 2);
    const title = region(90, y, w, h, alphabet.repeat(2).slice(0, lengths[i]), { align });
    const chapter = region(8, y, 55, h, "Section " + (i + 1));
    const number = region(365 - i, y, 28 + i, h, "" + (101 + i));
    if (mode === "custom" && i === 3) title.custom = true;
    if (mode === "moved" && i === 3) title.translationPosition = { x: 320, y: 264 };
    if (mode === "fixed" && i === 3) title.style.autoFit = false;
    if (mode === "multiline" && i === 3) title.text += "\nkept break";
    if (mode === "keep" && i === 3) title.style.keep = true;
    if (mode === "not-a-table") number.text = "label";
    boxes.push(chapter, title, number);
    titles.push(title);
    let lastSafeX = number.x - 4;
    if (obstacle && i === 1) {
      const manual = region(260, y, 22, h, "manual");
      manual.cls = "manual";
      boxes.push(manual);
      lastSafeX = 256;
    }
    if ((i !== 3 || mode === "ordinary") && mode !== "not-a-table") wanted.push({ title, lastSafeX });
  }
  return { boxes, titles, wanted, preferred, align };
}

// Enumerate candidate font sizes and check ink positions on a fixed lattice.
// Since each glyph has half-em advance and fills it in this font, its measured
// first-to-last edge is length*size/2. One CSS-line has 1.25em fixed height.
function inkOracle({ title, lastSafeX }, size, align) {
  const ink = size * title.text.length / 2;
  if (size * 1.25 > title.h) return null;
  for (let w = title.w; title.x + w <= lastSafeX; w++) {
    const start = align === "left" ? 2 : align === "right" ? w - 2 - ink : (w - ink) / 2;
    if (start < 2 || start + ink > w - 2) continue;
    return w;
  }
  return null;
}

function verifyCase(planner, fixture) {
  const { boxes, wanted, align, preferred } = fixture;
  const immutable = JSON.stringify(boxes);
  const sizes = wanted.map(item => {
    let best = 0;
    for (let size = 7; size <= preferred; size++) {
      if (inkOracle(item, size, align) !== null) best = size;
    }
    return best;
  });
  const validSizes = sizes.filter(x => x > 0).sort((a, b) => a - b);
  const median = validSizes[Math.floor(validSizes.length / 2)];
  const ordinary = validSizes.filter(size => size * 4 >= median * 3);
  const canShare = ordinary.length >= 3;
  const matched = planner(() => metrics, boxes, page, preferred);
  const permuted = planner(() => metrics, [...boxes].reverse(), page, preferred);
  assert.equal(JSON.stringify(boxes), immutable, "planner mutated project data");
  assert.equal(metrics.textBaseline, "alphabetic", "planner leaked context state");
  assert.equal(matched.size, canShare ? validSizes.length : 0, "unexpected title count");
  assert.equal(permuted.size, matched.size, "order changed group membership");
  for (const r of boxes) {
    const i = wanted.findIndex(item => item.title === r);
    const plan = matched.get(r);
    if (!canShare || i < 0 || !sizes[i]) {
      assert.equal(plan, undefined, "non-title or explicit override changed");
      continue;
    }
    const expected = sizes[i] * 4 < median * 3 ? sizes[i] : ordinary[0];
    assert.equal(plan?.layout.size, expected, "shared font not maximal for normal titles");
    assert.deepEqual(plan.layout.lines, [r.text], "TOC title wrapped or lost text");
    assert.equal(plan.h, r.h, "height of original row changed");
    assert.equal(plan.placement.y, r.y + r.h / 2, "baseline moved into a gutter");
    assert.equal(plan.placement.x - plan.w / 2, r.x, "title no longer anchored at source left");
    assert.equal(plan.w, inkOracle(wanted[i], expected, align), "render frame exceeds minimal safe width");
    assert.deepEqual(permuted.get(r), plan, "reordering changed title layout");
  }
}

export async function verifyTableTypography() {
  let states = 0;
  for (const narrow of [false, true])
    for (const height of [21, 27, 33])
      for (const lengths of [[12, 17, 19, 25], [12, 17, 19, 47], [16, 31, 32, 33]])
        for (const obstacle of [false, true])
          for (const mode of ["ordinary", "custom", "moved", "fixed", "keep", "multiline", "not-a-table"])
            for (const align of ["left", "center", "right"])
              for (const preferred of [16, 24, 30]) {
                verifyCase(planTableTitleLayouts, makeTable({ narrow, height, lengths, obstacle, mode, align, preferred }));
                states++;
              }

  const url = new URL("../../src/table-title-layout.js", import.meta.url);
  const source = (await readFile(url, "utf8")).replace('"./regions.js"', JSON.stringify(new URL("./regions.js", url).href));
  const a = { narrow: true, height: 31, lengths: [12, 21, 24, 39], obstacle: false, mode: "ordinary", align: "center", preferred: 24 };
  const negatives = [
    ["disable TOC", s => s.replace("if (!groups.length) return result;", "return result;"), a],
    ["ignore available gutter", s => s.replace("return max - title.x;", "return title.w;"), a],
    ["ignore manual override", s => s.replace("if (title.custom || title.translationPosition", "if (title.translationPosition"), { ...a, mode: "custom" }],
    ["paint through an obstacle", s => s.replace("for (const { region, box } of obstacles)", "for (const { region, box } of [])"), { ...a, obstacle: true, lengths: [12, 28, 19, 24] }],
    ["per-title sizing", s => s.replace("projected[i]);", "core[i].best);"), a],
    ["let an outlier shrink all rows", s => s.replace("Math.ceil(0.75 * median)", "MIN_SIZE"), { ...a, lengths: [12, 13, 14, 49] }],
  ];
  for (const [name, mutate, fixture] of negatives) {
    const changed = mutate(source);
    assert.notEqual(changed, source, `negative control did not edit source: ${name}`);
    const { planTableTitleLayouts: mutant } = await import("data:text/javascript;base64," + Buffer.from(changed).toString("base64"));
    assert.throws(() => verifyCase(mutant, makeTable(fixture)), assert.AssertionError, name);
  }
  return { states, negativeControls: negatives.length };
}
