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

// On this crop the 3px frame makes ordinary sparse analysis decline, while a
// 3px-padded fallback from the focus contains only paper and lettering.
export const punctuationBox = {x:6,y:6,w:22,h:22};
export function punctuationFixture(distance=2, length=2) {
  const w=34,h=34;
  const glyph=(x,y)=>x>=10 && x<=16 && y>=11 && y<=18;
  const dot=(x,y)=>x===16+distance && y>=16 && y<16+length;
  const art=(x,y)=>x<3 || x>=31 || y<3 || y>=31 ? 18 : 247;
  const original=raster(w,h,(x,y)=>glyph(x,y)||dot(x,y)?15:art(x,y));
  return {w,h,original,art,glyph,dot,truth:raster(w,h,art)};
}

export const edgeBox = {x:12,y:12,w:128,h:38};
export function edgeFixture({edge="left",overhang=3,phase=0,ink=255}={}) {
  const w=152,h=62;
  const {x:bx,y:by,w:bw,h:bh}=edgeBox;
  const art=(x)=>ink===255 ? [75,175][(x+phase)%2] : [210,250][(x+phase)%2];
  const stroke=(x,y)=>{
    if (edge==="left") return x>=bx-overhang && x<bx+4 && y>=by+8 && y<by+15;
    if (edge==="right") return x>=bx+bw-4 && x<bx+bw+overhang && y>=by+8 && y<by+15;
    if (edge==="top") return x>=bx+8 && x<bx+15 && y>=by-overhang && y<by+4;
    return x>=bx+8 && x<bx+15 && y>=by+bh-4 && y<by+bh+overhang;
  };
  const original=raster(w,h,(x,y)=>stroke(x,y)?ink:art(x));
  return {w,h,original,truth:raster(w,h,art),stroke};
}

export function reportedDashFixture(y=23) {
  const f=punctuationFixture();
  for(let x=10;x<=23;x++) f.original.fill(15,4*(y*f.w+x),4*(y*f.w+x)+3);
  return f;
}

export function dashFixture({length=14, thickness=1, mode="aligned", transpose=false, span=44}={}) {
  const w=56,h=56;
  const turn=fn=>transpose ? (x,y)=>fn(y,x) : fn;
  const focus=transpose ? {x:6,y:6,w:44,h:span} : {x:6,y:6,w:span,h:44};
  const start=mode==="outside" ? 4 : mode==="inline" || mode==="oneEnd" ? 16 : 11;
  const row=mode==="inline" || mode==="oneEnd" ? 17 : 23;
  const art=turn((x,y)=>x<3?18:mode==="rim" && x<start && y===row?220:247);
  const primary=turn((x,y)=>{
    if (mode==="inline" || mode==="oneEnd") return y>=14 && y<=20 &&
      (x>=8 && x<=12 || mode==="inline" && x>=start+length+2 && x<=start+length+6);
    return x>=10 && x<=25 && (mode==="remote" ? y>=8 && y<=12 : y>=14 && y<=18);
  });
  const dash=turn((x,y)=>x>=start && x<start+length && y>=row && y<row+thickness &&
    (mode!=="sparse" || y===row || x===start));
  return {w,h,focus,art,primary,dash,original:raster(w,h,(x,y)=>primary(x,y)||dash(x,y)?15:art(x,y))};
}

// Strong rim, an independently labelled lobe, and a separate genuine glyph.
// Both the pixels and the oracle geometry are supplied by this fixture.
export function contourLinkFixture({tones=[242,242,242], transpose=false, diagonal=false,
  bend=false, focusX=6, expectRim=true, chain=false, antialias=false}={}) {
  const turn=fn=>transpose?(x,y)=>fn(y,x):fn;
  const w=transpose?42:56,h=transpose?56:42;
  const focus=transpose?{x:6,y:focusX,w:30,h:50-focusX}:{x:focusX,y:6,w:50-focusX,h:30};
  const start=4+tones.length;
  const weakY=(x)=>18+(diagonal?x-4:bend&&x===5?1:0);
  const lobe=turn((x,y)=>x>=start&&x<start+5&&y>=12&&y<=24);
  const rim=turn(x=>x<=3);
  const seam=turn((x,y)=>x>=4&&x<start&&y===weakY(x)?tones[x-4]:255);
  const core=turn((x,y)=>x>=25&&x<=29&&y>=14&&y<=24);
  const glyphFringe=turn((x,y)=>antialias&&x===30&&y===24?244:antialias&&x===30&&y===25?245:255);
  const chainedInk=turn((x,y)=>chain&&x>=15&&x<=19&&y>=12&&y<=24);
  const chainFaintLink=turn((x,y)=>chain&&x>=12&&x<=14&&y===18?242:255);
  const distractor=turn((x,y)=>antialias&&x===39&&y===25?242:255);
  const artwork=(x,y)=>rim(x,y)||expectRim&&lobe(x,y)?15:
    Math.min(expectRim?seam(x,y):255,distractor(x,y),glyphFringe(x,y)===245?245:255);
  const before=(x,y)=>rim(x,y)||lobe(x,y)||core(x,y)||chainedInk(x,y)?15:
    Math.min(seam(x,y),chainFaintLink(x,y),glyphFringe(x,y),distractor(x,y));
  return {w,h,focus,lobe,rim,core,chainedInk,artwork,
    original:raster(w,h,before),truth:raster(w,h,artwork)};
}

