globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
// Native synthetic acceptance for collision-constrained balloon expansion.
// Existing Chrome only; no user page, external assets, or browser profile.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readReceipt } from "./multi-page-receipt-reader.mjs";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';
const chrome = process.env.CHROME_BINARY;
if (!chrome) throw Error("Set CHROME_BINARY to an existing Chrome executable");
const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const compoundNames = process.argv.includes("--compound-names");
const fixture = `
(async () => {
  const {defaultStyle,fontString,pageTranslationPlacement,regionSize,regionAngleDeg}=await import('/src/regions.js');
  const {computeLayout,layoutFrameRegion,exportPageBlob}=await import('/src/render.js');
  const {keepOriginalEnabled}=await import('/src/page-policy.js');
  const main=await (await fetch('/src/main.js')).text();
  const part=(a,b)=>main.slice(main.indexOf(a),main.indexOf(b,main.indexOf(a)));
  const makePreview=new Function(part('function makePreview(','function regionSvg(')+'\\nreturn makePreview;')();
  const preview=new Function('keepOriginalEnabled','globalTextStyle','computeLayout','layoutFrameRegion',
    'pageTranslationPlacement','regionSize','regionAngleDeg','makePreview',
    part('function translatedPreview(','function refreshSinglePanePreview(')+'\\nreturn translatedPreview;')(
      keepOriginalEnabled,()=>({size:24}),computeLayout,layoutFrameRegion,pageTranslationPlacement,regionSize,regionAngleDeg,makePreview);
  const check=(ok,message)=>{if(!ok)throw Error(message)};
  const W=320,H=260;
  const target={id:'target',cls:'text_bubble',shape:'rect',x:80,y:90,w:60,h:30,
    bubble:{x:50,y:20,w:100,h:180},text:'READ EACH WORD IN THE BOX',
    style:{...defaultStyle(24),autoFit:true,color:'#e00000'}};
  const kept={id:'kept',cls:'text_free',shape:'rect',x:58,y:35,w:20,h:120,
    text:'',style:{...defaultStyle(24),keep:true}};
  const short={...target,x:180,y:100,w:70,h:26,bubble:{x:170,y:30,w:100,h:180},text:'HELLO THERE!'};
  const top={...kept,x:185,y:44,w:10,h:10};
  const vietnamese={...target,bubble:{x:50,y:20,w:130,h:200},text:'Cậu vẫn ở đấy chứ?\\nTớ sẽ đợi ở cửa dưới!',
    style:{...target.style,family:'Arial, sans-serif',autoUppercase:false,textTransform:'none'}};
  const viPeer={...kept,x:61,y:37,w:20,h:140};
  const fixed={id:'fixed',cls:'text_free',shape:'rect',x:285,y:225,w:10,h:10,text:'x',
    style:{...defaultStyle(7),autoFit:false}};
  const canvas=()=>{const c=document.createElement('canvas');c.width=W;c.height=H;
    const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);return c;};
  const mask=c=>{const data=c.getContext('2d').getImageData(0,0,W,H).data,out=new Uint8Array(W*H);
    for(let i=0;i<out.length;i++)out[i]=data[4*i]>120&&data[4*i+1]<100&&data[4*i+2]<100?1:0;return out;};
  const points=m=>{const out=[];for(let i=0;i<m.length;i++)if(m[i])out.push([i%W,Math.floor(i/W)]);return out;};
  const inside=(x,y,b)=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h;
  const standardRows=[
    {name:'partial-side',r:target,p:kept,partial:true},
    {name:'partial-top',r:short,p:top,partial:true},
    {name:'partial-vietnamese',r:vietnamese,p:viPeer,partial:true},
    {name:'center-blocked',r:target,p:{...kept,x:105,y:100,w:10,h:10},partial:false},
    {name:'manual-size',r:{...target,style:{...target.style,manualStyleKeys:['size']}},p:kept,partial:false},
    {name:'unknown-fixed',r:target,p:fixed,partial:false},
  ];
  const compoundName={...target,x:100,y:100,w:30,h:20,bubble:{x:60,y:20,w:110,h:180},
    style:{...target.style,family:'Arial, sans-serif',autoUppercase:false,textTransform:'none'}};
  const namePeer={...kept,x:68,y:40,w:12,h:115};
  const roomyName={...compoundName,x:40,y:90,w:230,h:60,bubble:{x:25,y:45,w:270,h:140}};
  const distantNamePeer={...kept,x:300,y:230,w:10,h:10};
  const nameRows=[
    {name:'compound-mixed',r:{...compoundName,text:'Miyakonojou-san'},p:namePeer,partial:true,cuts:[4,6,8]},
    {name:'compound-uppercase',r:{...compoundName,text:'MIYAKONO-JOU-SAN.'},p:namePeer,partial:true,cuts:[4]},
    {name:'compound-typographic',r:{...compoundName,text:'Miyakonojou‐san.'},p:namePeer,partial:true,cuts:[4,6,8]},
    {name:'compound-fixed',r:{...roomyName,text:'Miyakonojou-san',style:{...roomyName.style,autoFit:false,size:24}},p:distantNamePeer,partial:false,cuts:[]},
    {name:'compound-roomy',r:{...roomyName,text:'Miyakonojou-san'},p:distantNamePeer,partial:false,cuts:[]},
    {name:'compound-nonlatin',r:{...compoundName,text:'Приветствие-мир.'},p:namePeer,partial:true,cuts:[]},
  ];
  const rows=${compoundNames ? "nameRows" : "standardRows"};
  const output=[];
  for(const {name,r,p,partial,cuts} of rows){
    const page={width:W,height:H,regions:[r,p]},before=JSON.stringify(page.regions);
    const base=computeLayout(r,24,{...page,regions:[r,fixed===p?{...fixed,id:'other-fixed'}:fixed]});
    const layout=computeLayout(r,24,page);
    check(Boolean(layout.frame)===partial,name+': unexpected expansion');
    check(!partial||layout.size>base.size,name+': font did not grow');
    check(layout.size>=base.size,name+': font reduced');
    if(name==='partial-vietnamese'){
      check(document.fonts.check('700 24px Arial',r.text),name+': explicit offline fallback unavailable');
      const normalize=value=>value.replace(/\\s+/g,' ').trim();
      check(normalize(layout.lines.join(' '))===normalize(r.text),name+': Vietnamese text/diacritics changed');
    }
    if(cuts){
      check(document.fonts.check('700 24px Arial',r.text),name+': explicit offline fallback unavailable');
      const joined=layout.lines.join('');
      check([r.text,...cuts.map(c=>r.text.slice(0,c)+'-'+r.text.slice(c))].includes(joined),
        name+': unexpected letter, case, punctuation or separator change');
    }
    const frame=layout.frame??{x:r.x,y:r.y,w:r.w,h:r.h};
    const dom=[];
    for(const scale of [1,0.5]){
      const node=preview(r,scale,page);document.body.appendChild(node);
      check(node.textContent===layout.lines.join('\\n'),name+': preview text mismatch');
      for(const [key,value] of Object.entries({left:frame.x,top:frame.y,width:frame.w,height:frame.h}))
        check(Math.abs(parseFloat(node.style[key])-value*scale)<1e-6,name+': preview '+key);
      check(Math.abs(parseFloat(node.style.fontSize)-layout.size*scale)<1e-6,name+': preview font size');
      check(Math.abs(parseFloat(node.style.lineHeight)-layout.lh*scale)<1e-6,name+': preview line spacing');
      const range=document.createRange();range.selectNodeContents(node);
      const ink=range.getBoundingClientRect(),box=node.getBoundingClientRect();
      if(partial)check(ink.left>=box.left-1&&ink.right<=box.right+1&&ink.top>=box.top-1&&ink.bottom<=box.bottom+1,
        name+': preview text outside clipping frame');
      dom.push({scale,font:parseFloat(node.style.fontSize),width:parseFloat(node.style.width),height:parseFloat(node.style.height)});
      node.remove();
    }
    const source=canvas(),sc=source.getContext('2d');
    if(p.style.keep){sc.fillStyle='#0000e0';sc.fillRect(p.x,p.y,p.w,p.h);}
    const blob=await exportPageBlob(source,page.regions,{preferredSize:24,skipErase:true});
    const bitmap=await createImageBitmap(blob);
    check(bitmap.width===W&&bitmap.height===H,name+': native size changed');
    const actual=canvas();actual.getContext('2d').drawImage(bitmap,0,0);bitmap.close();
    const bits=mask(actual),ink=points(bits);
    check(ink.length>0,name+': no translated ink');
    if(partial){
      for(const [x,y] of ink){
        check(inside(x,y,frame),name+': ink outside frame');
        check(!inside(x,y,p),name+': ink intersects kept peer');
        const dx=(x+.5-r.bubble.x-r.bubble.w/2)/(r.bubble.w/2),dy=(y+.5-r.bubble.y-r.bubble.h/2)/(r.bubble.h/2);
        check(dx*dx+dy*dy<=1.02,name+': ink outside ellipse');
      }
      // Unclipped independent reference with the selected lines, font and
      // explicit absolute baselines: clipping must not remove translated ink.
      const ref=canvas(),rc=ref.getContext('2d');
      rc.font=fontString(r.style,layout.size);rc.fillStyle=r.style.color;rc.textAlign='center';rc.textBaseline='middle';
      const cy=frame.y+frame.h/2,first=cy-layout.total/2+layout.lh/2;
      for(let i=0;i<layout.lines.length;i++)rc.fillText(layout.lines[i],frame.x+frame.w/2,first+i*layout.lh);
      const unbiased=mask(ref);
      check(bits.every((v,i)=>v===unbiased[i]),name+': clipping changed rendered ink');
    }
    if(partial){
      const moved={...p,x:300,y:230,w:10,h:10};
      const newPage={...page,regions:[r,moved]};
      const movedFit=computeLayout(r,24,newPage);
      check(movedFit.frame&&movedFit.size>=layout.size,name+': released reservation did not restore full fit');
      const revisit=computeLayout(r,24,page);
      check(JSON.stringify(revisit)===JSON.stringify(layout),name+': resize/revisit drift');
    }
    check(JSON.stringify(page.regions)===before,name+': stored geometry/text mutated');
    output.push({name,baseline:base.size,size:layout.size,frame:layout.frame??null,lines:layout.lines.length,ink:ink.length,dom,
      ...(name==='partial-vietnamese'||cuts?{fontFamily:r.style.family,translation:layout.lines}: {})});
  }
  // Exact reviewer oversized/off-page geometry, real Canvas in both orders.
  // Both retain source frames because a scaled full reservation cannot prove
  // that an unplaced partial is reserved. No colored ink may enter a peer.
  const makeOversized=(id,x,color)=>({id,cls:'text_bubble',shape:'rect',x,y:40,w:40,h:20,
    bubble:{x:-160,y:0,w:620,h:360},text:'READ EACH WORD IN THE BOX',
    style:{...defaultStyle(24),autoFit:true,color}});
  const a=makeOversized('oversized-a',20,'#e00000'),b=makeOversized('oversized-b',230,'#0000e0');
  const oversized=[];let priorPixels;
  for(const regions of [[a,b],[b,a]]){
    const page={width:300,height:300,regions},before=JSON.stringify(regions);
    const fits=[a,b].map(r=>computeLayout(r,24,page));
    check(fits.every(l=>!l.frame),'oversized placement must refuse partial');
    for(const [index,r] of [a,b].entries()){
      const pv=preview(r,1,page);
      check(parseFloat(pv.style.left)===r.x&&parseFloat(pv.style.top)===r.y&&
        parseFloat(pv.style.width)===r.w&&parseFloat(pv.style.height)===r.h,
        'oversized DOM must retain source frame');
      check(parseFloat(pv.style.fontSize)===fits[index].size,'oversized DOM/Canvas size parity');
    }
    const source=document.createElement('canvas');source.width=source.height=300;
    const ctx=source.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,300,300);
    const blob=await exportPageBlob(source,regions,{preferredSize:24,skipErase:true});
    const bitmap=await createImageBitmap(blob),result=document.createElement('canvas');
    check(bitmap.width===300&&bitmap.height===300,'oversized export size');
    result.width=result.height=300;result.getContext('2d').drawImage(bitmap,0,0);bitmap.close();
    const pixels=result.getContext('2d').getImageData(0,0,300,300).data,ink=[0,0];
    for(let y=0;y<300;y++)for(let x=0;x<300;x++){
      const i=(y*300+x)*4,r=pixels[i],g=pixels[i+1],blue=pixels[i+2];
      const k=r>120&&g<100&&blue<100?0:blue>120&&r<100&&g<100?1:-1;
      if(k<0)continue;ink[k]++;
      check(inside(x,y,[a,b][k]),'oversized colored ink outside source frame');
    }
    check(ink.every(n=>n>0),'oversized visible ink witness');
    if(priorPixels)check(pixels.every((v,i)=>v===priorPixels[i]),'oversized order changed actual pixels');
    priorPixels=pixels;
    check(JSON.stringify(regions)===before,'oversized stored geometry changed');
    oversized.push({order:regions.map(r=>r.id),sizes:fits.map(l=>l.size),frames:fits.map(l=>l.frame??null),ink});
  }
  await fetch('/receipt',{method:'POST',body:JSON.stringify({ok:true,output,oversized})});
})().catch(e=>fetch('/receipt',{method:'POST',body:JSON.stringify({ok:false,error:String(e.stack||e)})}));
`;
let resolveReceipt,delivered=false;
const received=new Promise(resolve=>{resolveReceipt=resolve;});
const server=createServer(async(req,res)=>{
  try{
    const path=new URL(req.url,"http://127.0.0.1").pathname;
    if(path==="/receipt"&&req.method==="POST"&&!delivered){
      const parsed=await readReceipt(req,65536);
      if(parsed.status!==204)return res.writeHead(parsed.status).end();
      delivered=true;resolveReceipt(parsed.receipt);return res.writeHead(204).end();
    }
    if(req.method!=="GET")return res.writeHead(405).end();
    if(path==="/")return res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"})
      .end('<!doctype html><meta charset=utf-8><script type="module" src="/fixture.mjs"></script>');
    if(path==="/fixture.mjs")return res.writeHead(200,{"Content-Type":"text/javascript; charset=utf-8"}).end(fixture);
    const file=resolve(repo,decodeURIComponent(path.slice(1)));
    if(!file.startsWith(resolve(repo,"src")+sep)||!file.endsWith(".js"))return res.writeHead(404).end();
    res.writeHead(200,{"Content-Type":"text/javascript; charset=utf-8","Cache-Control":"no-store"});
    res.end(await readFile(file));
  }catch{res.writeHead(404).end();}
});
const profile=await mkdtemp(join(tmpdir(),"mt-partial-balloon-"));let browser;
try{
  server.listen(0,"127.0.0.1");await once(server,"listening");
  browser=spawn(chrome,["--headless=new","--disable-background-networking","--disable-component-update","--disable-sync","--no-first-run",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",`--user-data-dir=${profile}`,`http://127.0.0.1:${server.address().port}/`],
    {stdio:["ignore","pipe","pipe"],windowsHide:true});
  browser.stdout.resume();browser.stderr.resume();
  let timer;
  const receipt=await Promise.race([received,once(browser,"exit").then(([code])=>{throw Error("Chrome exited before receipt: "+code);}),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Native partial-area receipt timeout")),60000);})]).finally(()=>clearTimeout(timer));
  assert.equal(receipt.ok,true,JSON.stringify(receipt));
  assert.equal(receipt.output.length,6);
  assert.equal(receipt.oversized.length,2);
  console.log(JSON.stringify({result:compoundNames?"native-synthetic-compound-name":"native-synthetic-partial-balloon",...receipt}));
}finally{
  if(browser&&browser.exitCode===null){browser.kill();await Promise.race([once(browser,"exit"),new Promise(resolve=>setTimeout(resolve,2000))]);}
  server.closeAllConnections();server.close();
  await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});
}
