import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pages,sequence} from '../verification/balloon-contour/multi-page-fixtures.mjs';
import {validateMultiPageReceipt} from '../verification/balloon-contour/multi-page-oracle.mjs';

// Independent literal positive receipt for the validator itself, not a
// simulated browser PASS. A single 12px-high centered line is capped by the
// literal inset width less 4px for all chosen expanded fixture ellipses.
function syntheticReceipt() {
  return {ok:true,output:sequence.map(visit=>{
    const page=pages[visit.page],regions=page.expected.map(e=>{
      const r=page.regions.find(x=>x.id===e.id),text=r.text.toUpperCase();
      if(!e.ink)return {id:e.id,preview:null,ink:{n:0}};
      const [x,y,w,h]=e.frame,layout={frame:e.expanded?[...e.frame]:null,size:24,lh:12,total:12,lines:[text],
        lineWidths:e.expanded?[w-4]:null,overflow:false};
      return {id:e.id,preview:{frame:[...e.frame],clip:true,size:24,lines:[text]},layout,transformed:text,
        ink:{n:11,minX:x+2,minY:y+2,maxX:x+5,maxY:y+5,outside:0,peer:0},
        glyphWidths:[1],legacy:e.expanded?{frame:null,size:13,lines:[text],overflow:false}:null};
    });
    if(visit.reverse)regions.reverse();
    return {name:visit.label,native:[page.width,page.height],unchanged:true,pixelSha:String(visit.page+1).repeat(64),regions};
  })};
}
const row=(r,visit,id)=>r.output[visit].regions.find(x=>x.id===id);
const controls=[
  ['expanded frame',r=>row(r,0,'a').layout.frame[0]++],
  ['shared overexpansion',r=>row(r,1,'a').layout.frame=[27,35,77,158]],
  ['DOM stale frame',r=>row(r,1,'a').preview.frame=[27,35,77,158]],
  ['no visible ink',r=>row(r,0,'a').ink.n=0],
  ['outside clip',r=>row(r,0,'a').ink.outside=1],
  ['peer overpaint',r=>row(r,1,'a').ink.peer=1],
  ['lost text',r=>{row(r,0,'a').layout.lines=['WRONG'];row(r,0,'a').preview.lines=['WRONG'];}],
  ['overwide actual glyph',r=>row(r,0,'a').glyphWidths=[10000]],
  ['wrong chord',r=>row(r,0,'a').layout.lineWidths=[1]],
  ['no readable improvement',r=>row(r,0,'a').legacy.size=24],
  ['stored region mutation',r=>r.output[0].unchanged=false],
  ['wrong page dimensions',r=>r.output[0].native=[1,1]],
  ['nondeterministic revisit',r=>r.output[6].pixelSha='f'.repeat(64)],
  ['order dependence',r=>r.output[5].pixelSha='f'.repeat(64)],
  ['suppressed text rendered',r=>row(r,2,'c').ink.n=10],
  ['suppressed preview shown',r=>row(r,2,'c').preview={}],
  ['duplicate region identity',r=>row(r,0,'b').id='a'],
  ['missing page visit',r=>r.output.pop()]
];
test('multi-page visual oracle admits literal valid receipt and rejects independently labeled corruptions',()=>{
  assert.deepEqual(validateMultiPageReceipt(syntheticReceipt()),{pages:5,visits:7,expanded:8,visible:18,suppressed:1});
  for(const [name,mutate] of controls){const r=syntheticReceipt();mutate(r);
    assert.throws(()=>validateMultiPageReceipt(r),Error,name);}
});
test('actual visual oracle guards have nonvacuous LF/CRLF mutation witnesses',async()=>{
  const url=new URL('../verification/balloon-contour/multi-page-oracle.mjs',import.meta.url);
  const source=readFileSync(url,'utf8').replaceAll('\r\n','\n')
    .replace(/from '(\.\.?\/[^']+)'/gu,(_,rel)=>`from '${new URL(rel,url).href}'`);
  const mutants=[
    ["assert.equal(outside,0,'no colored ink outside independent clip');","",4],
    ["assert.equal(peer,0,'no colored ink in peer clip');","",5],
    ["assert.ok(row.glyphWidths[i]<=widths[i]+1,'actual font bounds fit ellipse band');","",7],
    ["assert.ok(close(row.layout.lineWidths[i],widths[i]),'independent ellipse chord');","",8],
    ["assert.equal(row.unchanged,true,'stored geometry/style/text unchanged');","",10],
    ["assert.equal(byLabel.get('mixed-first').pixelSha,byLabel.get('mixed-reversed').pixelSha,'region order independent actual pixels');","",13],
    ["assert.equal(byLabel.get('portrait-first').pixelSha,byLabel.get('portrait-revisited').pixelSha,'interleaved page revisit actual pixels');","",12],
    ["assert.equal(row.ink.n,0,'suppressed region has no colored ink');","",14]
  ];
  let killed=0;
  for(const [old,replacement,index] of mutants){
    assert.equal(source.split(old).length,2,'exact mutation target');
    const changed=source.replace(old,replacement);assert.notEqual(changed,source);
    const variants=new Set();
    for(const crlf of [false,true]){
      const bytes=Buffer.from(crlf?changed.replaceAll('\n','\r\n'):changed).toString('base64');
      assert.ok(!variants.has(bytes));variants.add(bytes);
      const m=await import('data:text/javascript;base64,'+bytes);
      const r=syntheticReceipt();controls[index][1](r);
      assert.throws(()=>validateMultiPageReceipt(r));
      assert.doesNotThrow(()=>m.validateMultiPageReceipt(r));killed++;
    }
    assert.equal(variants.size,2);
  }
  assert.equal(killed,16);
});


