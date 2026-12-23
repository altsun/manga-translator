import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inferManualAddressRoles } from '../../src/manual-address.js';
import { observe } from '../manual-pronoun-edit/evaluate.mjs';

const read = name => readFileSync(new URL(name, import.meta.url),'utf8').replaceAll('\r\n','\n');
const fixed = read('./scope-labels.json');
assert.equal(createHash('sha256').update(fixed).digest('hex'),
  '499ebe13cccb4ba0eaab16014709b6f1d865837d9381959eda5adfc978b156c2');
const cases=JSON.parse(fixed);
assert.equal(cases.length,17);
const terms=['cô','thầy','anh','cậu','chị'];
const forms=[word=>word,word=>word.normalize('NFD')];
const before=process.argv.includes('--before');
const expectedRole=(state,term)=>state==='match'?{status:'explicit',term}:
  {status:state==='unknown'?'unverified':'omitted'};

let roles=0,traces=0,locked=0,unknown=0,clear=0;
for(const [id,source,template,label,prior] of cases)
  for(const term of terms) for(const form of forms) {
    const edit=form(template.replace('R',term)), normalizedSource=form(source);
    const state=before?prior:label;
    assert.deepEqual(inferManualAddressRoles({source:normalizedSource,text:edit}),{
      self:{status:'omitted'},listener:expectedRole(state,term),
    },id+'/'+term);
    roles++;
    for (const [chapter,allowed] of [[4,'thầy'],[5,null]])
      for (const seed of ['canonical','opposed']) {
        const expected=!allowed?[]:state==='unknown'?['UL']:state==='match'&&term!==allowed?['L']:[];
        assert.deepEqual(observe({id,source:normalizedSource,edit,pair:'class',chapter,expected},{seed}).actual,
          expected,id+'/'+term+'/'+chapter+'/'+seed);
        traces++;
        if(expected.includes('L')) locked++;
        else if(expected.includes('UL')) unknown++;
        else clear++;
      }
  }
assert.deepEqual([roles,traces,locked,unknown,clear],before?[170,680,96,200,384]:[170,680,112,180,388]);

const source = read('../../src/manual-address.js');
const mutations = [
  ['treat-relative-as-main-predicate','waiting-beneficiary','if (relative[0] === "cho"','if (false && relative[0] === "cho"'],
  ['trust-uncorroborated-relative','source-lacks-beneficiary','beneficiaryActions?.includes(relative[3]) && ',''],
  ['drop-attached-beneficiary-marker','target-lacks-benefactive-marker','relative[0] === "cho" && ',''],
  ['ignore-adverb-boundary','modal-hospital','const final = tail.at(-1), before = tail.at(-2);',
    'if (tail.some((word,i) => word === "vừa" && tail[i+1] === "phải" && supportedCore(action, tail.slice(0,i)))) return true; const final = tail.at(-1), before = tail.at(-2);'],
  ['treat-terminal-adverb-as-modal','terminal-degree','before === "vừa" &&','false &&'],
];
if(!before) {
  for (const eol of ['\n','\r\n']) for (const [name,id,from,to] of mutations) {
    const raw=source.replaceAll('\n',eol);
    const parts=raw.replaceAll('\r\n','\n').split(from);
    assert.equal(parts.length,2,name+' must mutate a single site');
    const [,src,template,label]=cases.find(row=>row[0]===id);
    const args={source:src,text:template.replace('R','cô')};
    const expected=expectedRole(label,'cô');
    assert.deepEqual(inferManualAddressRoles(args).listener,expected,name+' positive witness');
    const mutant=await import('data:text/javascript;base64,'+Buffer.from(parts.join(to)).toString('base64'));
    assert.notDeepEqual(mutant.inferManualAddressRoles(args).listener,expected,name+' survived');
  }
}
console.log(JSON.stringify({before,roles,traces,locked,unknown,clear,
  mutants:before?'not run on known-bad head':'5/5 semantic mutants rejected under each of LF and CRLF'}));