// A crop-rim band, a first compact dark mark behind a faint bridge of
// `first` samples, and a second mark behind a second bridge of `second`
// samples. The geometry is independent of the selection algorithm: only a
// witnessed three-sample bridge may carry rim protection into either mark.
export const antialiasBridgeBox = {x:4,y:6,w:48,h:30};
export function antialiasBridgeFixture({first=2,second=1,transpose=false,paper=255,shadowSeam=false}={}) {
  const w=transpose?42:56,h=transpose?56:42;
  const focus=transpose?{x:6,y:4,w:30,h:48}:antialiasBridgeBox;
  const turn=fn=>transpose?(x,y)=>fn(y,x):fn;
  const rim=turn((x,y)=>x<=3);
  const firstMark=turn((x,y)=>x>=4+first&&x<8+first&&y>=16&&y<20);
  const secondMark=turn((x,y)=>x>=8+first+second&&x<15+first+second&&y>=13&&y<24);
  const bridge1=turn((x,y)=>y===18&&x>=4&&x<4+first);
  const bridge2=turn((x,y)=>y===18&&x>=8+first&&x<8+first+second);
  const seam=turn((x,y)=>y===17&&x>=2&&x<=4);
  const original=raster(w,h,(x,y)=>shadowSeam&&seam(x,y)?242:
    rim(x,y)||firstMark(x,y)||secondMark(x,y)?15:
      bridge1(x,y)||bridge2(x,y)?((x+y)%2?224:227):paper);
  return {w,h,focus,paper,rim,firstMark,secondMark,bridge1,bridge2,original};
}

export function completionFixture({largeWidth=12,contour=false,paper=247}={}) {
  const w=56,h=42,focus={x:6,y:6,w:44,h:30},start=contour?15:10;
  const large=(x,y)=>x>=start&&x<start+largeWidth&&y>=9&&y<33;
  const small=(x,y)=>x>=33&&x<38&&y>=14&&y<26;
  const art=(x,y)=>x<4||contour&&x>=7&&x<=11&&y>=12&&y<=24?15:
    contour&&x>=4&&x<=6&&y===18?220:paper;
  const original=raster(w,h,(x,y)=>large(x,y)||small(x,y)?15:art(x,y));
  return {w,h,focus,original,truth:raster(w,h,art),large,small,art};
}

// Synthesize both the original small-glyph path and the oversized artwork
// witness without copying a project crop. Labels come from drawing geometry.
export function shortRimLobeFixture({samples=1, artwork=true, oversized=false, mirror=false}={}) {
  const w=56,h=42,focus={x:6,y:6,w:44,h:30};
  const turn=fn=>(x,y)=>fn(mirror?w-1-x:x,y);
  const x0=4+samples, width=artwork?(oversized?13:10):3, height=artwork?24:5;
  const y0=18-Math.floor(height/2);
  const lobe=turn((x,y)=>x>=x0&&x<x0+width&&y>=y0&&y<y0+height);
  const glyph=turn((x,y)=>x>=36&&x<40&&y>=15&&y<19);
  const rim=turn((x,_y)=>x<=3);
  const bridge=turn((x,y)=>y===18&&x>=4&&x<x0);
  const legacy=[];
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(lobe(x,y)||glyph(x,y)) legacy.push([x,y,1]);
  const original=raster(w,h,(x,y)=>rim(x,y)||lobe(x,y)||glyph(x,y)?15:bridge(x,y)?224:255);
  return {w,h,focus,lobe,glyph,rim,bridge,legacy,original};
}

// Procedural contour witnesses, with labels derived from the drawing recipe.
// The dark downstream lobe is connected through a genuine 3-sample bridge;
// only the shade of the *preceding* single connector is varied.
export function subCoreRimFixture({shade=190,mirror=false}={}) {
  const w=56,h=42,focus=antialiasBridgeBox;
  const turn=fn=>(x,y)=>fn(mirror?w-1-x:x,y);
  const rim=turn(x=>x<=3);
  const anchor=turn((x,y)=>x>=5&&x<=8&&y>=16&&y<=19);
  const protectedLobe=turn((x,y)=>x>=12&&x<=18&&y>=13&&y<=23);
  const bridge=turn((x,y)=>x>=9&&x<=11&&y===18);
  const connector=turn((x,y)=>x===4&&y===18);
  const original=raster(w,h,(x,y)=>rim(x,y)||anchor(x,y)||protectedLobe(x,y)?15:
    connector(x,y)?shade:bridge(x,y)?224:255);
  return {w,h,focus,original,protectedLobe};
}

// A witnessed weak arm beside an erasable glyph and an unused weak spur.
// The spur has no accepted dark terminal and remains ordinary glyph fringe.
export function acceptedRimSeamFixture({transpose=false}={}) {
  const w=transpose?42:56,h=transpose?56:42;
  const focus=transpose?{x:6,y:4,w:30,h:48}:antialiasBridgeBox;
  const t=fn=>transpose?(x,y)=>fn(y,x):fn;
  const rim=t((x,y)=>x<=3||(x===17&&y>=14));
  const seam=t((x,y)=>x>=4&&x<=20&&y===10);
  const lobe=t((x,y)=>x>=21&&x<=24&&y>=8&&y<=11);
  const glyph=t((x,y)=>(x>=12&&x<=14&&y>=12&&y<=15)||(x>=35&&x<=38&&y>=15&&y<=18));
  const spur=t((x,y)=>x===11&&y===14);
  const fringe=t((x,y)=>(x===14&&y===11)||((x===15||x===16)&&y===14));
  const original=raster(w,h,(x,y)=>rim(x,y)||lobe(x,y)||glyph(x,y)?15:
    seam(x,y)||spur(x,y)||fringe(x,y)?224:255);
  return {w,h,focus,original,rim,seam,lobe,glyph,spur};
}
