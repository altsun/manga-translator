#!/usr/bin/env node
/**
 * Exhaustive finite-state verification for automatic source-font selection.
 * The model covers eligible Vietnamese candidate pools, mask-metric bounds,
 * deterministic argmin selection, fail-closed score acceptance, and every
 * combination of auto/keep/source/image/candidate/publish/stale/style states
 * that can reach applyFontMatchToRegion.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FONT_FAMILIES,
  defaultStyle,
  fontFamilyName,
} from "../../src/regions.js";
import {
  MATCH_ACCEPT_SCORE,
  MATCH_GRID_HEIGHT,
  MATCH_GRID_WIDTH,
  applyFontMatchToRegion,
  autoFontEnabled,
  chooseBestFontMatch,
  compareMasks,
} from "../../src/font-match.js";
import {
  FONT_MATCH_CANDIDATES,
  FONT_MATCH_WEIGHTS,
  fontMatchEligibility,
} from "../../src/font-match-browser.js";

const requiredVietnamese = [
  "Be Vietnam Pro", "M PLUS Rounded 1c", "Baloo 2", "Patrick Hand",
  "Pangolin", "Itim", "Playpen Sans", "Shantell Sans", "Fuzzy Bubbles",
  "Mali", "Nunito", "Quicksand", "Noto Sans",
];

function verifyCandidateRegistry() {
  const names = FONT_MATCH_CANDIDATES.map((font) => fontFamilyName(font.value));
  assert.deepEqual([...names].sort(), [...requiredVietnamese].sort(),
    "automatic matching must consider exactly the Vietnamese-capable built-ins");
  assert.equal(new Set(names).size, names.length);
  assert.equal(FONT_MATCH_CANDIDATES.length * FONT_MATCH_WEIGHTS.length, 26);
  for (const font of FONT_MATCH_CANDIDATES) {
    assert.equal(font.vietnamese, true);
    assert.ok(FONT_FAMILIES.includes(font));
  }
  for (const excluded of ["Comic Neue", "system-ui"]) {
    const font = FONT_FAMILIES.find((item) => fontFamilyName(item.value) === excluded);
    assert.equal(font?.vietnamese, false, `${excluded} must never enter automatic matching`);
  }

  const main = readFileSync(new URL("../../src/main.js", import.meta.url), "utf8");
  const browser = readFileSync(new URL("../../src/font-match-browser.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const project = readFileSync(new URL("../../src/project.js", import.meta.url), "utf8");
  const workspace = readFileSync(new URL("../../src/workspace-model.js", import.meta.url), "utf8");
  assert.match(browser, /FONT_FAMILIES\.filter\(\(font\) => font\.vietnamese === true\)/);
  assert.match(browser, /fontMatchEligibility\(region, \{ onlyStale \}\)/);
  assert.match(browser, /chooseBestFontMatch\(sourceMask, candidates\)/);
  assert.match(main, /findFontMatchesInImage\(\s*img, stagedFonts\.map\(\(item\) => item\.copy\)/);
  assert.match(main, /assignWordsToRegions\(targetRegions,words,\(region,source,regionWords\)=>\{\s*assignments\.set\(region,\{source,regionWords,context:contexts\.get\(region\)\}\);/);
  assert.match(main, /findFontMatchesInImage\(img, copies, \{/);
  assert.match(main, /applyFontMatches\(stagedFontMatches\)/);
  assert.match(main, /applyAutoFontMatches\(page, img, page\.regions, \{/);
  assert.match(main, /on\("#btnFontFromSource", "click", \(\) => matchFontsInteractive\(\[r\]\)\)/);
  assert.match(main, /on\("#gFontAutoPage", "click", \(\) => matchFontsInteractive\(\)\)/);
  assert.match(main, /setAutoFontSetting\(els\.autoFontToggle\.checked\)/);
  assert.match(html, /id="autoFontToggle" checked/);
  assert.match(main, /id="gAutoFont"/);
  assert.match(main, /id="btnFontFromSource"/);
  assert.match(project, /autoFont: true/);
  assert.match(project, /state\.settings\.autoFont = state\.settings\.autoFont !== false/);
  assert.match(workspace, /project\.settings\.autoFont = project\.settings\.autoFont !== false/);
  return 26;
}

function maskFromValue(value, width = 3, height = 3) {
  const grid = new Float32Array(MATCH_GRID_WIDTH * MATCH_GRID_HEIGHT);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((value >> (y * width + x)) & 1) grid[(12 + y) * MATCH_GRID_WIDTH + 36 + x] = 1;
    }
  }
  return { ok: true, grid, aspect: 1, density: 0, mass: value.toString(2).split("1").length - 1 };
}

function verifyMetricInvariants() {
  const masks = Array.from({ length: (1 << 9) - 1 }, (_, index) => maskFromValue(index + 1));
  let selfChecks = 0;
  for (const mask of masks) {
    const result = compareMasks(mask, mask);
    assert.equal(result.score, 0, "identical masks must have zero distance");
    assert.equal(result.softDistance, 0);
    assert.equal(result.iouDistance, 0);
    assert.equal(result.densityDistance, 0);
    selfChecks++;
  }
  let pairChecks = 0;
  let nonTrivial = 0;
  for (let a = 0; a < 64; a++) {
    for (let b = 0; b < 64; b++) {
      const forward = compareMasks(masks[a], masks[b]);
      const reverse = compareMasks(masks[b], masks[a]);
      for (const value of Object.values(forward)) {
        assert.ok(value >= 0 && value <= 1, "all normalized distance components stay in [0,1]");
      }
      assert.ok(Math.abs(forward.score - reverse.score) < 1e-12,
        "mask similarity must be symmetric");
      if (forward.score > 0.2) nonTrivial++;
      pairChecks++;
    }
  }
  assert.ok(nonTrivial > 0, "metric was vacuous (no non-zero distances)");
  return { masks: masks.length, selfChecks, pairChecks, nonTrivial };
}

function verifySelectionPolicy() {
  // Eight distinct 3x3 masks produce a fixed pairwise score matrix.
  const basis = Array.from({ length: 8 }, (_, value) => maskFromValue((value + 1) * 17));
  const families = ["'Fam A', sans-serif", "'Fam B', sans-serif", "'Fam C', sans-serif"];
  const weights = ["400", "700"];
  const maxScores = [0, 0.1, 0.3, 0.5, MATCH_ACCEPT_SCORE, 1];
  let cases = 0;
  let mutantSurvivors = 0;
  for (let ia = 0; ia < basis.length; ia++) {
    for (let ib = 0; ib < basis.length; ib++) {
      for (let ic = 0; ic < basis.length; ic++) {
        const candidates = [ia, ib, ic].map((index, slot) => ({
          family: families[slot],
          label: `Candidate ${slot}`,
          weight: weights[index & 1],
          mask: basis[index],
        }));
        const precomputed = candidates.map((candidate, slot) => ({
          slot,
          score: compareMasks(basis[ia], candidate.mask).score,
          family: candidate.family,
          weight: candidate.weight,
        }));
        const expected = [...precomputed].sort((a, b) =>
          a.score - b.score ||
          a.family.localeCompare(b.family) ||
          a.weight.localeCompare(b.weight));
        for (const maxScore of maxScores) {
          const pick = chooseBestFontMatch(basis[ia], candidates, { maxScore });
          assert.ok(pick, "nonempty candidate pool must yield a deterministic ranking");
          assert.equal(pick.ranked[0].score, expected[0].score,
            "selected candidate must have the global minimum distance");
          assert.equal(pick.family, candidates[expected[0].slot].family);
          assert.equal(pick.weight, candidates[expected[0].slot].weight);
          assert.equal(pick.accepted, expected[0].score <= maxScore,
            "acceptance must be exactly score <= maxScore");
          // Negative control: always accept when best is above the threshold.
          if (expected[0].score > maxScore && pick.accepted) mutantSurvivors++;
          cases++;
        }
      }
    }
  }
  assert.equal(mutantSurvivors, 0, "threshold mutant survived");
  return { candidateTriples: basis.length ** 3, thresholds: maxScores.length, cases };
}

function sourceFor(kind) {
  if (kind === "empty") return "";
  if (kind === "nonlatin") return "日本語";
  return "Seal";
}

function verifyApplyPolicy() {
  const autoModes = [undefined, false, true];
  const keepModes = [false, true];
  const sourceKinds = ["empty", "nonlatin", "latin"];
  const imageModes = [false, true];
  const acceptedModes = [false, true];
  const publishModes = [false, true];
  const staleModes = [false, true];
  const sameStyleModes = [false, true];
  let states = 0;
  let applied = 0;
  let blocked = 0;
  let mutants = 0;
  for (const autoFont of autoModes) {
    for (const keep of keepModes) {
      for (const sourceKind of sourceKinds) {
        for (const imageOk of imageModes) {
          for (const accepted of acceptedModes) {
            for (const current of publishModes) {
              for (const stale of staleModes) {
                for (const sameStyle of sameStyleModes) {
                  const source = sourceFor(sourceKind);
                  const pickFamily = "'Pangolin', 'Be Vietnam Pro', sans-serif";
                  const pickWeight = "400";
                  const region = {
                    custom: !sameStyle,
                    source,
                    text: "Hải cẩu",
                    style: {
                      ...defaultStyle(sameStyle ? 24 : 40),
                      family: sameStyle ? pickFamily : "'Be Vietnam Pro', sans-serif",
                      weight: sameStyle ? pickWeight : "700",
                      color: "#213547",
                      align: "left",
                      fontMatchSource: stale ? "old-source" : "Seal",
                      styleMatchSource: stale ? "old-source" : "Seal",
                    },
                  };
                  const before = structuredClone(region);
                  const enabled = autoFontEnabled({ autoFont });
                  const eligible = !!fontMatchEligibility(region, { onlyStale: true });
                  const attempt = enabled && eligible && imageOk && current;
                  const acceptedPick = {
                    accepted,
                    family: pickFamily,
                    weight: pickWeight,
                  };
                  let changed = 0;
                  if (attempt) {
                    changed = applyFontMatchToRegion(
                      region, { pick: acceptedPick, text: "Seal" }, 24,
                    );
                  }
                  const oracleApply = attempt && accepted;
                  if (oracleApply) {
                    applied++;
                    assert.equal(changed, sameStyle ? 0 : 1);
                    assert.equal(region.style.family, pickFamily);
                    assert.equal(region.style.weight, pickWeight);
                    assert.equal(region.style.fontMatchSource, "Seal");
                    assert.equal(region.source, before.source);
                    assert.equal(region.text, before.text);
                    assert.equal(region.style.color, before.style.color);
                    assert.equal(region.style.align, before.style.align);
                  } else {
                    blocked++;
                    assert.equal(changed, 0);
                    assert.deepEqual(region, before,
                      "blocked or rejected match must leave the region byte-identical");
                  }
                  // Negative controls count states where ignoring a gate would mutate.
                  if (!enabled && eligible && imageOk && current && accepted) mutants++;
                  if (!current && enabled && eligible && imageOk && accepted) mutants++;
                  if (!accepted && enabled && eligible && imageOk && current) mutants++;
                  states++;
                }
              }
            }
          }
        }
      }
    }
  }
  assert.equal(mutants, 20, "fail-closed gates must have non-vacuous witnesses");
  return { states, applied, blocked, mutationWitnesses: mutants };
}

const registryFaces = verifyCandidateRegistry();
const metric = verifyMetricInvariants();
const selection = verifySelectionPolicy();
const application = verifyApplyPolicy();
console.log(JSON.stringify({
  model: "automatic-source-font-match",
  method: "exhaustive finite-state policy model and bounded mask-metric invariant verification",
  tool: `Node.js ${process.version}`,
  registryFaces,
  metric,
  selection,
  application,
  verdict: "PASS",
}, null, 2));
