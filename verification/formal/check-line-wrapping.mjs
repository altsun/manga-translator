import assert from "node:assert/strict";
import {
  AUTO_FIT_HYPHEN_RATIO,
  defaultStyle,
  fitText,
  wrapText,
} from "../../src/regions.js";

// Bounded exhaustive model for the typography contract shared by preview and
// export: ordinary/fixed wrapping never cuts a word; auto-fit preserves intact
// words down to the readable ratio, then may insert one balanced hyphen before
// shrinking further, or finally report overflow at the minimum font size.

const lineHeight = 1.2;
const minSize = 7;
const autoMinGraphemes = 8;
const autoMinSide = 3;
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

function autoHyphenOracle(name, maxWidth, size, boundaries = null) {
  const units = Array.from(name);
  if (units.length < autoMinGraphemes || units.length < autoMinSide * 2 ||
      /[-‐]/u.test(name) || widthAt(name, size) <= maxWidth) return [name];
  const cuts = boundaries
    ? boundaries.filter((cut) => cut >= autoMinSide &&
      units.length - cut >= autoMinSide)
    : Array.from({ length: units.length - autoMinSide * 2 + 1 },
      (_, index) => index + autoMinSide);
  if (!cuts.length) return [name];
  let best = null;
  for (const cut of cuts) {
    if (!/^\p{L}/u.test(units[cut - 1]) || !/^\p{L}/u.test(units[cut])) continue;
    const lines = [units.slice(0, cut).join("") + "-", units.slice(cut).join("")];
    const leftW = widthAt(lines[0], size);
    const rightW = widthAt(lines[1], size);
    if (leftW > maxWidth || rightW > maxWidth) continue;
    const score = {
      widthDelta: Math.abs(leftW - rightW),
      centerDelta: Math.abs(cut - units.length / 2),
      cut,
      lines,
    };
    if (!best ||
        score.widthDelta < best.widthDelta ||
        (score.widthDelta === best.widthDelta && score.centerDelta < best.centerDelta) ||
        (score.widthDelta === best.widthDelta && score.centerDelta === best.centerDelta &&
          score.cut < best.cut)) best = score;
  }
  return best?.lines ?? [name];
}

function expectedHybridFit(name, boxW, boxH, preferred, boundaries = null) {
  const safeW = Math.max(8, boxW - 4);
  const cap = Math.floor(Math.max(minSize, Math.min(boxH, preferred, 160)));
  const readable = Math.max(minSize, Math.ceil(cap * AUTO_FIT_HYPHEN_RATIO));
  const layoutAt = (size, allowHyphenation) => {
    const lines = allowHyphenation
      ? autoHyphenOracle(name, safeW, size, boundaries) : [name];
    const lh = size * lineHeight;
    const total = lines.length * lh;
    const widest = Math.max(...lines.map((line) => widthAt(line, size)));
    return {
      size, lines, lh, total, overflow: false,
      fits: total <= boxH + 1 && widest <= safeW + 0.5,
    };
  };
  const finish = ({ size, lines, lh, total, overflow }) => ({
    size, lines, lh, total, overflow,
  });
  for (let size = cap; size >= readable; size--) {
    const layout = layoutAt(size, false);
    if (layout.fits) return finish(layout);
  }
  for (let size = cap; size >= minSize; size--) {
    const layout = layoutAt(size, true);
    if (layout.fits) return finish(layout);
  }
  return finish({ ...layoutAt(minSize, true), overflow: true });
}

function assertAtomic(wrap, prefix, name, maxWidth) {
  assert.deepEqual(wrap([prefix, " ", name], maxWidth),
    atomicOracle(prefix, name, maxWidth));
}

function assertHyphenated(wrap, left, dash, right, maxWidth) {
  assert.deepEqual(wrap([`${left}${dash}${right}`], maxWidth),
    hyphenOracle(left, dash, right, maxWidth));
}

function assertHybridFit(fit, name, boxW, boxH, preferred, boundaries = null) {
  const actual = fit(name, boxW, boxH, preferred);
  const oracle = expectedHybridFit(name, boxW, boxH, preferred, boundaries);
  assert.equal(actual.size, oracle.size,
    `font size for ${name} at ${boxW}/${boxH}/${preferred}`);
  assert.deepEqual(actual.lines, oracle.lines, "hybrid line layout");
  assert.equal(actual.lh, oracle.lh);
  assert.equal(actual.total, oracle.total);
  assert.equal(Boolean(actual.overflow), oracle.overflow);
}

