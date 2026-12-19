// Authored text and border geometry form an oracle independent of the mask code.
export function denseBalloon({ paper = 255, donor = "scanner", mirror = false, seed = 0 } = {}) {
  const w = 58, h = 44, focus = { x: 6, y: 6, w: 46, h: 32 };
  const original = new Uint8ClampedArray(w * h * 4);
  const expected = new Uint8Array(w * h);
  let state = seed;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const p = (state >>> 16) / 65536;
    const targetX = mirror ? w - 1 - x : x;
    const loc = y * w + targetX;
    const glyph = y >= 12 && y <= 25 && (
      x >= 16 && x <= 18 || x >= 23 && x <= 25 || x >= 30 && x <= 32
    );
    const tinted = x >= 13 && x < 21 && y >= 11 && y < 16;
    const v = x < 3 ? 30 : glyph ? 20 : tinted && p < 0.12 ? paper - 9 :
      tinted && p < 0.86 ? paper - 6 : paper;
    const alternativeDonor = !glyph && x === 14 && y === 17;
    const pixel = !alternativeDonor ? [v,v,v,255] :
      donor === "colored" ? [255,240,255,255] :
      donor === "dark" ? [220,220,220,255] :
      donor === "transparent" ? [v,v,v,180] : [v,v,v,255];
    original.set(pixel, 4 * loc);
    expected[loc] = Number(glyph);
  }
  return { w, h, original, focus, expected };
}
