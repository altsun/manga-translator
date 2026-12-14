import assert from "node:assert/strict";
import { pageTranslationPlacement, pageTranslationRegion, regionCenter } from "../../src/regions.js";

const epsilon = 1e-8;
const close = (a,b) => assert.ok(Math.abs(a-b) <= epsilon, `${a} != ${b}`);
const onPage = (points,page) => points.every(([x,y]) =>
  x >= -epsilon && y >= -epsilon && x <= page.width+epsilon && y <= page.height+epsilon);
const mean = points => [0,1].map(i => points.reduce((sum,p)=>sum+p[i],0) / points.length);
const limits = (points,i) => [Math.min(...points.map(p=>p[i])),Math.max(...points.map(p=>p[i]))];

// Independent corner oracle: enumerate actual corners with a rotation matrix.
// It does not call regionSize or use the implementation's half-extent formula.
function pointsFor(r) {
  const a = r.rot * Math.PI / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const quad = r.shape === "quad" ? r.quad : null;
  const origin = quad ? mean(quad) : [r.x+r.w/2,r.y+r.h/2];
  const local = quad?.map(([x,y]) => {
    const dx=x-origin[0], dy=y-origin[1];
    return [dx*c+dy*s,dy*c-dx*s];
  });
  const dims = quad ? [0,1].map(i=>{const [lo,hi]=limits(local,i);return Math.max(8,hi-lo);}) : [r.w,r.h];
  const corners = [-1,1].flatMap(i => [-1,1].map(j => {
    const dx=i*dims[0]/2,dy=j*dims[1]/2;
    return [dx*c-dy*s,dy*c+dx*s];
  }));
  return { origin, points: corners.concat(quad?.map(([x,y])=>[x-origin[0],y-origin[1]]) ?? []) };
}
const place = (points,{x,y,scale}) => points.map(([u,v])=>[x+u*scale,y+v*scale]);
const shapes = [
  {shape:"rect", x:11,y:12,w:40,h:18},
  {shape:"rect", x:-4,y:1,w:110,h:12},
  {shape:"quad", x:1,y:3,w:60,h:50,quad:[[1,3],[61,10],[18,53]]},
  {shape:"quad", x:5,y:5,w:12,h:3,quad:[[5,5],[17,8],[17,8],[5,5]]},
];
let cases = 0;
for (const shape of shapes)
for (const rot of [-179,-90,-47,0,15,45,89,123,180])
for (const width of [1,9,40,83,320])
for (const height of [1,8,23,91,400])
for (const x of [-1e12,-1,0.5,8,50,1e12])
for (const y of [-1e12,0.5,19,1e12]) {
  const r = {...shape,rot,style:{keep:false},translationPosition:{x,y}};
  const original = structuredClone(r);
  const page = {width,height};
  const {points} = pointsFor(r);
  const [loX,hiX]=limits(points,0),[loY,hiY]=limits(points,1);
  const fit = Math.min(1,width/(hiX-loX),height/(hiY-loY));
  const near = (v,min,max) => v<min?min:v>max?max:v;
  const result = pageTranslationPlacement(r,page);
  assert.ok(result);
  close(result.scale,fit);
  close(result.x,near(x,-loX*fit,width-hiX*fit));
  close(result.y,near(y,-loY*fit,height-hiY*fit));
  assert.ok(onPage(place(points,result),page));
  const projected = pageTranslationRegion(r,page);
  const center = regionCenter(projected);
  close(center.x,result.x); close(center.y,result.y);
  if (shape.shape==="quad") assert.ok(onPage(projected.quad,page));
  assert.deepEqual(r,original);
  const keep={...r,style:{keep:true}};
  assert.equal(pageTranslationRegion(keep,page),keep);
  cases++;
}
const rect={...shapes[0],rot:0,translationPosition:{x:0.5,y:50}};
assert.equal(Math.min(...place(pointsFor(rect).points,{x:0.5,y:50,scale:1}).map(p=>p[0])),-19.5);
for (const [region,page,broken] of [
  [rect,{width:100,height:100},{x:0.5,y:50,scale:1}],
  [{...rect,rot:45},{width:100,height:100},{x:20,y:9,scale:1}],
  [rect,{width:6,height:10},{x:3,y:5,scale:1}],
]) {
  const {points}=pointsFor(region);
  assert.equal(onPage(place(points,broken),page),false);
  assert.equal(onPage(place(points,pageTranslationPlacement(region,page)),page),true);
}
console.log(`Translation placement: ${cases} bounded poses and three rejected controls.`);
