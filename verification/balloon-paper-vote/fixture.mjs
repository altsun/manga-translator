// Procedural scanner-like white paper with a narrow glyph tip. All graphics,
// target ink and unchanged paper are authored separately from the selector.
export function onPaper({ paper = 255, offset = -1, ring = "good", second = false,
  inner = "good", flip = false } = {}) {
  const w = 96, h = 42, focus = { x: 6, y: 6, w: 84, h: 30 };
  const original = new Uint8ClampedArray(w * h * 4);
  function fill(x, y, color) {
    const k = 4 * (w * y + x);
    original.set(Array.isArray(color) ? color : [color, color, color, 255], k);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) fill(x, y, x < 4 ? 48 : paper);
  const runs = [];
  const at = (x, y, n) => { runs.push([x,y,n]); };
  const tips = second ? [19, 59] : [19];
  const tipY = flip ? 27 : 13, sy = flip ? -1 : 1;
  for (const x of tips) {
    at(x,tipY,1);
    for (let j = 1; j <= 8; j++) at(x + 1, tipY + j * sy, 6);
    // The shape below the tip masks some locations in its inner window.
    // Set the darkest donors on the other side, as happens near a curved tip.
    const interior = [], outside = [];
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const radius = Math.max(Math.abs(dx), Math.abs(dy));
      const xx = x + dx, yy = tipY + dy * sy;
      if (runs.some(([rx,ry,rn]) => ry === yy && rx <= xx && xx < rx+rn)) continue;
      (radius < 4 ? interior : outside).push([xx, yy, dx + 2 * dy]);
    }
    interior.sort((a,b)=>a[2]-b[2]);
    const farCount = Math.ceil(interior.length / 2) - (offset + 1);
    for (const [xx,yy] of interior.slice(0, farCount)) fill(xx,yy,paper-6);
    if (inner === "nonpaper") fill(interior.at(-1)[0],interior.at(-1)[1],185);
    if (inner === "inconsistent") for (const [xx,yy] of interior.slice(0,Math.ceil(interior.length/4)))
      fill(xx,yy,paper-10);
    if (ring === "gray") fill(outside[0][0],outside[0][1],205);
    if (ring === "rgba") fill(outside[0][0],outside[0][1],[255,255,255,155]);
    if (ring === "colored") fill(outside[0][0],outside[0][1],[255,235,255,255]);
    if (ring === "weak") for (const [xx,yy] of outside.slice(0,Math.ceil(outside.length/3)))
      fill(xx,yy,paper-6);
    if (ring === "one-sided") for (const [xx,yy] of outside.filter(q=>q[0] < x))
      fill(xx,yy,paper-6);
  }
  // A second, unambiguous glyph provides an independent global paper reference.
  for (let y=12; y<25; y++) at(40,y,4);
  const truth = original.slice();
  for (const [x,y,n] of runs) for(let xx=x;xx<x+n;xx++) fill(xx,y,30);
  return {w,h,focus,runs,truth,original};
}
