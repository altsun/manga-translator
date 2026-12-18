import assert from "node:assert/strict";
import test from "node:test";
import { applyFontMatchToRegion } from "../src/font-match.js";
import { defaultStyle, effectiveTextSize, enableCustomTextStyle } from "../src/regions.js";
import { applySourceStyleToRegion } from "../src/source-style.js";
import {
  TYPOGRAPHY_POLICY_VERSION,
  markDetectedTypographyKey,
  markManualTypographyKey,
  migrateRegionTypographyPolicy,
  reconcileTypography,
  resolveTypographyStyle,
} from "../src/typography-policy.js";

const APP = {
  ...defaultStyle(24),
  family: "'App Font', sans-serif",
  color: "#111111",
  weight: "700",
};
const PROJECT = {
  ...APP,
  family: "'Project Font', sans-serif",
  color: "#222222",
  weight: "400",
};

test("typography resolver follows manual > detected > project > app per property", () => {
  const resolved = resolveTypographyStyle({
    appDefault: APP,
    projectDefault: { family: PROJECT.family, color: PROJECT.color },
    manual: { family: "'Manual Font', sans-serif" },
    detected: { family: "'Detected Font', sans-serif", color: "#abcdef" },
  });
  assert.equal(resolved.family, "'Manual Font', sans-serif");
  assert.equal(resolved.color, "#abcdef");
  assert.equal(resolved.weight, APP.weight, "missing project property falls back to app");
});

test("project default changes update only properties without manual or detected owners", () => {
  const style = {
    ...PROJECT,
    color: "#333333",
    weight: "700",
    typographyPolicyVersion: TYPOGRAPHY_POLICY_VERSION,
  };
  markManualTypographyKey(style, "color");
  markDetectedTypographyKey(style, "weight");
  const next = { ...PROJECT, family: "'Changed Project', sans-serif", color: "#999999", weight: "400" };
  assert.equal(reconcileTypography(style, { appDefault: APP, projectDefault: next }), 1);
  assert.equal(style.family, "'Changed Project', sans-serif");
  assert.equal(style.color, "#333333");
  assert.equal(style.weight, "700");
  assert.deepEqual(style.manualStyleKeys, ["color"]);
  assert.deepEqual(style.detectedStyleKeys, ["weight"]);
});

test("an inherited project size keeps following the project until size is set manually", () => {
  const region = {
    custom: false,
    style: {
      ...PROJECT,
      typographyPolicyVersion: TYPOGRAPHY_POLICY_VERSION,
    },
  };
  reconcileTypography(region.style, { appDefault: APP, projectDefault: PROJECT });
  assert.equal(effectiveTextSize(region, 36), 36);
  markManualTypographyKey(region.style, "color");
  region.custom = true;
  enableCustomTextStyle(region, 36);
  assert.equal(effectiveTextSize(region, 48), 48, "manual color does not freeze inherited size");
  markManualTypographyKey(region.style, "size");
  region.style.size = 30;
  assert.equal(effectiveTextSize(region, 48), 30);
});

test("automatic detection claims an equal value so a later project change cannot erase it", () => {
  const region = {
    custom: false,
    source: "Seal",
    text: "Hải cẩu",
    style: {
      ...PROJECT,
      typographyPolicyVersion: TYPOGRAPHY_POLICY_VERSION,
    },
  };
  assert.equal(applySourceStyleToRegion(region, {
    color: PROJECT.color,
    outline: false,
    outlineColor: "#ffffff",
    outlineWidth: 0,
    italic: false,
  }, { preferredSize: 24, claimUnchanged: true }), 0);
  assert.equal(region.custom, true);
  assert.ok(region.style.detectedStyleKeys.includes("color"));
  const later = { ...PROJECT, color: "#ff0000" };
  reconcileTypography(region.style, { appDefault: APP, projectDefault: later });
  assert.equal(region.style.color, PROJECT.color);
});

test("manual font family and weight take priority over automatic matching", () => {
  const region = {
    custom: false,
    source: "Seal",
    text: "Hải cẩu",
    style: {
      ...PROJECT,
      typographyPolicyVersion: TYPOGRAPHY_POLICY_VERSION,
    },
  };
  markManualTypographyKey(region.style, "family");
  region.style.family = "'Manual Font', sans-serif";
  const match = {
    text: "Seal",
    pick: { accepted: true, family: "'Pangolin', sans-serif", weight: "400" },
  };
  applyFontMatchToRegion(region, match, 24);
  assert.equal(region.style.family, "'Manual Font', sans-serif");
  assert.equal(region.style.weight, "400");
  assert.deepEqual(region.style.manualStyleKeys, ["family"]);
  assert.deepEqual(region.style.detectedStyleKeys, ["weight"]);

  applyFontMatchToRegion(region, match, 24, { forceStyle: true });
  assert.equal(region.style.family, "'Pangolin', sans-serif");
  assert.deepEqual(region.style.manualStyleKeys, ["family"],
    "an explicit forced re-match updates the manual value without changing ownership");
});

test("legacy custom regions keep rendered values while inherited fields follow project defaults", () => {
  const project = { ...PROJECT, family: "'New Project', sans-serif", color: "#445566" };
  const custom = {
    custom: true,
    style: {
      ...defaultStyle(40),
      family: "'Old Detected', sans-serif",
      weight: "400",
      color: "#123456",
      fontMatchSource: "Seal",
      styleMatchSource: "Seal",
      manualStyleKeys: ["color"],
    },
  };
  migrateRegionTypographyPolicy(custom, { appDefault: APP, projectDefault: project });
  assert.equal(custom.style.family, "'Old Detected', sans-serif");
  assert.equal(custom.style.weight, "400");
  assert.equal(custom.style.color, "#123456");
  assert.equal(custom.style.align, project.align);
  assert.equal(custom.custom, true);
  assert.equal(custom.style.typographyPolicyVersion, TYPOGRAPHY_POLICY_VERSION);
  assert.ok(custom.style.manualStyleKeys.includes("color"));
  assert.ok(custom.style.detectedStyleKeys.includes("family"));
  assert.ok(custom.style.detectedStyleKeys.includes("weight"));
  assert.ok(!custom.style.detectedStyleKeys.includes("color"));

  const inherited = {
    custom: false,
    style: {
      ...defaultStyle(40),
      color: "#aabbcc",
      family: PROJECT.family,
    },
  };
  migrateRegionTypographyPolicy(inherited, { appDefault: APP, projectDefault: PROJECT });
  assert.equal(inherited.style.color, "#aabbcc", "legacy value remains byte-identical on load");
  assert.equal(inherited.style.family, PROJECT.family);
  assert.equal(inherited.custom, false, "legacy non-custom layout eligibility is not changed on load");
  assert.equal(inherited.style.typographyPolicyVersion, undefined);
  reconcileTypography(inherited.style, { appDefault: APP, projectDefault: project });
  assert.equal(inherited.style.family, project.family, "inherited value follows later project changes");
  assert.equal(inherited.style.color, project.color, "legacy non-custom properties stay inherited");

  const clean = {
    custom: false,
    style: { ...PROJECT, size: 40 },
  };
  const cleanBefore = structuredClone(clean);
  assert.equal(migrateRegionTypographyPolicy(clean, { appDefault: APP, projectDefault: PROJECT }), 0);
  assert.deepEqual(clean, cleanBefore, "plain inherited legacy regions are not rewritten on load");
});
