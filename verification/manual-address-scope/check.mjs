import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inferManualAddressRoles } from '../../src/manual-address.js';
import { validateRegionTranslation } from '../../src/translation-profile.js';

// Oracle labels come from the constructed speech role, not token membership.
// Rows with no reliable referent are explicitly UL, not a proven violation.
const model = [
  ['official-name', 'I met your friend N.', 'Tôi gặp R N.', 'O'],
  ['name-with-irrelevant-you', 'I met N, not you.', 'Tôi gặp R N.', 'O'],
  ['plain-name', 'I met N.', 'Tôi gặp R N.', 'O'],
  ['recipient', 'I met you.', 'Tôi gặp R.', 'R'],
  ['unresolved-possessive', 'I met your friend.', 'Tôi gặp R.', 'U'],
  ['genuine-possessive', 'I need your reply.', 'Tôi cần câu trả lời của R.', 'R'],
  ['embedded-subject', 'I think you should leave.', 'Tôi nghĩ R nên đi.', 'R'],
  ['nested-subject', 'I think N knows you should leave.', 'Tôi nghĩ N biết R nên đi.', 'R'],
  ['lexical-predicate', 'I think you know my friend N.', 'Tôi nghĩ R biết bạn N.', 'R'],
  ['explicit-subordinator', 'I believe that you should wait.', 'Tôi tin rằng R nên đợi.', 'R'],
  ['embedded-name', 'I think N should leave.', 'Tôi nghĩ R N nên đi.', 'O'],
  ['weak-source-evidence', 'I think she should leave.', 'Tôi nghĩ R nên đi.', 'U'],
  ['weak-edit-evidence', 'I think you should leave.', 'Tôi nghĩ R đi.', 'U'],
  ['quote-is-not-spoken', 'I wrote “you should wait”.', 'Tôi viết “R nên đợi”.', 'O'],
  ['remote-you', 'I spoke to you. Nam smiled.', 'Tôi gặp R.', 'U'],
  ['intentional-omission', 'I will wait for you.', 'Tôi sẽ đợi nhé.', 'O'],
];
const names = ['Lan', 'Mai', 'Bình'];
const terms = ['anh', 'bạn', 'cậu', 'chị'];
const encodings = [s => s, s => s.normalize('NFD')];
const fill = (template, term, name) => template.replace(/\b[RN]\b/g, key => ({R:term,N:name}[key]));
const role = (state, term) => state === 'R' ? { status:'explicit', term }
  : state === 'U' ? { status:'unverified' } : { status:'omitted' };
const profile = {characters:[{id:'s',name:'S'},{id:'l',name:'L'}],addressRules:[
  {id:'first',speakerId:'s',listenerId:'l',selfTerm:'tôi',addressTerm:'anh',startChapter:2,endChapter:2,enforcement:'locked'},
]};
const stale = [{appliedSelfTerm:'tao',appliedAddressTerm:'mày'}, {appliedSelfTerm:'tôi',appliedAddressTerm:'anh'}];
const expected = (state, term, chapter) => chapter !== 2 ? [] : state === 'U'
  ? ['unverified-address-listener'] : state === 'R' && term !== 'anh' ? ['locked-address-listener'] : [];
let parses=0, validations=0;
for (const [id, sourceTemplate, textTemplate, state] of model) {
  for (const name of names) for (const term of terms) for (const form of encodings) {
    const source=form(fill(sourceTemplate,term,name)), text=form(fill(textTemplate,term,name));
    const context=[id,name,term].join('/');
    const observed=inferManualAddressRoles({source,text});
    assert.deepEqual(observed,{self:{status:'explicit',term:'tôi'},listener:role(state,term)},context);
    parses++;
    for (const chapterNumber of [1,2,3]) for (const prior of stale) {
      const region={source,text,speakerId:'s',listenerId:'l',manual:true,...prior};
      const warnings=validateRegionTranslation({profile,region,chapterNumber});
      assert.deepEqual(warnings.map(w=>w.code),expected(state,term,chapterNumber),context);
      for (const warning of warnings) assert.deepEqual(warning.scope,{
        speakerId:'s',listenerId:'l',chapterNumber:2,resolvedRuleId:'first',conflictRuleIds:[],
      },context);
      validations++;
    }
  }
}
assert.equal(parses,384);
assert.equal(validations,2304);

// Reflexive "mình" is not necessarily the speaker in reported thought.
const selfControls = [
  ['third-person-reflexive', 'Lan thinks she should leave.', 'Lan nghĩ mình nên đi.', 'U', null],
  ['second-person-reflexive', 'Do you think you should leave?', 'Cậu nghĩ mình nên đi à?', 'U', 'cậu'],
  ['first-person-reflexive', 'I think I should leave.', 'Nghĩ rằng mình nên đi.', 'R', null],
  ['first-person-embedded', 'She says that I should leave.', 'Cô ấy nói rằng mình nên đi.', 'R', null],
];
for (const [id, source, text, self, listener] of selfControls) {
  assert.deepEqual(inferManualAddressRoles({source,text}),{
    self:role(self,'mình'),listener:listener ? role('R',listener) : role('O'),
  },id);
}

const source = readFileSync(new URL('../../src/manual-address.js',import.meta.url),'utf8');
const mutations = [
  ['possessive-as-direct','unresolved-possessive','(aligned && directListenerSource.test(hint))','(aligned && listenerSource.test(hint))'],
  ['name-as-pronoun','name-with-irrelevant-you','sourceNames.has(next) || ',''],
  ['lose-embedded-path','embedded-subject','else if (matrix && (prev === "rằng" || embedded || embeddedListenerSubject.test(hint))) {','else if (false) {'],
  ['guess-on-weak-source','weak-source-evidence','embedded && aligned && embeddedListenerSubject.test(hint)','embedded'],
  ['guess-on-weak-target','weak-edit-evidence','embedded && aligned && embeddedListenerSubject.test(hint)','aligned && embeddedListenerSubject.test(hint)'],
  ['borrow-remote-pronoun','remote-you','(aligned && directListenerSource.test(hint))','directListenerSource.test(hint)'],
];
for (const [name,id,from,to] of mutations) {
  assert.equal(source.split(from).length,2, name+' one mutation site');
  const [,sourceTemplate,textTemplate,state]=model.find(row=>row[0]===id);
  const args={source:fill(sourceTemplate,'bạn','Lan'),text:fill(textTemplate,'bạn','Lan')};
  const want=role(state,'bạn');
  assert.deepEqual(inferManualAddressRoles(args).listener,want,name+' positive control');
  const mutant=await import('data:text/javascript;base64,'+Buffer.from(source.replace(from,to)).toString('base64'));
  assert.notDeepEqual(mutant.inferManualAddressRoles(args).listener,want,name+' survived');
}
const selfNeedle = "embedded && aligned && embeddedSelfSubject.test(hint)";
assert.equal(source.split(selfNeedle).length,2,"embedded self mutation has exactly one site");
const selfMutant = await import('data:text/javascript;base64,'+Buffer.from(source.replace(selfNeedle,"true")).toString('base64'));
const [, reflexiveSource, reflexiveText, reflexiveState] = selfControls[0];
assert.notDeepEqual(selfMutant.inferManualAddressRoles({source:reflexiveSource,text:reflexiveText}).self,
  role(reflexiveState,'mình'),"guess-embedded-self mutant survived");
const rejected = mutations.length + 1;
console.log(`Address scope: ${parses} finite grammar cases, ${validations} scoped/stale-metadata checks, ${selfControls.length} embedded-self controls, ${rejected}/${rejected} source mutants rejected.`);
