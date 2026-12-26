import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {rehearseAssetConfirmation} from '../verification/release-auto-publisher/manual-asset-confirmation.mjs';
const canary='fixture-secret-not-real-123456789';
const keys=['1'.repeat(32),'2'.repeat(32)];
const assets=keys.map((key,i)=>{const b=Buffer.from('literal synthetic asset '+i);return {key,value:b.toString('base64'),
  sha256:createHash('sha256').update(b).digest('hex'),bytes:b.length,contentType:'text/javascript'};});
const ok=result=>({success:true,errors:[],result});
const failure=()=>Object.assign(Error(canary),{stack:canary,headers:{Authorization:canary},stdout:canary,stderr:canary,env:{SECRET:canary}});
const invalid={request:'REQUEST',rejected:'PROVIDER_REJECTED',malformed:'MALFORMED_RESPONSE'};
function response(mode,result) {
  if(mode==='request')throw failure();
  if(mode==='rejected')return {success:false,errors:[{message:canary}],result:null};
  if(mode==='malformed')return {success:true,errors:[{message:canary}],result};
  return ok(result);
}
function fixture({initial=[],initialMode='ok',upload='ok',register='ok',final='ok'}={}) {
  const trace=[];let registered=false;
  const io={kind:'offline-asset-rehearsal',
    async checkMissing(hashes){
      assert.deepEqual(hashes,keys);
      if(!trace.length){trace.push('initial');return response(initialMode,initial);}
      trace.push('final');
      // Independent provider state model: uploaded bytes alone do not mean
      // hashes are registered. Before registration the original missing set
      // still applies. This models the ordering hazard, not live behavior.
      if(!registered)return ok(initial);
      if(final==='nonempty')return ok([keys[0]]);
      if(final==='foreign')return ok(['3'.repeat(32)]);
      if(final==='duplicate')return ok([keys[0],keys[0]]);
      return response(final,[]);
    },
    async upload(payload){
      trace.push('upload');
      assert.deepEqual(payload.map(p=>p.key),initial);
      assert.ok(payload.every(p=>p.base64===true&&p.metadata.contentType==='text/javascript'));
      return response(upload,null);
    },
    async upsertHashes(hashes){
      trace.push('upsert');assert.deepEqual(hashes,keys);
      const r=response(register,null);if(register==='ok')registered=true;return r;
    }
  };
  return {io,trace};
}
test('official order witness: one upload then register then confirm, or no-op upload then confirm',async()=>{
  for(const initial of [[],[keys[0]],keys]){
    const {io,trace}=fixture({initial});
    assert.deepEqual(await rehearseAssetConfirmation(assets,io),{result:'asset-confirmation-rehearsal-only',
      confirmed:2,uploaded:initial.length,publicationApproved:false});
    assert.deepEqual(trace,initial.length?['initial','upload','upsert','final']:['initial','upsert','final']);
    const before=[...trace];assert.equal((await rehearseAssetConfirmation(assets,io)).result,'hold');assert.deepEqual(trace,before);
  }
});
test('independently derived finite asset handshake oracle: failure stops at that phase and no deploy authority',async()=>{
  const baseModes=['ok','request','rejected','malformed'];
  const endModes=[...baseModes,'nonempty','foreign','duplicate'];
  let worlds=0,accepted=0,denied=0,uploads=0;
  for(let mask=0;mask<4;mask++)for(const initialMode of baseModes)for(const upload of baseModes)
    for(const register of baseModes)for(const final of endModes){
      const initial=keys.filter((_,i)=>mask&(1<<i));
      const {io,trace}=fixture({initial,initialMode,upload,register,final});
      const result=await rehearseAssetConfirmation(assets,io);worlds++;
      // Expected transition sequence derived from the official order and
      // first-failure semantics, not from observed implementation output.
      const plan=['initial',...(initial.length?['upload']:[]),'upsert','final'];
      const failures=[initialMode,...(initial.length?[upload]:[]),register,final];
      const idx=failures.findIndex(x=>x!=='ok');
      const expectedTrace=idx===-1?plan:plan.slice(0,idx+1);
      assert.deepEqual(trace,expectedTrace);uploads+=Number(trace.includes('upload'));
      assert.equal(result.publicationApproved,false);
      if(idx===-1){
        assert.equal(result.result,'asset-confirmation-rehearsal-only');assert.equal(result.confirmed,2);accepted++;
      }else{
        const phase={initial:'ASSET_INITIAL_CHECK',upload:'ASSET_UPLOAD',upsert:'ASSET_REGISTER',final:'ASSET_FINAL_CHECK'}[plan[idx]];
        const category=invalid[failures[idx]]??(failures[idx]==='nonempty'?'MISSING_SET_NONEMPTY':'MALFORMED_RESPONSE');
        assert.deepEqual(result,{result:'hold',phase,category,publicationApproved:false});denied++;
      }
      assert.ok(!JSON.stringify(result).includes(canary));
    }
  assert.equal(worlds,1792);assert.equal(accepted,7);assert.equal(denied,1785);assert.ok(uploads>0);
  console.log(JSON.stringify({assetConfirmationWorlds:worlds,accepted,denied,uploadWitnesses:uploads}));
});
test('literal malformed initial/asset/foreign-adapter controls, no mutating calls',async()=>{
  for(const initial of [['3'.repeat(32)],[keys[0],keys[0]]]){
    const {io,trace}=fixture({initial});
    assert.deepEqual(await rehearseAssetConfirmation(assets,io),{result:'hold',phase:'ASSET_INITIAL_CHECK',category:'MALFORMED_RESPONSE',publicationApproved:false});
    assert.deepEqual(trace,['initial']);
  }
  for(const changed of [[{...assets[0],sha256:'0'.repeat(64)},assets[1]],
    [{...assets[0],value:'!'.repeat(assets[0].value.length)},assets[1]],[assets[0],assets[0]]]){
    const {io,trace}=fixture();assert.equal((await rehearseAssetConfirmation(changed,io)).result,'hold');assert.deepEqual(trace,[]);
  }
  const {io,trace}=fixture();io.kind='reviewed-live-pages-transport';assert.equal((await rehearseAssetConfirmation(assets,io)).result,'hold');assert.deepEqual(trace,[]);
});
test('actual asset-order and confirmation mutations nonvacuous on LF/CRLF source',async()=>{
  const url=new URL('../verification/release-auto-publisher/manual-asset-confirmation.mjs',import.meta.url);
  const original=readFileSync(url,'utf8').replaceAll('\r\n','\n');
  const anchored=original.replace(/from '(\.\.?\/[^']+)'/gu,(_,rel)=>`from '${new URL(rel,url).href}'`);
  const controls=[
    {from:"    d.mark('ASSET_REGISTER','REQUEST');\n    envelope(await request(()=>io.upsertHashes(keys.slice())));\n    d.mark('ASSET_FINAL_CHECK','MISSING_SET_NONEMPTY');\n    const final=missing(await request(()=>io.checkMissing(keys.slice())),keys);\n    need(final.length===0,'MISSING_SET_NONEMPTY');",
     to:"    d.mark('ASSET_FINAL_CHECK','MISSING_SET_NONEMPTY');\n    const final=missing(await request(()=>io.checkMissing(keys.slice())),keys);\n    need(final.length===0,'MISSING_SET_NONEMPTY');\n    d.mark('ASSET_REGISTER','REQUEST');\n    envelope(await request(()=>io.upsertHashes(keys.slice())));",case:'ordering'},
    {from:"need(final.length===0,'MISSING_SET_NONEMPTY');",to:"need(true,'MISSING_SET_NONEMPTY');",case:'nonempty'},
    {from:'if(absent.length){',to:'if(true){',case:'noop'},
    {from:"need(io?.kind==='offline-asset-rehearsal'&&!seen.has(io),'IDENTITY');",to:"need(io?.kind==='offline-asset-rehearsal','IDENTITY');",case:'retry'},
    {from:"createHash('sha256').update(bytes).digest('hex')===a.sha256",to:'true',case:'asset'},
    {from:'key(k)&&keys.includes(k)',to:'key(k)',case:'foreign'}
  ];
  let executions=0;
  for(const c of controls){
    assert.equal(anchored.split(c.from).length,2,'exact mutation anchor');
    const changed=anchored.replace(c.from,c.to);assert.notEqual(changed,anchored);
    const distinct=new Set();
    for(const crlf of [false,true]){
      const code=crlf?changed.replaceAll('\n','\r\n'):changed;
      const bytes=Buffer.from(code).toString('base64');assert.ok(!distinct.has(bytes));distinct.add(bytes);
      const mutant=await import('data:text/javascript;base64,'+bytes);
      const f=fixture(c.case==='ordering'?{initial:[keys[0]]}:c.case==='nonempty'?{final:'nonempty'}:c.case==='foreign'?{initial:['3'.repeat(32)]}:{});
      const changedAssets=c.case==='asset'?[{...assets[0],sha256:'0'.repeat(64)},assets[1]]:assets;
      if(c.case==='foreign'){
        // A foreign key, if wrongly admitted, reaches the upload call; the
        // independent fixture refuses its payload but the call itself is the witness.
        await mutant.rehearseAssetConfirmation(changedAssets,f.io);assert.ok(f.trace.includes('upload'));
      }else if(c.case==='retry'){
        await mutant.rehearseAssetConfirmation(changedAssets,f.io);
        await mutant.rehearseAssetConfirmation(changedAssets,f.io);
        assert.equal(f.trace.filter(x=>x==='upsert').length,2);
      }else{
        const result=await mutant.rehearseAssetConfirmation(changedAssets,f.io);
        if(c.case==='ordering'){assert.equal(result.result,'hold');assert.deepEqual(f.trace,['initial','upload','final']);}
        else if(c.case==='noop')assert.ok(f.trace.includes('upload'));
        else assert.equal(result.result,'asset-confirmation-rehearsal-only');
      }
      executions++;
    }
    assert.equal(distinct.size,2);
  }
  assert.equal(executions,12);
});
