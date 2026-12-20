import { pathShape } from "../../src/regions.js";

export function canvas(width, height) {
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  return out;
}

export const read = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
export const same = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);

export async function png(c) {
  const blob = await new Promise((resolve) => c.toBlob(resolve, "image/png"));
  if (blob?.type !== "image/png") throw new Error("PNG unavailable");
  const bitmap = await createImageBitmap(blob);
  try {
    const decoded = canvas(bitmap.width, bitmap.height);
    decoded.getContext("2d").drawImage(bitmap, 0, 0);
    return read(decoded);
  } finally {
    bitmap.close();
  }
}

export function rasterShape(width, height, shape) {
  const target = canvas(width, height);
  const ctx = target.getContext("2d");
  pathShape(ctx, shape);
  ctx.fill();
  const bytes = read(target);
  return Uint8Array.from({ length: width * height }, (_, p) => Number(bytes[4 * p + 3] !== 0));
}

export function shapeFromMask(mask, w, h) {
  const runs = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w;) {
    if (!mask[y * w + x]) {
      x++;
      continue;
    }
    const start = x++;
    while (x < w && mask[y * w + x]) x++;
    runs.push([start, y, x - start]);
  }
  return { kind: "runs", x: 0, y: 0, w, h, runs };
}

export function scoreMask(f, mask) {
  if (!mask) return null;
  let selected = 0, selectedProtected = 0, untouchedGlyph = 0;
  for (let p = 0; p < mask.length; p++) {
    selected += mask[p];
    selectedProtected += Number(mask[p] && f.protectedMask[p]);
    untouchedGlyph += Number(!mask[p] && f.glyphMask[p]);
  }
  return { selected, selectedProtected, untouchedGlyph };
}

export const receipt = (result) => result && {
  processed: result.processed, skipped: result.skipped, flat: result.flat,
  reconstructed: result.reconstructed ?? 0, fallback: result.fallback,
};
