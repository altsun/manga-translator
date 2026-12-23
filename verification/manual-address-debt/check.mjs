import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inferManualAddressRoles } from '../../src/manual-address.js';
import { observe } from '../manual-pronoun-edit/evaluate.mjs';

const read = path => readFileSync(new URL(path, import.meta.url),'utf8').replaceAll('\r\n','\n');
const data = read('./labels.json');
assert.equal(createHash('sha256').update(data).digest('hex'),
  'ae979f492c3d8573722b520f47f7090b644a8de8b0f48a19ae38c906baebd94e');
const rows=JSON.parse(data);
assert.equal(rows.length,17);
const before=process.argv.includes('--before');
const terms=['ngươi','mày'];
const forms=[s=>s,s=>s.normalize('NFD')];
const role=(state,term)=>state==='match'?{status:'explicit',term}:
  {status:state==='unknown'?'unverified':'omitted'};

let roles=0,traces=0,listenerWarnings=0,uncertainties=0,selfWarnings=0;
for(const [id,source,template,self,label,prior] of rows)
  for (const term of terms) for(const form of forms) {
    const edit=form(template.replace('R',term)), normalizedSource=form(source);
    const state=before?prior:label;
    assert.deepEqual(inferManualAddressRoles({source:normalizedSource,text:edit}),{
      self:self ? {status:'explicit',term:self} : {status:'omitted'},
      listener:role(state,term),
    },id+'/'+term);
    roles++;
    for(const [chapter,active] of [[10,true],[5,false]])
      for(const seed of ['canonical','opposed']){
        const expected=active?[
          ...(self&&self!=='ta'?['S']:[]),
          ...(state==='unknown'?['UL']:state==='match'&&term!=='ngươi'?['L']:[]),
        ].sort():[];
        assert.deepEqual(observe({id,source:normalizedSource,edit,pair:'class',chapter,expected},{seed}).actual,
          expected,id+'/'+term+'/'+chapter+'/'+seed);
        traces++;
        if (expected.includes('L')) listenerWarnings++;
        if (expected.includes('UL')) uncertainties++;
        if (expected.includes('S')) selfWarnings++;
      }
  }
assert.deepEqual([roles,traces,listenerWarnings,uncertainties,selfWarnings],
  before?[68,272,0,112,8]:[68,272,20,72,8]);

const original=read('../../src/manual-address.js');
const mutants=[
  ['drop-verified-recipient','r02','directDebt && isDirectDebtListener(tokens, index)','false'],
  ['trust-possessive-source','possessive-source','DIRECT_DEBT_SOURCE.test(hint)',
    '(DIRECT_DEBT_SOURCE.test(hint) || possessiveListener.test(hint))'],
  ['borrow-remote-clause','misaligned-source','aligned && !sourceQuoteState.incomplete && DIRECT_DEBT_SOURCE.test(hint)',
    String.raw`!sourceQuoteState.incomplete && /\bi\s+owe\s+you\b/i.test(hint)`],
  ['accept-debt-noun-as-verb','compound-noun','FIRST.has(tokens[index - 2]) && isClauseHead(tokens, index - 2) &&',''],
  ['ignore-target-remainder','unconsumed-target','DIRECT_DEBT_COMPLEMENTS.has(tokens.slice(index + 1).join(" "))','true'],
];
if (!before) for(const eol of ['\n','\r\n']) for(const [name,id,from,to] of mutants) {
  const input=original.replaceAll('\n',eol);
  const parts=input.split(from);
  assert.equal(parts.length,2,name+' must mutate one site');
  const [,source,template,,state]=rows.find(row=>row[0]===id);
  const term='ngươi', args={source,text:template.replace('R',term)};
  const expected=role(state,term);
  assert.deepEqual(inferManualAddressRoles(args).listener,expected,name+' witness');
  const mutatedSource=parts.join(to);
  assert.notEqual(mutatedSource,input,name+' mutation must change source');
  assert(mutatedSource.includes(eol),name+' must keep its selected line ending');
  assert.equal(eol==='\r\n' ? /(?<!\r)\n/u.test(mutatedSource) : /\r/u.test(mutatedSource),false,
    name+' mutant must not contain a mixed newline format');
  const mutated=await import('data:text/javascript;base64,'+Buffer.from(mutatedSource).toString('base64'));
  assert.notDeepEqual(mutated.inferManualAddressRoles(args).listener,expected,name+' survived');
}
console.log(JSON.stringify({before,roles,traces,listenerWarnings,uncertainties,selfWarnings,
  mutants:before?'not run on known-bad baseline':'5/5 semantic mutants on each newline style'}));