test('versioned native receipt replays exact measured pixels without claiming a new live browser run',()=>{
  const evidence=JSON.parse(readFileSync(new URL('../verification/balloon-contour/multi-page-native-receipt.json',import.meta.url),'utf8'));
  assert.equal(evidence.native.exit,0);
  assert.equal(createHash('sha256').update(JSON.stringify(evidence.native.result)).digest('hex'),evidence.native.rawReceiptSha256);
  assert.deepEqual(validateMultiPageReceipt(evidence.native.result.receipt),evidence.native.result.counts);
  assert.deepEqual(evidence.native.result.counts,{pages:5,visits:7,expanded:8,visible:18,suppressed:1});
});

// Literal transport oracle: the expected JSON is independent of chunking.
const readerUrl=new URL('../verification/balloon-contour/multi-page-receipt-reader.mjs',import.meta.url);
const {readReceipt}=await import(readerUrl);
const transportText='TÊN Ắ 😀';
const transportBytes=Buffer.from(JSON.stringify({text:transportText}));
async function transportCases(reader,maxBytes=131072){
  const read=chunks=>maxBytes===131072?reader(chunks):reader(chunks,maxBytes);
  let accepted=0;
  for(let i=0;i<=transportBytes.length;i++){
    assert.deepEqual(await read([transportBytes.subarray(0,i),transportBytes.subarray(i)]),
      {status:204,receipt:{text:transportText}});
    accepted++;
  }
  assert.deepEqual(await read([...transportBytes].map(b=>Buffer.from([b]))),
    {status:204,receipt:{text:transportText}});
  // Byte-exact boundary; multibyte payload defeats character-count bounds.
  const payload='\u00ca'.repeat(maxBytes/2-1);
  const boundary=Buffer.from('"'+payload+'"');
  assert.equal(boundary.length,maxBytes);
  assert.deepEqual(await read([boundary]),{status:204,receipt:payload});
  assert.deepEqual(await read([boundary,Buffer.from(' ')]),{status:413});
  assert.deepEqual(await read([Buffer.from([0x22,0xc3,0x22])]),{status:404});
  assert.deepEqual(await read([Buffer.from('{')]),{status:404});
  return accepted;
}
test('receipt decoding preserves literal multibyte text at every split and keeps byte/failure guards',async()=>{
  assert.equal(await transportCases(readReceipt),transportBytes.length+1);
  assert.equal(await transportCases(readReceipt,65536),transportBytes.length+1);
});
test('partial receipt uses shared strict byte reader, old decoder corrupts Vietnamese split text',async()=>{
  const expected={text:'C\u1eadu v\u1eabn \u1edf \u0111\u1ea5y ch\u1ee9?'};
  const bytes=Buffer.from(JSON.stringify(expected));
  assert.equal(bytes.length,40);
  let corrupt=0;
  for(let i=0;i<=bytes.length;i++){
    const chunks=[bytes.subarray(0,i),bytes.subarray(i)];
    // Frozen former receiver behavior: valid JSON can silently carry bad text.
    let old='';for(const chunk of chunks)old+=chunk;
    if(JSON.parse(old).text!==expected.text)corrupt++;
    assert.deepEqual(await readReceipt(chunks,65536),{status:204,receipt:expected});
  }
  assert.equal(corrupt,11);
  const source=readFileSync(new URL('../verification/balloon-contour/partial-page-browser.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
  assert.equal(source.split('import { readReceipt } from "./multi-page-receipt-reader.mjs";').length,2);
  assert.equal(source.split('const parsed=await readReceipt(req,65536);').length,2);
  assert.equal(source.split('if(parsed.status!==204)return res.writeHead(parsed.status).end();').length,2);
  assert.equal(source.split('delivered=true;resolveReceipt(parsed.receipt);return res.writeHead(204).end();').length,2);
});
test('receipt reader mutations are nonvacuous and killed in LF and CRLF',async()=>{
  const source=readFileSync(readerUrl,'utf8').replaceAll('\r\n','\n');
  const mutants=[
    ["new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Buffer.concat(buffers,size))","buffers.map(b=>b.toString()).join('')"],
    ["fatal:true","fatal:false"],
    ["if(size>maxBytes)","if(size>maxBytes+1)"],
    ["if(size>maxBytes)","if(buffers.map(b=>b.toString()).join('').length+chunk.toString().length>maxBytes)"]
  ];
  for(const [old,replacement] of mutants){
    assert.equal(source.split(old).length,2,'exact mutation target');
    const changed=source.replace(old,replacement);
    assert.notEqual(changed,source);
    for(const crlf of [false,true]){
      const mutant=await import('data:text/javascript;base64,'+Buffer.from(crlf?changed.replaceAll('\n','\r\n'):changed).toString('base64'));
      await assert.rejects(transportCases(mutant.readReceipt));
      await assert.rejects(transportCases(mutant.readReceipt,65536));
    }
  }
});

// The #81 frozen labels and receipt remain historical. The current overlay
// intentionally changes only the independently derived local-blocker frame.
test("partial multi-page expectations change exactly one historical label",async()=>{
  const {pages:current}=await import('../verification/balloon-contour/multi-page-partial-fixtures.mjs');
  const expected=structuredClone(pages);
  const changed=expected[2].expected.find(r=>r.id==='b');
  changed.frame=[187,263,70,133];changed.expanded=true;
  assert.deepEqual(current,expected);
  const historical=JSON.parse(readFileSync(new URL('../verification/balloon-contour/multi-page-native-receipt.json',import.meta.url),'utf8'));
  assert.throws(()=>validateMultiPageReceipt(historical.native.result.receipt,current),/independent expansion label/);
  assert.equal(validateMultiPageReceipt(historical.native.result.receipt).expanded,8);
});

// Replay the new native receipt as evidence, not a claim of another live run.
test("historical initial partial-area receipt preserves native observations and scoped labels",async()=>{
  const {pages:current}=await import('../verification/balloon-contour/multi-page-partial-fixtures.mjs');
  const evidence=JSON.parse(readFileSync(new URL('../verification/balloon-contour/partial-area-native-receipt.json',import.meta.url),'utf8'));
  for(const lane of [evidence.partial,evidence.multi]){
    assert.equal(lane.exit,0);
    assert.equal(createHash('sha256').update(JSON.stringify(lane.result)).digest('hex'),lane.rawReceiptSha256);
  }
  assert.deepEqual(evidence.partial.result.output.map(r=>[r.name,r.baseline,r.size]),[
    ['partial-side',8,17],['partial-top',11,23],['center-blocked',8,8],['manual-size',8,8],['unknown-fixed',8,8]
  ]);
  assert.deepEqual(validateMultiPageReceipt(evidence.multi.result.receipt,current),
    {pages:5,visits:7,expanded:9,visible:18,suppressed:1});
  assert.throws(()=>validateMultiPageReceipt(evidence.multi.result.receipt),/independent expansion label/);
});

// Current signed correction receipt: old v1 stays historical, including
// its original render source identity. Actual new native geometry has both
// oversized peers in both orders, and ordinary partial improvement persists.
test("scaled-reservation correction native receipt remains separate and replayable",async()=>{
  const {pages:current}=await import('../verification/balloon-contour/multi-page-partial-fixtures.mjs');
  const evidence=JSON.parse(readFileSync(new URL('../verification/balloon-contour/partial-area-native-receipt-v2.json',import.meta.url),'utf8'));
  assert.equal(evidence.schema,2);
  for(const lane of [evidence.partial,evidence.multi]){
    assert.equal(lane.exit,0);
    assert.equal(createHash('sha256').update(JSON.stringify(lane.result)).digest('hex'),lane.rawReceiptSha256);
  }
  assert.deepEqual(evidence.partial.result.output.map(r=>[r.name,r.baseline,r.size]),[
    ['partial-side',8,17],['partial-top',11,23],['partial-vietnamese',7,18],['center-blocked',8,8],['manual-size',8,8],['unknown-fixed',8,8]
  ]);
  const vietnamese=evidence.partial.result.output.find(row=>row.name==='partial-vietnamese');
  assert.equal(vietnamese.fontFamily,'Arial, sans-serif');
  assert.equal(vietnamese.translation.join(' '),'Cậu vẫn ở đấy chứ? Tớ sẽ đợi ở cửa dưới!');
  assert.deepEqual(vietnamese.dom.map(row=>row.font),[18,9]);
  const oversized=evidence.partial.result.oversized;
  assert.deepEqual(oversized.map(r=>r.order),[['oversized-a','oversized-b'],['oversized-b','oversized-a']]);
  for(const row of oversized){
    assert.deepEqual(row.frames,[null,null]);assert.deepEqual(row.sizes,[7,7]);
    assert.ok(row.ink.every(n=>n>0));
  }
  assert.deepEqual(oversized[0].ink,oversized[1].ink);
  assert.deepEqual(validateMultiPageReceipt(evidence.multi.result.receipt,current),
    {pages:5,visits:7,expanded:9,visible:18,suppressed:1});
});


// Exact newer source identity, native observations remain identical to v2;
// replay is not another browser run.
test("exact placed bounds correction native receipt remains separate",async()=>{
  const {pages:current}=await import('../verification/balloon-contour/multi-page-partial-fixtures.mjs');
  const v2=JSON.parse(readFileSync(new URL('../verification/balloon-contour/partial-area-native-receipt-v2.json',import.meta.url),'utf8'));
  const v3=JSON.parse(readFileSync(new URL('../verification/balloon-contour/partial-area-native-receipt-v3.json',import.meta.url),'utf8'));
  assert.equal(v3.schema,3);
  assert.notEqual(v3.sourceBlobs['src/render.js'],v2.sourceBlobs['src/render.js']);
  for(const key of ['partial','multi']){
    assert.equal(v3[key].exit,0);
    assert.equal(createHash('sha256').update(JSON.stringify(v3[key].result)).digest('hex'),v3[key].rawReceiptSha256);
    assert.deepEqual(v3[key].result,v2[key].result);
  }
  assert.deepEqual(validateMultiPageReceipt(v3.multi.result.receipt,current),
    {pages:5,visits:7,expanded:9,visible:18,suppressed:1});
});


test("transport follow-up native result digests bind historical v3 without duplicating it",()=>{
  const v4=JSON.parse(readFileSync(new URL('../verification/balloon-contour/partial-area-native-receipt-v4.json',import.meta.url),'utf8'));
  const prior=readFileSync(new URL('../verification/balloon-contour/partial-area-native-receipt-v3.json',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const v3=JSON.parse(prior);
  assert.equal(v4.schema,4);
  assert.equal(v4.previous.path,'verification/balloon-contour/partial-area-native-receipt-v3.json');
  assert.equal(v4.previous.sha256,createHash('sha256').update(prior).digest('hex'));
  assert.notEqual(v4.sourceBlobs['verification/balloon-contour/partial-page-browser.mjs'],v3.sourceBlobs['verification/balloon-contour/partial-page-browser.mjs']);
  assert.match(v4.sourceBlobs['verification/balloon-contour/multi-page-receipt-reader.mjs'],/^[a-f0-9]{40}$/);
  for(const [path,blob] of Object.entries(v3.sourceBlobs)){
    if(path!=='verification/balloon-contour/partial-page-browser.mjs')assert.equal(v4.sourceBlobs[path],blob);
  }
  for(const key of ['partial','multi']){
    assert.equal(v4.lanes[key].exit,0);
    assert.equal(v4.lanes[key].resultSha256,createHash('sha256').update(JSON.stringify(v3[key].result)).digest('hex'));
  }
});


test("compound-name native receipt preserves exact text, improvements and prior negative controls",()=>{
  const r=JSON.parse(readFileSync(new URL('../verification/balloon-contour/compound-name-native-receipt.json',import.meta.url),'utf8'));
  const prior=JSON.parse(readFileSync(new URL('../verification/balloon-contour/partial-area-native-receipt-v4.json',import.meta.url),'utf8'));
  assert.equal(r.base,'ae5cac110a3a62849d817e43457fb2599c64b69d');
  assert.notEqual(r.baselineRegionsBlob,r.sourceBlobs['src/regions.js']);
  for(const lane of ['baseline','candidate']){
    assert.equal(r.lanes[lane].exit,0);
    assert.equal(r.lanes[lane].resultSha256,createHash('sha256').update(JSON.stringify(r.lanes[lane].result)).digest('hex'));
  }
  for(const lane of ['partial','multi']){
    assert.equal(r.lanes[lane].exit,0);
    assert.equal(r.lanes[lane].resultSha256,prior.lanes[lane].resultSha256);
  }
  const a=r.lanes.baseline.result.output,b=r.lanes.candidate.result.output;
  assert.deepEqual(a.map(x=>x.size),[12,13,12,24,23,11]);
  assert.deepEqual(b.map(x=>x.size),[20,23,20,24,23,11]);
  const literal=['Miyakonojou-san','MIYAKONO-JOU-SAN.','Miyakonojou\u2010san.'];
  for(let i=0;i<3;i++){
    assert.equal(a[i].translation.join(''),literal[i]);
    assert.equal(b[i].translation[0].at(-1),'-');
    assert.equal(b[i].translation[0].slice(0,-1)+b[i].translation.slice(1).join(''),literal[i]);
    assert.deepEqual(b[i].frame,a[i].frame);
    assert.deepEqual(b[i].dom.map(x=>x.font),[b[i].size,b[i].size/2]);
    assert.ok(b[i].ink>a[i].ink);
  }
  assert.deepEqual(b.slice(3),a.slice(3));
  assert.deepEqual(r.lanes.candidate.result.oversized,r.lanes.baseline.result.oversized);
});
