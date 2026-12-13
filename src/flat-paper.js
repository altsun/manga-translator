// A conservative bypass for nearly uniform, light neutral paper. The caller
// uses the original-resolution sparse glyph mask for the actual paint.
export function flatPaperColor(rgba, width, height, runs) {
  if (!runs?.length || width < 8 || height < 8 || rgba?.length !== width * height * 4) return null;
  const masked = new Uint8Array(width * height);
  for (const [x, y, length] of runs) masked.fill(1, y * width + x, y * width + x + length);
  const colors = new Uint32Array(11 ** 3);
  let interior = 0;
  let nearInterior = 0;
  let rim = 0;
  let nearRim = 0;
  let mode = 0;
  let modeCount = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = y * width + x;
    if (masked[p]) continue;
    const k = p * 4;
    const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
    const lo = Math.min(r, g, b), hi = Math.max(r, g, b);
    const near = rgba[k + 3] === 255 && lo >= 245 && hi - lo <= 8;
    if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) {
      rim++;
      if (near) nearRim++;
    } else {
      interior++;
      if (near) {
        nearInterior++;
        const bin = (r - 245) * 121 + (g - 245) * 11 + (b - 245);
        const count = ++colors[bin];
        if (count > modeCount) {
          mode = bin;
          modeCount = count;
        }
      }
    }
  }
  if (interior < 32 || rim < 16 || nearInterior * 100 < interior * 98 ||
      nearRim * 100 < rim * 90 || modeCount * 100 < interior * 80) return null;
  return [245 + Math.floor(mode / 121), 245 + Math.floor(mode / 11) % 11, 245 + mode % 11];
}
