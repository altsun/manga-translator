import assert from "node:assert/strict";
import test from "node:test";
import { inpaintImage } from "../src/inpaint.js";
import { denseBalloon } from "../verification/balloon-fringe-paper/fixture.mjs";

// Minimal raster-backed Canvas double for the deterministic fill route.
// No approximation of blur, canvas scaling, alpha blending or the AI model.
function surface() {
  const canvas = { width: 0, height: 0 };
  let bytes, rectangles;
  const ctx = {
    drawImage(image, x, y) {
      assert.deepEqual([x,y], [0,0]);
      bytes = new Uint8ClampedArray(image.pixels);
    },
    getImageData(x, y, w, h) {
      const sub = new Uint8ClampedArray(4*w*h);
      for (let row=0;row<h;row++) {
        const start = 4*((y+row)*canvas.width+x);
        sub.set(bytes.subarray(start,start+4*w),row*4*w);
      }
      return {data:sub};
    },
    save(){}, restore(){},
    beginPath() { rectangles = []; },
    rect(...r) { rectangles.push(r); },
    fill() {
      assert.equal(this.fillStyle,"rgb(255, 255, 255)");
      for (const [x,y,w,h] of rectangles) {
        assert.equal(h,1,"not a whole rectangle fill");
        for (let dx=0;dx<w;dx++) {
          const offset = (y*canvas.width+x+dx)*4;
          bytes.fill(255,offset,offset+4);
        }
      }
    },
  };
  canvas.getContext = () => ctx;
  return canvas;
}

test("AI erase uses certified paper without sending this glyph crop to the model", async (t) => {
  t.mock.method(globalThis, "fetch", () => { assert.fail("unexpected model fetch"); });
  const prior=globalThis.document;
  globalThis.document={createElement: surface};
  t.after(() => { if (prior === undefined) delete globalThis.document; else globalThis.document=prior; });
  const f=denseBalloon();
  const original = f.original.slice();
  const image={width:f.w,height:f.h,pixels:f.original};
  const region={...f.focus,cls:"text_bubble",shape:"rect",bubble:{...f.focus},style:{eraseMode:"text"}};
  const out=await inpaintImage(image,[region]);
  assert.deepEqual([out.processed,out.flat,out.skipped,out.fallback],[1,1,0,0]);
  const bytes=out.canvas.getContext("2d").getImageData(0,0,f.w,f.h).data;
  const truth=original.slice();
  for(let p=0;p<f.expected.length;p++) if(f.expected[p]) truth.fill(255,4*p,4*p+4);
  assert.deepEqual(bytes,truth);
  assert.deepEqual(image.pixels,original);
  const kept = await inpaintImage(image,[{...region,style:{...region.style,keep:true}}]);
  assert.equal(kept.processed,0);
  assert.deepEqual(kept.canvas.getContext("2d").getImageData(0,0,f.w,f.h).data,original);
});
