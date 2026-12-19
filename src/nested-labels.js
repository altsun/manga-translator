// One physical sign can be detected as a tall region and as its small header.
// Keep both regions editable and erasable. Suppress only the redundant typeset
// label, and only when both OCR and translation corroborate the same text.
export function nestedLabelDuplicates(regions) {
  const groups = new Map();
  const norm = value => typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/gu, " ") : "";
  for (const r of regions) {
    if (r.cls !== "text_free" || r.shape !== "rect" || r.rot || r.bubble ||
        r.translationPosition != null || r.style?.keep || r.style?.manualStyleKeys?.length ||
        r.style?.prefix || r.style?.suffix || ![r.x, r.y, r.w, r.h].every(Number.isFinite) ||
        r.w <= 0 || r.h <= 0) continue;
    const source = norm(r.source), text = norm(r.text);
    if (!source || !text) continue;
    const key = JSON.stringify([source, text]);
    const group = groups.get(key) || [];
    group.push(r);
    groups.set(key, group);
  }
  const hidden = new Set();
  for (const pair of groups.values()) {
    if (pair.length !== 2) continue;
    const [a, b] = pair;
    const [sign, header] = a.h > b.h ? pair : [b, a];
    if (sign.h < 2 * sign.w || header.w < 2 * header.h ||
        header.w * 5 < sign.w * 3 || header.h * 5 > sign.h ||
        header.x < sign.x || header.x + header.w > sign.x + sign.w ||
        header.y < sign.y || (header.y - sign.y) * 10 > sign.h) continue;
    hidden.add(header);
  }
  return hidden;
}
