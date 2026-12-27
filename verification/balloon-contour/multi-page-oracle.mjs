import assert from 'node:assert/strict';
import {pages,sequence} from './multi-page-fixtures.mjs';
const close=(a,b)=>Math.abs(a-b)<=1e-6;
const normalize=s=>s.replace(/\s+/gu,' ').trim();
export function ellipseWidths(region,layout,frame) {
  const [x,y,w,h]=frame,rx=region.bubble.w/2,ry=region.bubble.h/2;
  const cx=region.bubble.x+rx-(x+w/2),cy=region.bubble.y+ry-(y+h/2);
  // Fixture text is centered vertically. Independent ellipse chord from
  // the outer edge of each line band; no render.js layout helper imported.
  return layout.lines.map((_,i)=>{
    const center=(i-(layout.lines.length-1)/2)*layout.lh;
    const edge=Math.abs(center-cy)+layout.lh/2;
    return Math.min(w-4,edge>=ry?0:Math.max(0,2*rx*Math.sqrt(1-(edge/ry)**2)-2*Math.abs(cx)-4));
  });
}
function validateRegion(row,expected,region) {
  assert.equal(row.id,expected.id,'exact region identity');
  if(!expected.ink){
    assert.equal(row.preview,null,'suppressed region has no translated DOM');
    assert.equal(row.ink.n,0,'suppressed region has no colored ink');
    return;
  }
  assert.deepEqual(!!row.layout.frame,expected.expanded,'independent expansion label');
  if(expected.expanded)assert.deepEqual(row.layout.frame,expected.frame,'independent inset label');
  assert.deepEqual(row.preview.frame,expected.frame,'DOM frame agrees with independent label');
  assert.equal(row.preview.clip,true,'DOM clipping preserved');
  assert.equal(row.preview.size,row.layout.size,'DOM and Canvas layout use identical size');
  assert.deepEqual(row.preview.lines,row.layout.lines,'DOM and Canvas layout use identical lines');
  assert.equal(normalize(row.layout.lines.join(' ')),normalize(row.transformed),'complete translation retained');
  assert.equal(normalize(row.transformed),normalize(region.text.toUpperCase()),'literal fixture translation retained');
  const [x,y,w,h]=expected.frame;
  const {n,minX,minY,maxX,maxY,outside,peer}=row.ink;
  assert.ok(n>10,'positive visible ink witness');
  assert.equal(outside,0,'no colored ink outside independent clip');
  assert.equal(peer,0,'no colored ink in peer clip');
  assert.ok(minX>=x&&maxX<x+w&&minY>=y&&maxY<y+h,'ink bounds inside independent clip');
  if(expected.expanded){
    assert.ok(minX>x&&maxX<x+w-1&&minY>y&&maxY<y+h-1,'expanded glyphs avoid clip edge');
    assert.ok(row.layout.size>row.legacy.size||
      (row.layout.size===row.legacy.size&&row.layout.lines.length<row.legacy.lines.length)||
      row.legacy.overflow===true,'actual expanded fit improves forced legacy');
    assert.equal(row.legacy.frame,null,'legacy comparison actually blocks expansion');
    assert.ok(row.layout.size<=24&&!row.layout.overflow&&row.layout.total<=h+1,'expanded fit bounded');
    const widths=ellipseWidths(region,row.layout,expected.frame);
    assert.equal(row.layout.lineWidths.length,widths.length,'all contour bands observed');
    for(let i=0;i<widths.length;i++){
      assert.ok(close(row.layout.lineWidths[i],widths[i]),'independent ellipse chord');
      assert.ok(row.glyphWidths[i]<=widths[i]+1,'actual font bounds fit ellipse band');
    }
  }
}
export function validateMultiPageReceipt(receipt,fixturePages=pages) {
  assert.equal(receipt.ok,true,'native fixture completed');
  assert.equal(receipt.output.length,sequence.length,'all page visits retained');
  const byLabel=new Map();let expanded=0,visible=0,suppressed=0;
  for(const [i,visit] of sequence.entries()){
    const row=receipt.output[i],fixture=fixturePages[visit.page];
    assert.equal(row.name,visit.label,'exact page sequence');
    assert.deepEqual(row.native,[fixture.width,fixture.height],'native export dimensions');
    assert.equal(row.unchanged,true,'stored geometry/style/text unchanged');
    assert.match(row.pixelSha,/^[a-f0-9]{64}$/u,'measured pixel identity');
    assert.equal(row.regions.length,fixture.expected.length,'complete region census');
    assert.equal(new Set(row.regions.map(r=>r.id)).size,row.regions.length,'distinct page-local region IDs');
    for(const expected of fixture.expected){
      const region=fixture.regions.find(r=>r.id===expected.id),result=row.regions.find(r=>r.id===expected.id);
      assert.ok(result,'required region present');
      validateRegion(result,expected,region);
      if(expected.ink){visible++;if(expected.expanded)expanded++;}else suppressed++;
    }
    byLabel.set(row.name,row);
  }
  assert.equal(byLabel.get('mixed-first').pixelSha,byLabel.get('mixed-reversed').pixelSha,'region order independent actual pixels');
  assert.equal(byLabel.get('portrait-first').pixelSha,byLabel.get('portrait-revisited').pixelSha,'interleaved page revisit actual pixels');
  return {pages:fixturePages.length,visits:sequence.length,expanded,visible,suppressed};
}
