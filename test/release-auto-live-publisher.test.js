import {test} from 'node:test';
import assert from 'node:assert/strict';
import {executeOnePublication} from '../verification/release-auto-publisher/live-publisher.mjs';
const sha='a'.repeat(40),beforeSha='b'.repeat(40),digest='c'.repeat(64),beforeDigest='d'.repeat(64),wrong='e'.repeat(64);
const baseline={id:'11111111-1111-1111-1111-111111111111',sha:beforeSha,url:'https://11111111.manga-translator-altsun.pages.dev',status:'success',environment:'production'};
const candidate={id:'22222222-2222-2222-2222-222222222222',sha,url:'https://22222222.manga-translator-altsun.pages.dev',status:'success',environment:'production'};
const good=d=>({servedDigest:d,headersVerified:true});
const args={sourceSha:sha,candidateDigest:digest,baseline:{...baseline},baselineDigest:beforeDigest,initialRows:[{id:baseline.id}]};
function fixture(mode){const calls=[];return {calls,io:{async preflight(){calls.push('pre');return {canonical:mode==='pre-moved'?candidate:baseline,rows:mode==='changed-census'?[]:args.initialRows,candidateAbsent:mode!=='duplicate',uncertainPredecessor:mode==='uncertain'};},async upload(){calls.push('upload');if(mode==='upload-timeout')throw Error('timeout');},async afterUpload(){calls.push('post');if(mode==='unknown-post')throw Error('unknown');return {candidate,canonical:mode==='foreign-canonical'?baseline:candidate,uniqueNewCandidate:mode!=='ambiguous',public:['known-mismatch','rollback-moved','rollback-timeout','restore-mismatch'].includes(mode)?good(wrong):mode==='unknown-content'?null:good(digest),immutable:good(digest)};},async beforeRollback(){calls.push('beforeRollback');return {canonical:mode==='rollback-moved'?baseline:candidate,baseline,immutable:good(beforeDigest)};},async rollback(){calls.push('rollback');if(mode==='rollback-timeout')throw Error('timeout');return {outcome:'confirmed',deploymentId:baseline.id};},async afterRollback(){calls.push('afterRollback');return {canonical:baseline,public:good(mode==='restore-mismatch'?wrong:beforeDigest),immutable:good(beforeDigest)};}}};}
test('actual final transaction literal independent outcome/call oracle',async()=>{
  const rows=[['success','published-verified',['pre','upload','post']],['upload-timeout','upload-unconfirmed-hold',['pre','upload']],['unknown-post','postdeploy-identity-unknown-hold',['pre','upload','post']],['foreign-canonical','postdeploy-identity-unknown-hold',['pre','upload','post']],['ambiguous','postdeploy-identity-unknown-hold',['pre','upload','post']],['unknown-content','postdeploy-content-unknown-hold',['pre','upload','post']],['known-mismatch','rollback-verified',['pre','upload','post','beforeRollback','rollback','afterRollback']],['rollback-moved','rollback-identity-unknown-hold',['pre','upload','post','beforeRollback']],['rollback-timeout','rollback-unconfirmed-hold',['pre','upload','post','beforeRollback','rollback']],['restore-mismatch','rollback-unconfirmed-hold',['pre','upload','post','beforeRollback','rollback','afterRollback']]];
  for(const [mode,expected,steps] of rows){const {calls,io}=fixture(mode);const r=await executeOnePublication(args,io);assert.equal(r.result,expected);assert.deepEqual(calls,steps);await assert.rejects(executeOnePublication(args,io));assert.deepEqual(calls,steps);}
  for(const mode of ['pre-moved','changed-census','duplicate','uncertain']){const {calls,io}=fixture(mode);await assert.rejects(executeOnePublication(args,io));assert.deepEqual(calls,['pre']);}
});
test('512 bounded state combinations: independent upload and rollback authority oracle',async()=>{
  let accepts=0,rolls=0,denies=0;
  for(let mask=0;mask<512;mask++){
    // Independent booleans model only the selected authoritative state, never
    // derive expected decisions from the outcome reported by implementation.
    const b=Array.from({length:9},(_,i)=>Boolean(mask&(1<<i)));
    const [current,rows,absent,reconciled,uploadOk,unique,bytesKnown,byteMismatch,rollbackSafe]=b;
    let uploads=0,rollbacks=0;
    const io={async preflight(){return {canonical:current?baseline:candidate,rows:rows?args.initialRows:[],candidateAbsent:absent,uncertainPredecessor:!reconciled};},async upload(){uploads++;if(!uploadOk)throw Error('unknown');},async afterUpload(){return {candidate,canonical:candidate,uniqueNewCandidate:unique,public:bytesKnown?good(byteMismatch?wrong:digest):null,immutable:good(digest)};},async beforeRollback(){return {canonical:rollbackSafe?candidate:baseline,baseline,immutable:good(beforeDigest)};},async rollback(){rollbacks++;return {outcome:'confirmed',deploymentId:baseline.id};},async afterRollback(){return {canonical:baseline,public:good(beforeDigest),immutable:good(beforeDigest)};}};
    const mayUpload=current&&rows&&absent&&reconciled;
    const mayRollback=mayUpload&&uploadOk&&unique&&bytesKnown&&byteMismatch&&rollbackSafe;
    if(mayUpload){await executeOnePublication(args,io);accepts++;}else{await assert.rejects(executeOnePublication(args,io));denies++;}
    assert.equal(uploads,Number(mayUpload),`upload world ${mask}`);assert.equal(rollbacks,Number(mayRollback),`rollback world ${mask}`);rolls+=rollbacks;
  }
  assert.equal(accepts,32);assert.equal(denies,480);assert.equal(rolls,1);
});
test('concurrent preflights on one adapter consume the attempt exactly once',async()=>{
  const {calls,io}=fixture('success');
  const both=await Promise.allSettled([executeOnePublication(args,io),executeOnePublication(args,io)]);
  assert.equal(both.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(both.filter(r=>r.status==='rejected').length,1);
  assert.equal(calls.filter(x=>x==='upload').length,1);
});
test('actual final transaction mutation controls (six intended guard removals)',async()=>{
  const {readFileSync}=await import('node:fs');
  const moduleUrl=new URL('../verification/release-auto-publisher/live-publisher.mjs',import.meta.url);
  const original=readFileSync(moduleUrl,'utf8');
  const source=original.replace(/from '(\.\.?\/[^']+)'/gu,(_,rel)=>`from '${new URL(rel,moduleUrl).href}'`).replace(/^if\(process\.argv\[1\].*$/mu,'// Mutation transport does not invoke the hosted entrypoint.');
  const mutations=[['pre.candidateAbsent===true','true','duplicate','upload'],['pre.uncertainPredecessor===false','true','uncertain','upload'],['post.uniqueNewCandidate!==true','false','ambiguous','published-verified'],['!sameDeployment(preRollback?.canonical,candidate)','false','rollback-moved','rollback'],['!known(post.public)||!known(post.immutable)','false','unknown-content','rollback'],["need(!runOnce.has(io),'Release attempt already consumed');","need(true,'Release attempt already consumed');",'success','second-upload']];
  for(const [old,replacement,mode,observable] of mutations){
    assert.equal(source.split(old).length,2,`mutation target ${old}`);
    const mutant=await import('data:text/javascript;base64,'+Buffer.from(source.replace(old,replacement)).toString('base64'));
    const {calls,io}=fixture(mode);
    if(observable==='second-upload'){await Promise.all([mutant.executeOnePublication(args,io),mutant.executeOnePublication(args,io)]);assert.equal(calls.filter(x=>x==='upload').length,2);continue;}
    const result=await mutant.executeOnePublication(args,io);
    if(observable==='published-verified')assert.equal(result.result,observable);else assert.ok(calls.includes(observable),`surviving ${old}`);
  }
});
