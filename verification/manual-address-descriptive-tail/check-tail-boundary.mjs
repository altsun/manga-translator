import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inferManualAddressRoles } from '../../src/manual-address.js';
import { observe } from '../manual-pronoun-edit/evaluate.mjs';

const read = name => readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r\n','\n');
const fixed = read('./tail-boundary-labels.json');
assert.equal(createHash('sha256').update(fixed).digest('hex'),
  'd7f5857ecb579492b4c0409eba099dbd415c87af158755f4726a22c1eee28dd5');
const cases=JSON.parse(fixed);
assert.equal(cases.length,13);
const before=process.argv.includes('--before');
const terms=['cô','thầy','anh','cậu','chị'];
const forms=[word=>word,word=>word.normalize('NFD')];
const expectedRole=(state,term)=>state==='match'?{status:'explicit',term}:
  {status:state==='unknown'?'unverified':'omitted'};

let roles=0,traces=0,locked=0,unknown=0,clear=0;
for (const [id,source,template,label,prior] of cases)
  for (const term of terms) for (const form of forms) {
    const normalizedSource=form(source), edit=form(template.replace('R',term));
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
        if (expected.includes('L')) locked++;
        else if (expected.includes('UL')) unknown++;
        else clear++;
      }
  }
assert.deepEqual([roles,traces,locked,unknown,clear],before?[130,520,160,40,320]:[130,520,80,140,300]);

const source=read('../../src/manual-address.js');
const mutants=[
  ['trust-first-action','recent-event','supportedTail(action, rawTokens.slice(actionIndex + 1), request.beneficiaryActions)','true'],
  ['admit-unbounded-object-remainder','unseen-opening-action','["cửa", "cửa sổ", "cổng", "hộp", "hộp ra"]',
    '["cửa", "cửa sổ", "cửa về nhà", "cổng", "hộp", "hộp ra"]'],
  ['forget-window-complement','supported-window','["cửa", "cửa sổ", "cổng", "hộp", "hộp ra"]',
    '["cửa", "cổng", "hộp", "hộp ra"]'],
  ['drop-supported-wait-instruction','bounded-wait-complement','return action === "đứng" &&','return action === "ngồi" &&'],
];
if (!before) for(const eol of ['\n','\r\n']) for(const [name,id,from,to] of mutants) {
  const raw=source.replaceAll('\n',eol), parts=raw.replaceAll('\r\n','\n').split(from);
  assert.equal(parts.length,2,name+' must mutate a single site');
  const [,src,template,label]=cases.find(row=>row[0]===id);
  const term='cô', args={source:src,text:template.replace('R',term)};
  const expected=expectedRole(label,term);
  assert.deepEqual(inferManualAddressRoles(args).listener,expected,name+' known-answer witness');
  const mutant=await import('data:text/javascript;base64,'+Buffer.from(parts.join(to)).toString('base64'));
  assert.notDeepEqual(mutant.inferManualAddressRoles(args).listener,expected,name+' survived');
}
console.log(JSON.stringify({before,roles,traces,locked,unknown,clear,
  mutants:before?'not run on known-bad head':'4/4 semantic mutants rejected under each of LF and CRLF'}));
