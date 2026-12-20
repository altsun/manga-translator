// Bench-only deterministic oracle. No application or renderer imports.
function sameRGBA(a, b, p) {
  const k = 4 * p;
  return a[k] === b[k] && a[k + 1] === b[k + 1] && a[k + 2] === b[k + 2] && a[k + 3] === b[k + 3];
}
export function measure(fixture, output, reversed = null) {
  const { width, height, source, clean, glyphMask, protectedMask } = fixture;
  const n = width * height;
  if (!Number.isSafeInteger(n) || width <= 0 || height <= 0 ||
      [glyphMask, protectedMask].some(a => a?.length !== n) ||
      [source, clean, output, ...(reversed === null ? [] : [reversed])].some(a => a?.length !== 4 * n)) {
    throw new TypeError("invalid raster or mask dimensions");
  }
  const counts = {
    glyph: 0, residual: 0, glyphNotClean: 0,
    protected: 0, damage: 0, reverseResidual: reversed === null ? null : 0,
    reverseDamage: reversed === null ? null : 0, restoredOnReverse: reversed === null ? null : 0,
  };
  for (let p = 0; p < n; p++) {
    const g = glyphMask[p];
    const k = protectedMask[p];
    if (![0, 1].includes(g) || ![0, 1].includes(k) || (g && k) ||
        (g && sameRGBA(source, clean, p)) || (k && !sameRGBA(source, clean, p))) {
      throw new TypeError("inconsistent labelled pixel");
    }
    if (g) {
      counts.glyph++;
      const present = sameRGBA(output, source, p);
      counts.residual += Number(present);
      counts.glyphNotClean += Number(!sameRGBA(output, clean, p));
      if (reversed !== null && sameRGBA(reversed, source, p)) {
        counts.reverseResidual++;
        if (!present) counts.restoredOnReverse++;
      }
    }
    if (k) {
      counts.protected++;
      counts.damage += Number(!sameRGBA(output, source, p));
      if (reversed !== null) counts.reverseDamage += Number(!sameRGBA(reversed, source, p));
    }
  }
  if (!counts.glyph || !counts.protected) throw new TypeError("empty oracle labels");
  return counts;
}
// Mirrors runInpaint's automatic no-output rule, not any app UI review queue.
export function wouldPublish(receipt) {
  if (receipt === null) return false;
  if (![receipt?.processed, receipt?.skipped].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new TypeError("bad pipeline receipt");
  }
  return receipt.processed > 0 && receipt.skipped === 0;
}
export function verdict(receipt, counts) {
  if (!wouldPublish(receipt)) return "flagged";
  if (!counts) throw new TypeError("published output has no metrics");
  // <= 0.5%, without rounding and without substituting aggregate percentages.
  return counts.residual * 200 <= counts.glyph && counts.damage === 0 ? "accepted" : "missed";
}
