// Pixel-level primitive for applying one reviewed cleanup candidate without
// replacing unrelated pixels. Callers supply page-sized RGBA arrays and masks;
// this module never reads or writes project, canvas or model state.
export function mergeCleanupReviewPixels(base, candidate, mask, protect = null) {
  const pixels = Math.trunc((base?.length ?? 0) / 4);
  if (!pixels || !Number.isInteger(pixels) ||
      base.length !== candidate?.length || base.length % 4 !== 0 ||
      mask?.length !== pixels || (protect != null && protect.length !== pixels)) {
    throw new TypeError("invalid cleanup review pixels");
  }
  const output = new Uint8ClampedArray(base);
  for (let p = 0; p < pixels; p++) {
    if (!mask[p] || (protect && protect[p])) continue;
    const k = p * 4;
    output[k] = candidate[k];
    output[k + 1] = candidate[k + 1];
    output[k + 2] = candidate[k + 2];
    output[k + 3] = candidate[k + 3];
  }
  return output;
}
