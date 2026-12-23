import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inferManualAddressRoles } from '../../src/manual-address.js';
import { observe } from '../manual-pronoun-edit/evaluate.mjs';

// The labels here are attached to sentence constructions, not inferred from
// production code. Match is an attributed Vietnamese listener, omit has no
// direct listener to validate, and unknown is deliberately non-actionable.
const examples = [
  ['simple-close', 'Please close the door.', 'R đóng cửa giúp.', 'match'],
  ['simple-open', 'Please open the gate.', 'R mở cổng nhé.', 'match'],
  ['simple-sit', 'Please sit here.', 'R ngồi đây đi.', 'match'],
  ['polite-prefix', 'Please stand here.', 'Dạ, R đứng đây.', 'match'],
  ['step-aside', 'Please step aside.', 'R né sang một bên.', 'match'],
  ['come', 'Please come over.', 'R đến đây đi.', 'match'],
  ['go', 'Please go outside.', 'R ra ngoài đi.', 'match'],
  ['negated', "Please don't open the gate.", 'R đừng mở cổng.', 'match'],
  ['ellipsis', 'Please close the door.', 'Đóng cửa giúp.', 'omit'],
  ['third-party-title', 'Please close the door, Minh.', 'R Minh đóng cửa.', 'omit'],
  ['reported', 'Please note that Minh closes the door.', 'R đóng cửa.', 'omit'],
  ['non-initial-please', 'The words please close appear in the note.', 'R đóng cửa.', 'omit'],
  ['unsupported-particle', 'Please step down.', 'R né sang một bên.', 'omit'],
  ['quoted-source', 'She wrote “Please close the door”.', 'R đóng cửa.', 'omit'],
  ['quoted-edit', 'Please close the door.', 'Ghi lời nhắn “R đóng cửa”.', 'omit'],
  ['action-disagreement', 'Please close the door.', 'R mở cửa nhé.', 'unknown'],
  ['polarity-disagreement', 'Please do not close the door.', 'R đóng cửa.', 'unknown'],
  ['clause-count-disagreement', 'Please close the door. Minh is waiting.', 'R đóng cửa.', 'unknown'],
  ['other-actor-prefix', 'Please go outside.', 'Để R ra ngoài.', 'unknown'],
  ['unseen-action', 'Please close the door.', 'R hát nhé.', 'unknown'],
  ['unseen-bare-action', 'Please close the door.', 'R hát.', 'unknown'],
  ['declarative-negative', 'Please close the door.', 'R không đóng cửa.', 'unknown'],
  ['declarative-incomplete', 'Please close the door.', 'R chưa đóng cửa.', 'unknown'],
  ['negative-form-disagreement', 'Please do not close the door.', 'R không đóng cửa.', 'unknown'],
  ['identifying-tail', 'Please stand by the door.', 'R đứng bên cửa là mẹ tôi.', 'unknown', 'unverified'],
  ['negative-identifying-tail', 'Please stand by the door.', 'R đứng bên cửa không phải người đó.', 'unknown'],
  ['quoted-identifying-tail', 'Please stand by the door.', 'R đứng cạnh biển “Đây là cửa” nhé.', 'match'],
];
const terms = ['thầy','cậu','bác','anh','em','cô'];
const scopes = [[4,'thầy'],[5,null],[7,'cậu']];
const forms = [text=>text,text=>text.normalize('NFD')];
const fill = (tmpl,term) => tmpl.replace('R',term);
function expectedRole(label, term) {
  return label==='match' ? {status:'explicit',term} : {status:label==='unknown'?'unverified':'omitted'};
}
let parses=0, callbacks=0;
let violations=0, unavailable=0, clear=0;
for (const [id,sourceTemplate,editTemplate,label,selfStatus='omitted'] of examples) {
  for (const term of terms) for (const form of forms) {
    const source=form(sourceTemplate), edit=form(fill(editTemplate,term));
    const role=inferManualAddressRoles({source,text:edit});
    assert.deepEqual(role,{self:{status:selfStatus},listener:expectedRole(label,term)},id+'/'+term);
    parses++;
    for (const [chapter,allowed] of scopes) for (const seed of ['canonical','opposed']) {
      const expected = !allowed ? [] : label==='unknown' ? ['UL'] : label==='match'&&term!==allowed ? ['L'] : [];
      if (allowed && selfStatus==='unverified') expected.push('US');
      const row={id,pair:'class',chapter,source,edit,expected};
      assert.deepEqual(observe(row,{seed}).actual,expected,id+'/'+term+'/'+chapter+'/'+seed);
      callbacks++;
      if(expected.includes('L')) violations++;
      else if(expected.includes('UL')) unavailable++;
      else clear++;
    }
  }
}
assert.equal(parses,324);
assert.equal(callbacks,1944);
assert.deepEqual([violations,unavailable,clear],[360,528,1056]);
assert.deepEqual(inferManualAddressRoles({
  source:'Please go outside.',text:'Mình ra ngoài nhé.',
}), {self:{status:'unverified'},listener:{status:'unverified'}},'ambiguous mình');
assert.deepEqual(inferManualAddressRoles({
  source:'Please close the door.',text:'Tớ đóng cửa nhé.',
}), {self:{status:'explicit',term:'tớ'},listener:{status:'omitted'}},'first person stays self');

