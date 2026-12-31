globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import {pages,sequence} from './multi-page-partial-fixtures.mjs';
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';
const {defaultStyle,fontString,regionTextTransform,applyTransform,pageTranslationPlacement,regionSize,regionAngleDeg}=await import('/src/regions.js');
const {computeLayout,layoutFrameRegion,exportPageBlob}=await import('/src/render.js');
const {keepOriginalEnabled}=await import('/src/page-policy.js');
// Execute the actual two preview function bodies without launching the app
// or opening a workspace/project. Keep exact unique source anchors.
const main=await (await fetch('/src/main.js')).text();
function part(start,end){
  if(main.split(start).length!==2||main.split(end).length!==2)throw Error('Preview source anchor drift');
  return main.slice(main.indexOf(start),main.indexOf(end,main.indexOf(start)));
}
const makePreview=new Function(part('function makePreview(', 'function regionSvg(')+'\nreturn makePreview;')();
const preview=new Function('keepOriginalEnabled','globalTextStyle','computeLayout','layoutFrameRegion','pageTranslationPlacement',
  'regionSize','regionAngleDeg','makePreview',part('function translatedPreview(', 'function refreshSinglePanePreview(')+'\nreturn translatedPreview;')(
  keepOriginalEnabled,()=>({size:24}),computeLayout,layoutFrameRegion,pageTranslationPlacement,regionSize,regionAngleDeg,makePreview);
const frame=f=>f?[f.x,f.y,f.w,f.h]:null;
const layoutReceipt=l=>({frame:frame(l.frame),size:l.size,lh:l.lh,total:l.total,lines:l.lines,lineWidths:l.lineWidths??null,overflow:!!l.overflow});
const inside=(x,y,rect)=>rect&&x>=rect[0]&&y>=rect[1]&&x<rect[0]+rect[2]&&y<rect[1]+rect[3];
const colorKey=(r,g,b)=>r>120&&g<100&&b<100?'#e00000':b>120&&r<100&&g<100?'#0000e0':g>120&&r<100&&b<100?'#00c000':null;
async function sha(pixels){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))).map(x=>x.toString(16).padStart(2,'0')).join('');}
async function visit(item) {
  const fixture=pages[item.page],regions=fixture.regions.map(r=>({...structuredClone(r),style:{...defaultStyle(24),
    autoUppercase:false,textTransform:'uppercase',...r.style}}));
  if(item.reverse)regions.reverse();
  const page={width:fixture.width,height:fixture.height,regions};
  const original=JSON.stringify(page);
  const source=document.createElement('canvas');source.width=page.width;source.height=page.height;
  const ctx=source.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,page.width,page.height);
  ctx.strokeStyle='#c0c0c0';ctx.lineWidth=2;
  const bubbles=new Set();
  for(const r of regions){const b=r.bubble;if(!b||bubbles.has(JSON.stringify(b)))continue;bubbles.add(JSON.stringify(b));
    ctx.beginPath();ctx.ellipse(b.x+b.w/2,b.y+b.h/2,b.w/2-3,b.h/2-3,0,0,Math.PI*2);ctx.stroke();}
  const rows=[];
  for(const r of regions){
    const layout=computeLayout(r,24,page),node=preview(r,1,page);
    let previewReceipt=null;
    if(node){document.body.appendChild(node);previewReceipt={frame:[node.style.left,node.style.top,node.style.width,node.style.height].map(parseFloat),
      size:parseFloat(node.style.fontSize),clip:node.style.overflow==='hidden',lines:node.textContent.split('\n')};node.remove();}
    let legacy=null;
    if(layout.frame){
      // Synthetic kept peer is deliberately inside potential expansion to
      // force the actual legacy path. Compare measured readability only;
      // independent frame/chord/pixel oracles live on the Node side.
      const blocker={id:'legacy-blocker',cls:'text_bubble',shape:'rect',...layout.frame,text:'',style:{...defaultStyle(24),keep:true}};
      legacy=layoutReceipt(computeLayout(r,24,{...page,regions:[r,blocker]}));
    }
    const measure=document.createElement('canvas').getContext('2d');measure.font=fontString(r.style,layout.size);
    const glyphWidths=layout.lines.map(line=>{const m=measure.measureText(line);return m.actualBoundingBoxLeft+m.actualBoundingBoxRight;});
    rows.push({id:r.id,color:r.style.color,preview:previewReceipt,layout:layoutReceipt(layout),legacy,glyphWidths,
      transformed:applyTransform(r.text,regionTextTransform(r)),ink:{n:0,minX:page.width,minY:page.height,maxX:-1,maxY:-1,outside:0,peer:0}});
  }
  const blob=await exportPageBlob(source,regions,{preferredSize:24,skipErase:true});
  const bitmap=await createImageBitmap(blob),out=document.createElement('canvas');out.width=bitmap.width;out.height=bitmap.height;
  out.getContext('2d').drawImage(bitmap,0,0);const rgba=out.getContext('2d').getImageData(0,0,out.width,out.height).data;
  for(let y=0;y<out.height;y++)for(let x=0;x<out.width;x++){
    const i=(y*out.width+x)*4,k=colorKey(rgba[i],rgba[i+1],rgba[i+2]);
    if(!k)continue;const row=rows.find(r=>r.color===k);if(!row)throw Error('Unknown colored ink');
    const expected=fixture.expected.find(e=>e.id===row.id),z=row.ink;
    z.n++;z.minX=Math.min(z.minX,x);z.minY=Math.min(z.minY,y);z.maxX=Math.max(z.maxX,x);z.maxY=Math.max(z.maxY,y);
    if(!inside(x,y,expected.frame))z.outside++;
    if(fixture.expected.some(e=>e.id!==row.id&&inside(x,y,e.frame)))z.peer++;
  }
  const result={name:item.label,native:[bitmap.width,bitmap.height],unchanged:JSON.stringify(page)===original,pixelSha:await sha(rgba),regions:rows};
  bitmap.close();return result;
}
try{
  const output=[];for(const item of sequence)output.push(await visit(item));
  await fetch('/receipt',{method:'POST',body:JSON.stringify({ok:true,output})});
}catch(error){await fetch('/receipt',{method:'POST',body:JSON.stringify({ok:false,error:String(error?.message??error)})});}