function moraNames(moras, minDepth, maxDepth) {
  const out = [];
  let level = [{ name: "", boundaries: [] }];
  for (let depth = 1; depth <= maxDepth; depth++) {
    level = level.flatMap((item) => moras.map((mora) => ({
      name: item.name + mora,
      boundaries: item.name
        ? [...item.boundaries, item.name.length] : [],
    })));
    if (depth >= minDepth) out.push(...level);
  }
  return out;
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

  const autoFitNames = strings(["L", "q"], 2, 10);
  let directAutoStates = 0;
  for (const name of autoFitNames) for (const maxWidth of
    [24, 30, 36, 42, 48, 54, 60, 66, 72, 84, 96, 108, 120]) {
    assert.deepEqual(wrapText(unitCtx, [name], maxWidth, true),
      autoHyphenOracle(name, maxWidth, 12));
    directAutoStates++;
  }

  const japaneseNames = [
    ...moraNames(["YA", "TSU", "HA", "SHI"], 2, 5),
    ...moraNames(["KA", "MI", "MO", "TO"], 2, 5),
  ];
  const japaneseWidths = [24, 30, 36, 42, 48, 54, 60, 66, 72];
  let japaneseDirectStates = 0;
  for (const { name, boundaries } of japaneseNames) for (const maxWidth of japaneseWidths) {
    assert.deepEqual(wrapText(unitCtx, [name], maxWidth, true),
      autoHyphenOracle(name, maxWidth, 12, boundaries));
    japaneseDirectStates++;
  }

  const safeWidths = [8, 14, 20, 26, 32, 40, 52, 64];
  let autoFitStates = 0;
  for (const name of autoFitNames) for (const safeW of safeWidths) for (const boxH of [8, 200])
    for (const preferred of [10, 16, 24]) {
      assertHybridFit((text, boxW, height, preferred_) =>
        fitText(metricCtx(), text, boxW, height, defaultStyle(preferred_)),
      name, safeW + 4, boxH, preferred);
      autoFitStates++;
    }

  const autoFitJapaneseNames = [
    ...moraNames(["YA", "TSU", "HA", "SHI"], 4, 4),
    ...moraNames(["KA", "MI", "MO", "TO"], 4, 4),
  ];
  let japaneseAutoFitStates = 0;
  for (const { name, boundaries } of autoFitJapaneseNames)
    for (const safeW of safeWidths) for (const boxH of [8, 200])
      for (const preferred of [10, 16, 24]) {
        assertHybridFit((text, boxW, height, preferred_) =>
          fitText(metricCtx(), text, boxW, height, defaultStyle(preferred_)),
        name, safeW + 4, boxH, preferred, boundaries);
        japaneseAutoFitStates++;
      }

  const screenshotPhrases = [
    "TÔI LÀ YATSUHASHI MIYAKO",
    "VẬY THÌ, ĐẠI DIỆN LỚP 2 SẼ LÀ YATSUHASHI.",
  ];
  let screenshotStates = 0;
  for (const phrase of screenshotPhrases) for (const preferred of [12, 18, 24])
    for (const width of [40, 48, 56, 64, 72, 88]) for (const height of [64, 120]) {
      const actual = fitText(metricCtx(), phrase, width, height, defaultStyle(preferred));
      const restored = actual.lines
        .map((line) => line.endsWith("-") ? line.slice(0, -1) : line)
        .join("").replace(/\s+/gu, "");
      assert.equal(restored, phrase.replace(/\s+/gu, ""));
      assert.ok(actual.lines.every((line) => !line.includes("-") || line.endsWith("-")));
      for (const token of phrase.split(/\s+/u)) {
        if (Array.from(token).length < autoMinGraphemes ||
            actual.lines.some((line) => line.split(/\s+/u).includes(token))) continue;
        assert.ok(actual.lines.some((line) => line.endsWith("-")),
          `missing automatic hyphen for split token: ${token}`);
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

  function shrinkOnlyMutant(name, boxW, boxH, preferred) {
    const safeW = Math.max(8, boxW - 4);
    const cap = Math.floor(Math.max(minSize, Math.min(boxH, preferred, 160)));
    for (let size = cap; size >= minSize; size--) {
      const lh = size * lineHeight;
      if (lh <= boxH + 1 && widthAt(name, size) <= safeW + 0.5) {
        return { size, lines: [name], lh, total: lh };
      }
    }
    return { size: minSize, lines: [name], lh: minSize * lineHeight,
      total: minSize * lineHeight, overflow: true };
  }
  assert.throws(() => assertHybridFit(shrinkOnlyMutant, "YYYYYYYYYY", 40, 200, 24),
    assert.AssertionError, "shrink-only behavior must be rejected when readability requires a hyphen");

  const states = atomicStates + hyphenStates + directAutoStates +
    japaneseDirectStates + autoFitStates + japaneseAutoFitStates + screenshotStates;
  return {
    states,
    transitions: states,
    atomicStates,
    hyphenStates,
    directAutoHyphenStates: directAutoStates,
    japaneseDirectStates,
    autoFitStates,
    japaneseAutoFitStates,
    screenshotStates,
    negativeControls: 3,
  };
}