const original = readFileSync(new URL('../../src/manual-address.js',import.meta.url),'utf8');
const mutations = [
  ['drop-request-path','simple-close','requestStatus === "explicit"','false'],
  ['borrow-remote-source','clause-count-disagreement','aligned && headAnchored && request.negative','headAnchored && request.negative'],
  ['ignore-polarity','polarity-disagreement','request.negative === negative && ',''],
  ['ignore-predicate','action-disagreement','request.actions.includes(action)','true'],
  ['ignore-prefix','other-actor-prefix','aligned && headAnchored && request.negative','aligned && request.negative'],
  ['use-embedded-please','non-initial-please','/^please','/please'],
  ['trust-leading-action','identifying-tail','supportedTail(action, rawTokens.slice(actionIndex + 1), request.beneficiaryActions)','true'],
  ['erase-negative-evidence','declarative-negative','return "unverified";\n}',
    'return ["không", "chưa"].includes(action) ? null : "unverified";\n}'],
  ['erase-bare-unknown','unseen-bare-action','return "unverified";\n}',
    'return [...REQUEST_ACTIONS.values()].some(group => group.includes(action)) ? "unverified" : null;\n}'],
];
function mutateOnce(raw, from, to, name) {
  // Normalize only the copy used to construct a mutant. The application
  // module used by the positive controls above is imported unchanged.
  const parts = raw.replaceAll("\r\n", "\n").split(from);
  assert.equal(parts.length, 2, name+' must mutate one site');
  return parts.join(to);
}

const originalLf = original.replaceAll("\r\n", "\n");
const multilineAnchor = 'return "unverified";\n}';
for (const [format, eol] of [['LF', '\n'], ['CRLF', '\r\n']]) {
  const raw = originalLf.replaceAll("\n", eol);
  const rawAnchor = multilineAnchor.replaceAll("\n", eol);
  assert.throws(() => mutateOnce(raw.replace(rawAnchor, ''), multilineAnchor, '', format+' missing anchor'),
    /must mutate one site/);
  assert.throws(() => mutateOnce(raw.replace(rawAnchor, rawAnchor + eol + rawAnchor),
    multilineAnchor, '', format+' duplicate anchor'), /must mutate one site/);
  for (const [name,id,from,to] of mutations) {
    const witness = format+'/'+name;
    const [,source,edit,label]=examples.find(row=>row[0]===id);
    const args={source,text:fill(edit,'cậu')};
    const expect=expectedRole(label,'cậu');
    assert.deepEqual(inferManualAddressRoles(args).listener,expect,witness+' control');
    const mutant = mutateOnce(raw, from, to, witness);
    const module=await import('data:text/javascript;base64,'+Buffer.from(mutant).toString('base64'));
    assert.notDeepEqual(module.inferManualAddressRoles(args).listener,expect,witness+' survived');
  }
}
console.log('Imperative scope: 324 finite role cases, 1944 real callback traces, 2 perspective controls, 9/9 source mutants rejected on each of LF and CRLF; both reject missing/duplicate mutation anchors.');
