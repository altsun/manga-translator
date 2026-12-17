import assert from "node:assert/strict";
import { defaultStyle, fitText, wrapText } from "../../src/regions.js";

// Bounded exhaustive model for the typography contract shared by preview and
// export: a non-hyphenated word is indivisible; a hyphen is the only soft break;
// auto-fit either shrinks to fit an intact word or reports overflow at min size.

const lineHeight = 1.2;
const minSize = 7;
const unitCtx = {
  font: "700 12px sans-serif",
  measureText(text) {
    return { width: Array.from(text).length * 6 };
  },
};

function metricCtx() {
  return {
    font: "700 12px sans-serif",
    measureText(text) {
      const size = Number(this.font.match(/([0-9]+(?:\.[0-9]+)?)px/u)[1]);
      return { width: Array.from(text).length * size / 2 };
    },
  };
}

function widthAt(text, size) {
  return Array.from(text).length * size / 2;
}

function strings(alphabet, minLength, maxLength) {
  const out = [];
  let level = [""];
  for (let length = 1; length <= maxLength; length++) {
    level = level.flatMap((prefix) => Array.from(alphabet, (ch) => prefix + ch));
    if (length >= minLength) out.push(...level);
  }
  return out;
}

function atomicOracle(prefix, name, maxWidth) {
  const joined = `${prefix} ${name}`;
  return Array.from(joined).length * 6 <= maxWidth ? [joined] : [prefix, name];
}

function hyphenOracle(left, dash, right, maxWidth) {
  const whole = `${left}${dash}${right}`;
  return Array.from(whole).length * 6 <= maxWidth
    ? [whole] : [`${left}${dash}`, right];
}

function expectedAtomicFit(name, boxW, boxH, preferred) {
  const safeW = Math.max(8, boxW - 4);
  const cap = Math.floor(Math.max(minSize, Math.min(boxH, preferred, 160)));
  for (let size = cap; size >= minSize; size--) {
    const total = size * lineHeight;
    if (total <= boxH + 1 && widthAt(name, size) <= safeW + 0.5) {
      return { size, lines: [name], lh: total, total, overflow: false };
    }
  }
  const lh = minSize * lineHeight;
  return { size: minSize, lines: [name], lh, total: lh, overflow: true };
}

function assertAtomic(wrap, prefix, name, maxWidth) {
  assert.deepEqual(wrap([prefix, " ", name], maxWidth),
    atomicOracle(prefix, name, maxWidth));
}

function assertHyphenated(wrap, left, dash, right, maxWidth) {
  assert.deepEqual(wrap([`${left}${dash}${right}`], maxWidth),
    hyphenOracle(left, dash, right, maxWidth));
}

export function verifyLineWrappingPolicy() {
  const names = strings(["Y", "a", "Đ"], 1, 6);
  const prefixes = ["TÔI", "ĐẠI", "x"];
  const widths = [6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 72, 84, 100];
  let atomicStates = 0;
  for (const prefix of prefixes) for (const name of names) for (const maxWidth of widths) {
    assertAtomic((tokens, width) => wrapText(unitCtx, tokens, width), prefix, name, maxWidth);
    atomicStates++;
  }

  const halves = strings(["a", "Đ"], 1, 4);
  const hyphenWidths = [6, 12, 18, 24, 30, 36, 42, 48, 60];
  let hyphenStates = 0;
  for (const left of halves) for (const right of halves) for (const dash of ["-", "‐"])
    for (const maxWidth of hyphenWidths) {
      assertHyphenated((tokens, width) => wrapText(unitCtx, tokens, width),
        left, dash, right, maxWidth);
      hyphenStates++;
    }

  const fitNames = strings(["Y", "a", "Đ"], 2, 6);
  const safeWidths = [8, 14, 20, 26, 32, 40, 52, 64];
  let autoFitStates = 0;
  for (const name of fitNames) for (const safeW of safeWidths) for (const boxH of [8, 200])
    for (const preferred of [10, 16, 24]) {
      const boxW = safeW + 4;
      const ctx = metricCtx();
      const actual = fitText(ctx, name, boxW, boxH, defaultStyle(preferred));
      const oracle = expectedAtomicFit(name, boxW, boxH, preferred);
      assert.equal(actual.size, oracle.size, `font size for ${name} at ${safeW}/${boxH}/${preferred}`);
      assert.deepEqual(actual.lines, oracle.lines, "a name never splits across lines");
      assert.equal(actual.lh, oracle.lh);
      assert.equal(actual.total, oracle.total);
      assert.equal(Boolean(actual.overflow), oracle.overflow);
      autoFitStates++;
    }

  const screenshotPhrases = [
    "TÔI LÀ YATSUHASHI MIYAKO",
    "VẬY THÌ, ĐẠI DIỆN LỚP 2 SẼ LÀ YATSUHASHI.",
  ];
  let screenshotStates = 0;
  for (const phrase of screenshotPhrases) for (const preferred of [12, 18, 24])
    for (const width of [40, 48, 56, 64, 72, 88]) for (const height of [64, 120]) {
      const actual = fitText(metricCtx(), phrase, width, height, defaultStyle(preferred));
      assert.equal(actual.lines.join(" ").replace(/\s+/gu, " ").trim(), phrase);
      for (const token of phrase.split(/\s+/u)) {
        assert.ok(actual.lines.some((line) => line.split(/\s+/u).includes(token)),
          `screenshot token split across lines: ${token}`);
      }
      screenshotStates++;
    }

  function chunkingMutant(tokens, maxWidth) {
    const lines = [];
    let line = "";
    const flush = () => {
      lines.push(line.trimEnd());
      line = "";
    };
    for (const token of tokens) {
      if (token === " ") {
        if (line) line += " ";
        continue;
      }
      if (unitCtx.measureText(line + token).width <= maxWidth) {
        line += token;
        continue;
      }
      if (line) flush();
      const cells = Math.max(1, Math.floor(maxWidth / 6));
      for (let i = 0; i < token.length; i += cells) {
        if (line && unitCtx.measureText(line + token.slice(i, i + cells)).width > maxWidth) flush();
        line += token.slice(i, i + cells);
      }
    }
    flush();
    return lines.length ? lines : [""];
  }
  assert.throws(() => assertAtomic(chunkingMutant, "TÔI", "YATSUHASHI", 36),
    assert.AssertionError, "old character-splitting behavior must be rejected");
  assert.throws(() => assertHyphenated(chunkingMutant, "abcdef", "-", "ghijkl", 36),
    assert.AssertionError, "splitting a compound side between letters must be rejected");

  const states = atomicStates + hyphenStates + autoFitStates + screenshotStates;
  return {
    states,
    transitions: states,
    atomicStates,
    hyphenStates,
    autoFitStates,
    screenshotStates,
    negativeControls: 2,
  };
}
