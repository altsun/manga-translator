import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const options=process.argv.slice(2);
const dir=options.find(x=>x!=='--summary') ?? '.';
assert(options.filter(x=>x!=='--summary').length<=1,'usage: node review.mjs [--summary] [PATH_TO_CHECKOUT]');
const raw=readFileSync(new URL('./labels.psv',import.meta.url),'utf8').replace(/\r\n/gu,'\n');
assert.equal(createHash('sha256').update(raw).digest('hex'), '15894f3aa1f4c54052cf689f7c31068ee2c3a373e42a7543532bfb5fe63f901c');
const rows=raw.trim().split('\n').filter(r=>!r.startsWith('#')).map(s=>s.split('|'));
assert.equal(rows.length,24);
const {inferManualAddressRoles}=await import(pathToFileURL(resolve(dir,'src/manual-address.js')));
const {observe}=await import(pathToFileURL(resolve(dir,'verification/manual-pronoun-edit/evaluate.mjs')));
const reflexiveRaw=readFileSync(new URL('./reflexive-followup.psv',import.meta.url),'utf8').replace(/\r\n/gu,'\n');
assert.equal(createHash('sha256').update(reflexiveRaw).digest('hex'), '7744506ccfff17ca781826877765b36c5054bacf6382d5eee7276c5e889deba0');
const reflexiveRows=reflexiveRaw.trim().split('\n').filter(r=>!r.startsWith('#')).map(s=>s.split('|'));
assert.equal(reflexiveRows.length,3);
const results=[];
for(const [id,tier,source,edit,expected,why] of rows){
  const {listener}=inferManualAddressRoles({source,text:edit});
  const fixture={id,pair:'class',chapter:1,source,edit,expected:expected==='-'?[]:['L']};
  const states=['canonical','opposed'].map(seed=>observe(fixture,{seed}).actual);
  assert.deepEqual(states[0],states[1],id+': unstable after stale seed swap');
  const listenerWarned=states[0].includes('L');
  const passed=expected==='-'?
    listener.status!=='explicit'&&!listenerWarned:
    listener.status==='explicit'&&listener.term===expected&&listenerWarned;
  results.push({id,tier,source,edit,expected,listener,warningSet:states[0],passed,why});
}
const summarize=r=>({all:r.length,pass:r.filter(x=>x.passed).length,miss:r.filter(x=>!x.passed).map(x=>x.id)});
const required=summarize(results.filter(r=>r.tier==='required'));
const exploratory=summarize(results.filter(r=>r.tier==='exploratory'));
const reflexive=reflexiveRows.map(([id,source,edit,expected])=>{
  const {self}=inferManualAddressRoles({source,text:edit});
  const fixture={id,pair:'class',chapter:1,source,edit,expected:[]};
  const observed=['canonical','opposed'].map(seed=>observe(fixture,{seed}).actual);
  assert.deepEqual(observed[0],observed[1],id+': unstable after stale seed swap');
  const passed=expected==='no concrete self warning'
    ? self.status!=='explicit'&&!observed[0].includes('S')
    : self.status==='explicit'||self.status==='unverified';
  return {id,expected,self,warningSet:observed[0],passed};
});
const reflexiveSummary=summarize(reflexive);
console.log(JSON.stringify(options.includes('--summary')
  ?{required,exploratory,reflexive:reflexiveSummary}
  :{required,exploratory,results,reflexive,reflexiveSummary},null,2));
if(required.pass!==required.all||reflexiveSummary.pass!==reflexiveSummary.all) process.exitCode=1;
