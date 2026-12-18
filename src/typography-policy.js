// Per-property typography precedence:
// manual override > detected from source > project default > app default.
// The current values stay materialized on region.style for rendering and
// backward compatibility; the two key lists record which layer owns a value.

export const TYPOGRAPHY_KEYS = Object.freeze([
  "family",
  "size",
  "weight",
  "italic",
  "textTransform",
  "autoUppercase",
  "color",
  "align",
  "valign",
  "lineHeight",
  "autoFit",
  "outline",
  "outlineColor",
  "outlineWidth",
  "prefix",
  "suffix",
]);

export const SOURCE_TYPOGRAPHY_KEYS = Object.freeze([
  "color",
  "outline",
  "outlineColor",
  "outlineWidth",
  "italic",
]);

export const TYPOGRAPHY_POLICY_VERSION = 2;

const TYPOGRAPHY_KEY_SET = new Set(TYPOGRAPHY_KEYS);
const hasOwn = (value, key) =>
  !!value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, key) &&
  value[key] !== undefined;

export function normalizeTypographyKeys(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((key) => TYPOGRAPHY_KEY_SET.has(key)))].sort();
}

export function normalizeManualStyleKeys(value) {
  return normalizeTypographyKeys(value);
}

export function normalizeDetectedStyleKeys(value) {
  return normalizeTypographyKeys(value);
}

export function manualTypographyKeys(style) {
  return normalizeTypographyKeys(style?.manualStyleKeys);
}

export function detectedTypographyKeys(style) {
  const manual = new Set(manualTypographyKeys(style));
  return normalizeTypographyKeys(style?.detectedStyleKeys)
    .filter((key) => !manual.has(key));
}

export function normalizeTypographyMetadata(style) {
  if (!style || typeof style !== "object") return style;
  const manual = manualTypographyKeys(style);
  const detected = detectedTypographyKeys(style);
  if (manual.length) style.manualStyleKeys = manual;
  else delete style.manualStyleKeys;
  if (detected.length) style.detectedStyleKeys = detected;
  else delete style.detectedStyleKeys;
  if (style.typographyPolicyVersion !== TYPOGRAPHY_POLICY_VERSION) {
    delete style.typographyPolicyVersion;
  }
  return style;
}

export function isManualTypographyKey(style, key) {
  return manualTypographyKeys(style).includes(key);
}

export function isDetectedTypographyKey(style, key) {
  return detectedTypographyKeys(style).includes(key);
}

export function markManualTypographyKey(style, key) {
  if (!style || !TYPOGRAPHY_KEY_SET.has(key)) return;
  style.typographyPolicyVersion = TYPOGRAPHY_POLICY_VERSION;
  const manual = new Set(manualTypographyKeys(style));
  manual.add(key);
  const detected = new Set(detectedTypographyKeys(style));
  detected.delete(key);
  style.manualStyleKeys = [...manual].sort();
  if (detected.size) style.detectedStyleKeys = [...detected].sort();
  else delete style.detectedStyleKeys;
}

export function markDetectedTypographyKey(style, key) {
  if (!style || !TYPOGRAPHY_KEY_SET.has(key)) return false;
  const manual = new Set(manualTypographyKeys(style));
  if (manual.has(key)) return false;
  style.typographyPolicyVersion = TYPOGRAPHY_POLICY_VERSION;
  const detected = new Set(detectedTypographyKeys(style));
  detected.add(key);
  style.detectedStyleKeys = [...detected].sort();
  return true;
}

export function clearDetectedStyleLocks(style) {
  if (!style) return;
  delete style.detectedStyleKeys;
}

export function clearTypographyOverrides(style) {
  if (!style) return;
  delete style.manualStyleKeys;
  delete style.detectedStyleKeys;
  delete style.styleMatchSource;
  delete style.fontMatchSource;
  style.typographyPolicyVersion = TYPOGRAPHY_POLICY_VERSION;
}

export function typographyHasOverrides(style) {
  return manualTypographyKeys(style).length > 0 || detectedTypographyKeys(style).length > 0;
}

export function resolveTypographyValue(key, {
  appDefault = {},
  projectDefault = {},
  manual = {},
  detected = {},
} = {}) {
  if (hasOwn(manual, key)) return manual[key];
  if (hasOwn(detected, key)) return detected[key];
  if (hasOwn(projectDefault, key)) return projectDefault[key];
  return appDefault[key];
}

export function resolveTypographyStyle({
  appDefault = {},
  projectDefault = {},
  manual = {},
  detected = {},
} = {}) {
  const resolved = {};
  for (const key of TYPOGRAPHY_KEYS) {
    const value = resolveTypographyValue(key, { appDefault, projectDefault, manual, detected });
    if (value !== undefined) resolved[key] = value;
  }
  return resolved;
}

// Re-materialize inherited properties after a project/app default changes.
// Values owned by manual or detected layers are never rewritten.
export function reconcileTypography(style, { appDefault = {}, projectDefault = {} } = {}) {
  if (!style || typeof style !== "object") return 0;
  const manual = new Set(manualTypographyKeys(style));
  const detected = new Set(detectedTypographyKeys(style));
  let changed = 0;
  for (const key of TYPOGRAPHY_KEYS) {
    if (manual.has(key) || detected.has(key)) continue;
    const value = hasOwn(projectDefault, key) ? projectDefault[key] : appDefault[key];
    if (value === undefined || style[key] === value) continue;
    style[key] = value;
    changed++;
  }
  return changed;
}

// Version-2 regions use the explicit provenance model. Legacy custom regions
// are migrated losslessly: their existing values are frozen as overrides so
// opening an old project never silently changes its rendered typography.
// Legacy non-custom regions stay inherited and byte-identical until an edit,
// detection or project-default change touches them.
export function migrateRegionTypographyPolicy(region, { appDefault = {}, projectDefault = {} } = {}) {
  if (!region?.style || typeof region.style !== "object") return 0;
  const style = region.style;
  const legacy = style.typographyPolicyVersion !== TYPOGRAPHY_POLICY_VERSION;
  let manual = new Set(manualTypographyKeys(style));
  let detected = new Set(detectedTypographyKeys(style));
  if (legacy) {
    detected = new Set([...detected].filter((key) => !manual.has(key)));
    if (region.custom) {
      if (typeof style.styleMatchSource === "string" && style.styleMatchSource) {
        for (const key of SOURCE_TYPOGRAPHY_KEYS) {
          if (!manual.has(key)) detected.add(key);
        }
      }
      if (typeof style.fontMatchSource === "string" && style.fontMatchSource) {
        for (const key of ["family", "weight"]) {
          if (!manual.has(key)) detected.add(key);
        }
      }
      for (const key of TYPOGRAPHY_KEYS) {
        if (!manual.has(key) && !detected.has(key)) manual.add(key);
      }
    } else if (!manual.size && !detected.size) return 0;
    style.typographyPolicyVersion = TYPOGRAPHY_POLICY_VERSION;
  }
  if (manual.size) style.manualStyleKeys = [...manual].sort();
  else delete style.manualStyleKeys;
  if (detected.size) style.detectedStyleKeys = [...detected].sort();
  else delete style.detectedStyleKeys;
  const changed = reconcileTypography(style, { appDefault, projectDefault });
  if (!legacy || region.custom) region.custom = typographyHasOverrides(style);
  return changed;
}
