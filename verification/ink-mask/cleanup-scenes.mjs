// Hand-labelled scenes. Detector, mask and model output do not define the oracle.
export const width = 32, height = 24;
export const scenes = ["white", "halftone", "tight-rule"];

export function scene(name, glyph = ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"]) {
  const region = { cls: "text_bubble", shape: "rect", x: 12, y: 9, w: glyph[0].length,
    h: glyph.length, rot: 0, text: "H", style: { eraseMode: "text", fill: true } };
  const source = new Uint8ClampedArray(width * height * 4);
  const ink = new Set();
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    let v = 255;
    if (name === "halftone" && x % 2 === y % 2) v = 232;
    if (name === "tight-rule" && x === 10) v = 0; // one white column between glyph and rule
    if (glyph[y - 9]?.[x - 12] === "#") {
      ink.add(i);
      v = 0;
    }
    source.set([v, v, v, 255], 4 * i);
  }
  // The sparse mask includes a one-pixel halo and native compositing adds one
  // outer feather pixel, so protect everything beyond Manhattan distance three.
  // The formal texture checker independently proves zero writes outside the
  // one-pixel Chebyshev feather.
  const protectedPixels = new Set();
  for (let i = 0; i < width * height; i++) {
    const x = i % width, y = Math.floor(i / width);
    if ([...ink].every(j => Math.abs(x - j % width) + Math.abs(y - Math.floor(j / width)) > 3))
      protectedPixels.add(i);
  }
  return { source, ink, protectedPixels, region };
}

export function score({ source, ink, protectedPixels }, after) {
  if (after.length !== source.length) throw Error("unexpected output size");
  let residual = 0, spill = 0;
  for (const i of ink) {
    const start = 4 * i;
    if (after[start + 3] !== 255 || Math.max(...after.subarray(start, start + 3)) < 128) residual++;
  }
  for (const i of protectedPixels) {
    const start = 4 * i;
    if (after.subarray(start, start + 4).some((v, c) => v !== source[start + c])) spill++;
  }
  return { residual, spill };
}
