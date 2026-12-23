import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inferManualAddressRoles } from '../../src/manual-address.js';
import { observe } from '../manual-pronoun-edit/evaluate.mjs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const labelsText = read('./labels.json').replaceAll('\r\n','\n');
const freeze = '867cee780709987389dd4b47231935a446eff64070df661d25849cdb66b299e7';
assert.equal(createHash('sha256').update(labelsText).digest('hex'),freeze,'fixed role labels changed');
const cases=JSON.parse(labelsText);
assert.equal(cases.length,19);
const terms=['cô','thầy','anh','cậu','chị'];
const baseline=process.argv.includes('--before');
const priorMisread = new Set(['went-home','just-called','not-here','ongoing','not-yet','future-secondary']);
const expansion = [s=>s,s=>s.normalize('NFD')];
const expectedRole = (state,term)=>state==='match' ? {status:'explicit',term}
  : {status:state==='unknown' ? 'unverified':'omitted'};
let roles=0, traces=0, locked=0, unknown=0, clear=0;
for (const [id,source,template,label,selfStatus='omitted'] of cases)
  for (const term of terms) for (const form of expansion) {
    const edit=form(template.replace('R',term)), normalizedSource=form(source);
    const state=baseline&&priorMisread.has(id) ? 'match' : label;
    const payload={source:normalizedSource,text:edit};
    assert.deepEqual(inferManualAddressRoles(payload),{
      self:{status:selfStatus},listener:expectedRole(state,term),
    },id+'/'+term);
    roles++;
    for (const [chapter,expectedListener] of [[4,'thầy'],[5,null]])
      for (const seed of ['canonical','opposed']) {
        const expected=!expectedListener ? [] : state==='unknown' ? ['UL'] :
          state==='match'&&term!==expectedListener ? ['L'] : [];
        if (expectedListener&&selfStatus==='unverified') expected.push('US');
        const row={id,source:normalizedSource,edit,pair:'class',chapter,expected};
        assert.deepEqual(observe(row,{seed}).actual,expected,id+'/'+term+'/'+chapter+'/'+seed);
        traces++;
        if (expected.includes('L')) locked++;
        else if (expected.includes('UL')) unknown++;
        else clear++;
      }
  }
assert.deepEqual([roles,traces,locked,unknown,clear],
  baseline?[190,760,240,20,500]:[190,760,144,140,476]);

const rawSource = read('../../src/manual-address.js').replaceAll('\r\n','\n');
const mutants = [
  ['trust-matching-prefix','went-home','supportedTail(action, rawTokens.slice(actionIndex + 1), request.beneficiaryActions)','true'],
  ['ignore-negative-state','not-here','"bên cửa", "trước cổng"','"bên cửa", "bên cửa không còn ở đây", "trước cổng"'],
  ['ignore-just-completed','just-called','"bên cửa", "trước cổng"','"bên cửa", "bên cửa vừa gọi cho minh", "trước cổng"'],
  ['treat-terminal-particles-as-predicates','final-temporal-particle','["đi", "giúp", "đã", "rồi"]','["đi", "giúp", "rồi"]'],
  ['reject-fixed-adverbs','fixed-adverb','before === "vừa" &&','false &&'],
  ['read-quoted-words','quoted-completion','} else if (!stack.length) {\n      result += c;','} else {\n      result += c;'],
  ['call-overt-conflict-omission','went-home','return "unverified";\n}', 'return null;\n}'],
];
function replaceOnce(program,from,to) {
  const parts=program.replaceAll('\r\n','\n').split(from);
  assert.equal(parts.length,2,'mutation anchor count must equal one');
  return parts.join(to);
}
if(!baseline) {
  for (const eol of ['\n','\r\n']) for (const [name,id,from,to] of mutants) {
    const [,source,template,state]=cases.find(row=>row[0]===id);
    const term='cô';
    const args={source,text:template.replace('R',term)};
    const want=expectedRole(state,term);
    assert.deepEqual(inferManualAddressRoles(args).listener,want,name+' witness');
    const changed=replaceOnce(rawSource.replaceAll('\n',eol),from,to);
    const mutant=await import('data:text/javascript;base64,'+Buffer.from(changed).toString('base64'));
    assert.notDeepEqual(mutant.inferManualAddressRoles(args).listener,want,name+' survived');
  }
}
console.log(JSON.stringify({baseline,roles,traces,locked,unknown,clear,
  mutants:baseline ? 'not run on known-bad baseline' : '7/7 semantic mutants rejected under each of LF and CRLF'}));
