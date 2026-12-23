import assert from 'node:assert/strict';
import { validateRegionTranslation } from '../../src/translation-profile.js';
import { loadCorpus, metrics, score, universe, violations, uncertain } from './oracle.mjs';
import { observe, report } from './evaluate.mjs';

const rows=loadCorpus();
const byId=id=>rows.find(r=>r.id===id);
const baseline = process.argv.includes('--baseline');
const strict = process.argv.includes('--strict');
assert(!(baseline&&strict));
const records=report(rows).records;

// Independent arithmetic oracle: bit-mask cell transitions are factored by
// label. There are 5 bits in both gold/prediction, 1,024 reachable input pairs.
const masks = 1 << universe.length;
let states=0, separationWitnesses=0, undefinedWitnesses=0;
function unpack(mask){
  return universe.filter((_,i)=>(mask>>>i)&1);
}
for(let e=0;e<masks;e++) for(let a=0;a<masks;a++) {
  const row={gold:unpack(e),actual:unpack(a)};
  for(const projection of [universe,violations,uncertain]){
    const allowed = universe.reduce((m,k,i)=>m|(projection.includes(k)?(1<<i):0),0);
    const ge=e&allowed, ac=a&allowed;
    const pop=n=>{let c=0;for(;n;n&=n-1)c++;return c;};
    const spec=[pop(ge&ac),pop(ac&~ge),pop(ge&~ac),projection.length-pop(ge|ac)];
    const x=score([row],projection);
    assert.deepEqual([x.tp,x.fp,x.fn,x.tn],spec);
    assert.equal(x.exact,Number(ge===ac));
    assert.equal(x.precision,ac?spec[0]/pop(ac):null);
    assert.equal(x.recall,ge?spec[0]/pop(ge):null);
    assert.equal(x.tp+x.fp+x.fn+x.tn,projection.length);
    states++;
    if(projection===violations && (e&allowed) && (a&allowed)===0 && a!==0){
      assert.equal(x.tp,0,'An abstention can never earn violation credit');
      separationWitnesses++;
    }
    if (x.precision===null || x.recall===null) undefinedWitnesses++;
  }
}
assert.equal(states,3072);
assert(separationWitnesses>0 && undefinedWitnesses>0);

// Real callback exploration for a closed, unambiguous 'gửi' sentence
// family. Independent role terms come from construction, never parsing.
// For a locked chapter, warning bits are: self != expected AND present,
// listener != expected AND present. The rule gap has neither. Two opposing
// seeds represent cached role terms before an edit; they must be irrelevant.
let traces=0;
if (!baseline) {
  const table=[[1,'em','thầy'],[4,'em','thầy'],[5,null,null],[6,'tớ','cậu'],
    [9,'tớ','cậu'],[10,'ta','ngươi'],[12,'ta','ngươi'],[13,null,null]];
  for (const [chapter,selfExpected,listenerExpected] of table)
    for(const self of ['','em','tớ','ta','tao','tôi'])
      for(const listener of ['','thầy','cậu','ngươi','mày'])
        for(const seed of ['canonical','opposed']){
          const text=[self,'gửi',listener,'rồi.'].filter(Boolean).join(' ');
          const expected = [
            ...(listenerExpected&&listener&&listener!==listenerExpected ? ['L'] : []),
            ...(selfExpected&&self&&self!==selfExpected ? ['S'] : []),
          ];
          const fixture={id:`abstract-${chapter}-${self}-${listener}`,pair:'class',
            chapter,source:'I sent you the note.',edit:text,expected};
          assert.deepEqual(observe(fixture,{seed}).actual,expected,fixture.id);
          traces++;
        }
  assert.equal(traces,480);
}

const m=metrics(records);
if (baseline) {
  assert.equal(m.address.tp,0);
  assert.equal(m.address.fp,0);
  assert.equal(m.address.fn,60);
  assert.equal(m.address.region.fn,47);
  assert.equal(m.glossary.tp,7);
  assert.equal(m.allWarningSet.exact,64);
  assert.equal(m.unverified.actualRegions,0);
  console.log('Pre-fix actual callback reproduced 47/47 new corpus address-loss regions (60 missed identities).');
} else {
  const actual=id=>records.find(r=>r.id===id).actual;
  const known=['F01','F02','F03','F04','N01','O01','U01','G02'];
  for (const id of known) assert.deepEqual(actual(id), byId(id).expected, id+' known-answer witness');
  assert.equal(m.glossary.exact,120,'preserve independent glossary behavior');
  assert.equal(m.glossary.tp,7);
  for(const id of rows.filter(r=>r.id.startsWith('N')).map(r=>r.id))
    assert.deepEqual(actual(id),[],id+' inactive/soft/unmatched rules must not diagnose');
  assert(m.address.tp>0 && m.address.fn<60,'candidate must recover concrete address violations');
  assert(m.unverified.actualRegions>0,'candidate must surface separately scoped uncertainty');
  // Existing editorial counterexamples may be fixed; no new mismatch may
  // hide behind an unchanged aggregate score.
  const limitation = {
    F08: { fn:['L'] }, C10: { fn:['L'] }, R08: { fn:['L'] }, P08: { fn:['L'] },
    R02: { fp:['UL'] },
  };
  for(const row of records) {
    assert(row.fn.every(key=>limitation[row.id]?.fn?.includes(key)), row.id+' new FN '+row.fn);
    assert(row.fp.every(key=>limitation[row.id]?.fp?.includes(key)), row.id+' new FP '+row.fp);
  }
  // Concrete mutation counterexamples through the real callback; mutate
  // inputs/outputs at the validator boundary, never gold labels or sources.
  const mutants = [
    ['erase-role-evidence','F04',a=>validateRegionTranslation({...a,region:{...a.region,manual:false,appliedSelfTerm:'',appliedAddressTerm:''}})],
    ['drop-listener-role','F04',a=>validateRegionTranslation(a).filter(w=>w.code!=='locked-address-listener')],
    ['drop-separate-uncertainty','U01',a=>validateRegionTranslation(a).filter(w=>!w.code.startsWith('unverified-address-'))],
    ['count-uncertainty-as-violation','U01',a=>validateRegionTranslation(a).map(w=>({...w,code:w.code.replace(/^unverified-address-/u,'locked-address-')}))],
    ['disable-glossary','G02',a=>validateRegionTranslation(a).filter(w=>w.code!=='locked-glossary')],
  ];
  let killed=0;
  for (const [name,id,validate] of mutants) {
    const row=byId(id);
    assert.deepEqual(observe(row).actual,row.expected,name+' unmutated control');
    assert.notDeepEqual(observe(row,{validate}).actual,row.expected,name+' survived');
    killed++;
  }
  console.log(`${known.length} callback known answers; ${killed}/${mutants.length} callback boundary mutants rejected.`);
  if(strict) assert.equal(m.allWarningSet.exact,120,'editorial mismatches remain in bounded synthetic set');
}
console.log(`${states} scorer/projection states, ${traces} concrete callback lifecycle traces, ${separationWitnesses} false-credit counterexamples.`);
console.log(JSON.stringify(m,null,2));
