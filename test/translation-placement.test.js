import assert from "node:assert/strict";
import test from "node:test";
import { pageTranslationPlacement, pageTranslationRegion, regionBounds } from "../src/regions.js";

const region = { shape:"rect", x:10, y:20, w:40, h:18, rot:0,
  source:"source", text:"translated", bubble:{ x:6,y:15,w:50,h:28 }, style:{keep:false},
  translationPosition:{x:0.5,y:30} };

test("a legacy center half a pixel from the edge projects the entire rectangle on-page",()=>{
  const page={width:100,height:80};
  const before=structuredClone(region);
  const projected=pageTranslationRegion(region,page);
  assert.equal(projected.x,0);
  assert.equal(projected.w,40);
  assert.deepEqual(region,before);
});

test("oversized rotated translation is scaled uniformly without resizing OCR or changing Keep",()=>{
  const page={width:18,height:14};
  const rotated={...region,rot:45};
  const pose=pageTranslationPlacement(rotated,page);
  const projected=pageTranslationRegion(rotated,page);
  const b=regionBounds(projected);
  assert.ok(pose.scale<1);
  assert.ok(b.x>=-1e-9&&b.y>=-1e-9&&b.x+b.w<=18+1e-9&&b.y+b.h<=14+1e-9);
  assert.equal(projected.w/40,projected.h/18);
  assert.equal(rotated.w,40);
  const frozen={...rotated,style:{keep:true}};
  assert.equal(pageTranslationRegion(frozen,page),frozen);
});

test("an invalid page or requested point does not create a new placement",()=>{
  assert.equal(pageTranslationPlacement(region,null),null);
  assert.equal(pageTranslationPlacement(region,{width:0,height:70}),null);
  assert.equal(pageTranslationPlacement(region,{width:60,height:70},{x:Infinity,y:3}),null);
});
