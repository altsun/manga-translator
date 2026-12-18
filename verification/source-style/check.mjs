#!/usr/bin/env node
/**
 * Bounded exhaustive verification for source color, outline and italic
 * inference plus manual-edit protection. See SPEC.md beside this file.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sourceMaskFromRgba } from "../../src/font-match.js";
import { applyFontMatchToRegion } from "../../src/font-match.js";
import { defaultStyle } from "../../src/regions.js";
import {
  SOURCE_STYLE_KEYS,
  applySourceStyleToRegion,
  inferSourceStyle,
  normalizeManualStyleKeys,
} from "../../src/source-style.js";

const STYLE_KEYS = [...SOURCE_STYLE_KEYS];
const hex = (rgb) => `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}`;

function fixture({
  width = 90,
  height = 40,
  background = [60, 60, 60],
  fill = [255, 255, 255],
  outline = [0, 0, 0],
  outlineWidth = 0,
  lean = 0,
  grain = false,
  softEdge = null,
} = {}) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const foreground = new Uint8Array(width * height);
  const fillMask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const delta = grain ? ((x * 7 + y * 11) % 13) - 6 : 0;
      const color = background.map((channel) => Math.max(0, Math.min(255, channel + delta)));
      rgba.set([...color, 255], (y * width + x) * 4);
    }
  }
  for (const left of [20, 40, 60]) {
    for (let y = 10; y < 30; y++) {
      for (let x = left; x < left + 5; x++) {
        const xx = x + Math.round(lean * (height / 2 - y));
        if (xx >= 0 && xx < width) fillMask[y * width + xx] = 1;
      }
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!fillMask[y * width + x]) continue;
      foreground[y * width + x] = 1;
      rgba.set([...fill, 255], (y * width + x) * 4);
      for (let dy = -outlineWidth; dy <= outlineWidth; dy++) {
        for (let dx = -outlineWidth; dx <= outlineWidth; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || xx >= width || yy < 0 || yy >= height ||
              fillMask[yy * width + xx]) continue;
          rgba.set([...outline, 255], (yy * width + xx) * 4);
        }
      }
    }
  }
  if (softEdge) {
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const p = y * width + x;
        if (foreground[p]) continue;
        let touching = false;
        for (let dy = -1; dy <= 1 && !touching; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const q = (y + dy) * width + x + dx;
            if (foreground[q]) { touching = true; break; }
          }
        }
        if (touching) rgba.set([...softEdge, 255], p * 4);
      }
    }
  }
  return { rgba, foreground, width, height };
}

function verifyColorAndOutline() {
  let states = 0;
  const brightFills = [
    [255, 255, 255], [230, 75, 106], [255, 225, 74],
    [121, 230, 210], [191, 168, 255], [180, 180, 180],
  ];
  for (const fill of brightFills) {
    const { rgba, foreground, width, height } = fixture({ fill });
    const style = inferSourceStyle(rgba, width, height, foreground);
    assert.equal(style.color, hex(fill));
    assert.equal(style.outline, false);
    assert.equal(style.outlineWidth, 0);
    states++;
  }
  for (const fill of [[32, 32, 32], [17, 17, 17], [45, 48, 64]]) {
    const { rgba, foreground, width, height } = fixture({
      background: [250, 250, 250],
      fill,
    });
    const style = inferSourceStyle(rgba, width, height, foreground);
    assert.equal(style.color, hex(fill));
    assert.equal(style.outline, false);
    assert.equal(style.outlineWidth, 0);
    states++;
  }
  for (const width of [1, 2, 3, 4]) {
    for (const outline of [[0, 0, 0], [200, 20, 20], [20, 180, 40]]) {
      const { rgba, foreground, width: cropW, height } = fixture({
        outline,
        outlineWidth: width,
        grain: true,
      });
      const style = inferSourceStyle(rgba, cropW, height, foreground);
      assert.equal(style.color, "#ffffff");
      assert.equal(style.outline, true, `outline width ${width} must be detected`);
      assert.equal(style.outlineColor, hex(outline));
      assert.equal(style.outlineWidth, Math.min(8, width * 2));
      states++;
    }
  }
  const whiteOutline = fixture({
    background: [150, 150, 150],
    fill: [20, 20, 20],
    outline: [255, 255, 255],
    outlineWidth: 2,
  });
  const whiteStyle = inferSourceStyle(
    whiteOutline.rgba, whiteOutline.width, whiteOutline.height, whiteOutline.foreground,
  );
  assert.equal(whiteStyle.color, "#141414");
  assert.equal(whiteStyle.outline, true);
  assert.equal(whiteStyle.outlineColor, "#ffffff");
  assert.equal(whiteStyle.outlineWidth, 4);
  states++;

  // Plain antialias must not be mistaken for an outline.
  const soft = fixture({ softEdge: [110, 110, 110] });
  const softStyle = inferSourceStyle(soft.rgba, soft.width, soft.height, soft.foreground);
  assert.equal(softStyle.outline, false, "a soft antialias ring is not an outline");
  states++;

  const integrated = fixture({
    background: [60, 60, 60],
    outline: [0, 0, 0],
    outlineWidth: 2,
    lean: 0.22,
    grain: true,
  });
  const mask = sourceMaskFromRgba(integrated.rgba, integrated.width, integrated.height);
  assert.equal(mask.ok, true);
  assert.deepEqual(mask.style, {
    color: "#ffffff",
    outline: true,
    outlineColor: "#000000",
    outlineWidth: 4,
    italic: true,
  });
  states++;
  return { states, softEdgeRejected: softStyle.outline === false };
}

function verifyItalic() {
  const slopes = [-0.25, -0.20, -0.15, -0.10, 0, 0.10, 0.15, 0.20, 0.25];
  let states = 0;
  for (const lean of slopes) {
    const { rgba, foreground, width, height } = fixture({ lean });
    const actual = inferSourceStyle(rgba, width, height, foreground).italic;
    const expected = lean >= 0.15;
    assert.equal(actual, expected, `italic inference mismatch at lean ${lean}`);
    states++;
  }
  return { states, leftLeanRejected: states === slopes.length };
}

function baselineStyle() {
  return {
    ...defaultStyle(24),
    color: "#111111",
    outline: false,
    outlineColor: "#ffffff",
    outlineWidth: 0,
    italic: false,
  };
}

function inferredFor(mask) {
  return {
    color: mask & 1 ? "#ffffff" : "#111111",
    outline: Boolean(mask & 2),
    outlineColor: mask & 4 ? "#000000" : "#ffffff",
    outlineWidth: mask & 8 ? 6 : 0,
    italic: Boolean(mask & 16),
  };
}

function verifyManualProtection() {
  const base = baselineStyle();
  let states = 0;
  let applied = 0;
  let protectedFields = 0;
  let forceWitnesses = 0;
  let mutationSurvivors = 0;
  for (let lockedMask = 0; lockedMask < 32; lockedMask++) {
    const lockedKeys = normalizeManualStyleKeys(
      STYLE_KEYS.filter((_, index) => lockedMask & (1 << index)),
    );
    for (let changeMask = 0; changeMask < 32; changeMask++) {
      const inferred = inferredFor(changeMask);
      for (const force of [false, true]) {
        const region = {
          custom: false,
          source: "Chapter 1",
          text: "Chương 1",
          style: { ...defaultStyle(24), ...base, manualStyleKeys: [...lockedKeys] },
        };
        const before = structuredClone(region);
        const expectedKeys = STYLE_KEYS.filter((_, index) =>
          (changeMask & (1 << index)) && (force || !(lockedMask & (1 << index))));
        const changed = applySourceStyleToRegion(region, inferred, {
          force,
          preferredSize: 24,
        });
        assert.equal(changed, expectedKeys.length);
        assert.equal(region.custom, expectedKeys.length > 0);
        assert.equal(region.source, before.source);
        assert.equal(region.text, before.text);
        assert.deepEqual(region.style.manualStyleKeys, lockedKeys);
        for (let index = 0; index < STYLE_KEYS.length; index++) {
          const key = STYLE_KEYS[index];
          const expected = expectedKeys.includes(key) ? inferred[key] : base[key];
          assert.equal(region.style[key], expected, `${key} mismatch locked=${lockedMask} change=${changeMask} force=${force}`);
          if (!force && (lockedMask & (1 << index)) && region.style[key] === inferred[key] &&
              inferred[key] !== base[key]) mutationSurvivors++;
        }
        if (expectedKeys.length) applied++;
        if (!force && changeMask) protectedFields += STYLE_KEYS.filter((_, index) =>
          (changeMask & (1 << index)) && (lockedMask & (1 << index))).length;
        if (force && lockedMask && changeMask) forceWitnesses++;
        states++;
      }
    }
  }
  assert.equal(mutationSurvivors, 0, "automatic matching must never overwrite a locked field");
  return {
    states,
    applied,
    protectedFields,
    forceWitnesses,
    mutationSurvivors,
  };
}

function verifyFontMatchIntegration() {
  const base = baselineStyle();
  const inferred = inferredFor(31);
  let states = 0;
  let changedFont = 0;
  for (const accepted of [false, true]) {
    for (const force of [false, true]) {
      for (let lockedMask = 0; lockedMask < 32; lockedMask++) {
        const lockedKeys = normalizeManualStyleKeys(
          STYLE_KEYS.filter((_, index) => lockedMask & (1 << index)),
        );
        const region = {
          custom: false,
          source: "Chapter 1",
          text: "Chương 1",
          style: {
            ...defaultStyle(24),
            ...base,
            family: "'Be Vietnam Pro', sans-serif",
            weight: "700",
            manualStyleKeys: [...lockedKeys],
          },
        };
        const before = structuredClone(region);
        const match = {
          region,
          text: "Chapter 1",
          pick: {
            accepted,
            family: "'Pangolin', sans-serif",
            weight: "400",
          },
          style: inferred,
        };
        const changed = applyFontMatchToRegion(region, match, 24, { forceStyle: force });
        const styleChanges = force ? 5 : STYLE_KEYS.filter((_, index) =>
          !(lockedMask & (1 << index))).length;
        const expected = accepted || styleChanges > 0 ? 1 : 0;
        assert.equal(changed, expected);
        assert.equal(region.source, before.source);
        assert.equal(region.text, before.text);
        if (accepted) {
          assert.equal(region.style.family, "'Pangolin', sans-serif");
          assert.equal(region.style.weight, "400");
          assert.equal(region.style.fontMatchSource, "Chapter 1");
          changedFont++;
        } else {
          assert.equal(region.style.family, before.style.family);
          assert.equal(region.style.weight, before.style.weight);
          assert.equal(region.style.fontMatchSource, undefined);
        }
        assert.equal(region.style.styleMatchSource, "Chapter 1");
        for (let index = 0; index < STYLE_KEYS.length; index++) {
          const key = STYLE_KEYS[index];
          const expectedValue = force || !(lockedMask & (1 << index))
            ? inferred[key] : base[key];
          assert.equal(region.style[key], expectedValue);
        }
        assert.deepEqual(region.style.manualStyleKeys, lockedKeys);
        states++;
      }
    }
  }
  return { states, changedFont };
}

function verifyKeyNormalization() {
  const tokens = [...STYLE_KEYS, "bogus"];
  let states = 0;
  for (let mask = 0; mask < 2 ** tokens.length; mask++) {
    const raw = tokens.filter((_, index) => mask & (1 << index));
    const expected = [...new Set(raw.filter((key) => STYLE_KEYS.includes(key)))].sort();
    assert.deepEqual(normalizeManualStyleKeys(raw), expected);
    states++;
  }
  for (const raw of [null, undefined, "color", 7, { color: true }]) {
    assert.deepEqual(normalizeManualStyleKeys(raw), []);
    states++;
  }
  assert.deepEqual(normalizeManualStyleKeys(["italic", "color", "italic"]), ["color", "italic"]);
  return states;
}

function auditWiring(main, browser, project) {
  const failures = [];
  const handlers = [
    ["fldColor", "color"],
    ["fldOutline", "outline"],
    ["fldOutlineColor", "outlineColor"],
    ["fldOutlineWidth", "outlineWidth"],
    ["fldItalic", "italic"],
  ];
  for (const [id, keyName] of handlers) {
    const pattern = new RegExp(
      `on\\("#${id}", "(?:input|change)",[\\s\\S]{0,180}?markManualStyleKey\\(r\\.style, "${keyName}"\\)`,
      "u",
    );
    if (!pattern.test(main)) failures.push(`${id} must lock ${keyName} as manual`);
  }
  if (!/function applyGlobalToRegion\(r\)[\s\S]{0,280}?clearManualStyleLocks\(r\.style\)/u.test(main)) {
    failures.push("global style reset must clear automatic-style locks");
  }
  if (!/function applyPresetToRegion\(r, preset\)[\s\S]{0,500}?markManualStyleKey\(r\.style, k\)/u.test(main)) {
    failures.push("applying a preset must lock its style fields");
  }
  if (!/function applyFontMatches\(matches, \{ forceStyle = false \} = \{\}\)/u.test(main)) {
    failures.push("automatic match application must default to preserving manual locks");
  }
  if (!/async function matchFontsInteractive\(regions = null, \{ forceStyle = true \} = \{\}\)/u.test(main) ||
      !/const changed = applyFontMatches\(found\.matches, \{ forceStyle \}\)/u.test(main)) {
    failures.push("interactive re-match must default to force-style while callers can opt out");
  }
  if (!/on\("#fldSource", "change",[\s\S]{0,180}?matchFontsInteractive\(\[r\], \{ forceStyle: false \}\)/u.test(main)) {
    failures.push("automatic source-change matching must preserve manual style locks");
  }
  if (!/const style = sourceMask\.style \|\| null;\s*if \(pick\?\.accepted \|\| style\) matches\.push\(/u.test(browser)) {
    failures.push("readable crops must return inferred style even without a font pick");
  }
  if (!/normalizeTypographyMetadata/u.test(project)) {
    failures.push("archive normalization must sanitize manual style locks");
  }
  return failures;
}

function verifyWiring() {
  const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
  const browser = readFileSync(new URL("../../src/font-match-browser.js", import.meta.url), "utf8");
  const project = readFileSync(new URL("../../src/project.js", import.meta.url), "utf8");
  const failures = auditWiring(main, browser, project);
  assert.deepEqual(failures, [], failures.join("\n"));
  const removed = main.replace(
    'markManualStyleKey(r.style, "color");',
    "",
  );
  assert.ok(auditWiring(removed, browser, project).length > 0,
    "removing manual color protection must fail the wiring audit");
  return { bindings: 12, negativeControls: 1 };
}

const colorAndOutline = verifyColorAndOutline();
const italic = verifyItalic();
const manual = verifyManualProtection();
const integration = verifyFontMatchIntegration();
const keyNormalization = verifyKeyNormalization();
const wiring = verifyWiring();
const states = colorAndOutline.states + italic.states + manual.states +
  integration.states + keyNormalization;
const negativeControls = Number(colorAndOutline.softEdgeRejected) +
  Number(italic.leftLeanRejected) + wiring.negativeControls + 1;

console.log(JSON.stringify({
  model: "source-style-inference",
  method: "bounded exhaustive pixel-class, integer-key-subset and wiring mutation verification",
  tool: `Node.js ${process.version}`,
  states,
  colorAndOutline,
  italic,
  manual,
  integration,
  keyNormalization,
  wiring,
  negativeControls,
  verdict: "PASS",
}, null, 2));
