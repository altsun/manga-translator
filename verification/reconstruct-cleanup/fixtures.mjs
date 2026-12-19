// Independent synthetic ground truth: a printed stripe or the paper swatch
// is drawn first, then lettering and (for the stripe) damaged donor samples.
export const stripeBox = { x: 12, y: 22, w: 128, h: 32 };
export const balloonBox = { x: 6, y: 6, w: 44, h: 30 };
export function raster(w, h, color) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = color(x, y);
    a.set(Array.isArray(c) ? [...c, 255] : [c,c,c,255], 4 * (y*w+x));
  }
  return a;
}
export function stripe(bad, ink = 255) {
  const w = 152, h = 80, {x:bx,y:by,w:bw,h:bh} = stripeBox;
  const band = x => x % 2 ? 175 : 75;
  const art = (x,y) => {
    const k = x-bx, bit = 1 << Math.floor(k/16);
    return (k>=0 && k<bw && (bad & bit) && k%16>=4 && k%16<12 && y>=by+bh+2)
      ? band(x+1) : band(x);
  };
  const truth = raster(w,h,art);
  const original = raster(w,h,(x,y) => {
    const k = x-bx;
    return k>=0 && k<bw && (ink & (1<<Math.floor(k/16))) && k%16>=6 && k%16<10 &&
      y>=by+9 && y<by+18 ? 255 : art(x,y);
  });
  return {w,h,original,truth};
}
export function balloon(left, right = left, distant = left) {
  const w = 56, h = 42;
  const ink = (x,y) => (x>=13 && x<=17 || x>=33 && x<=37) && y>=13 && y<=24;
  const art = (x,y) => x<6 || (y===35 && x<20) ? 15 :
    x>=8 && x<=22 && y>=8 && y<=29 ? left :
    x>=28 && x<=42 && y>=8 && y<=29 ? right : distant;
  return {w,h,original:raster(w,h,(x,y)=>ink(x,y)?15:art(x,y)),truth:raster(w,h,art)};
}
