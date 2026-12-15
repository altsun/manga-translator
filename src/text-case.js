const TEXT_TRANSFORMS = new Set(["none", "uppercase", "lowercase", "capitalize"]);

// Only cased letters participate. Punctuation, digits and uncased scripts
// (for example Japanese kana/kanji) neither enable nor disable all-caps.
export function isAllUppercase(source) {
  let cased = 0;
  for (const ch of String(source ?? "")) {
    const upper = ch.toUpperCase();
    const lower = ch.toLowerCase();
    if (upper === lower) continue;
    cased++;
    if (ch !== upper) return false;
  }
  return cased > 0;
}

// Legacy projects have no explicit flag. Preserve an explicit non-default
// transform, while treating the old default ("none"/unset) as automatic.
export function autoUppercaseEnabled(style) {
  if (typeof style?.autoUppercase === "boolean") return style.autoUppercase;
  return style?.textTransform == null || style.textTransform === "none";
}

export function effectiveTextTransform(style, source) {
  if (autoUppercaseEnabled(style)) return isAllUppercase(source) ? "uppercase" : "none";
  const transform = style?.textTransform;
  return TEXT_TRANSFORMS.has(transform) ? transform : "none";
}
