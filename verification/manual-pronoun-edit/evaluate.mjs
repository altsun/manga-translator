globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activeProfileWarnings, normalizeTranslationProfile, profileValidationErrors,
  validateRegionTranslation } from '../../src/translation-profile.js';
import { loadCorpus, metrics, policy } from './oracle.mjs';
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

const profileFields = {
  characters: [...new Set(Object.values(policy.pair).flat())].map(id=>({
    id, name:id, ...(policy.group[id] === 'hosts' ? {socialGroup:'adult'} : {}),
  })),
  addressRules: [...Object.entries(policy.locked).flatMap(([pair,list]) => list.map(entry=>[pair,entry,'locked'])),
    ...policy.hint.map(entry=>['hint',entry,'soft'])].map(([pair,[id,range,[selfTerm,addressTerm]],enforcement])=>{
    const [speakerId, listenerId] = policy.pair[pair];
    return {id,speakerId,...(id==='host-group' ? {listenerGroup:'adult'} : {listenerId}),
      selfTerm,addressTerm,startChapter:range[0],endChapter:range.at(-1),enforcement};
  }),
};
const profile = normalizeTranslationProfile(profileFields);
const glossary = [{src:policy.glossary.source,dst:policy.glossary.target,enforcement:'locked'}];
const codes = {
  'locked-address-self':'S', 'locked-address-listener':'L', 'locked-glossary':'G',
  'unverified-address-self':'US', 'unverified-address-listener':'UL',
};
assert.deepEqual(profileValidationErrors(profile),[]);
const app = readFileSync(new URL('../../src/main.js',import.meta.url),'utf8');
const from = app.indexOf('on("#fldText", "input", (e) => {');
const to = app.indexOf('on("#fldSpeaker"',from);
assert(from>=0 && to>from,'Manual input callback anchor missing');
const noop=()=>{};
// Evaluate the real callback with UI/storage effects replaced by witnesses.
// Fail on a missing or duplicate registration, not by assuming success.
const run = new Function('on','r','state','activeChapterNumber','validateRegionTranslation',
  'tmRememberSoon','renderOverlay','renderRegionsList','updatePageInfo','activePage',
  'updatePageBadge','persistSoon',app.slice(from,to));
export function getProfileData(){return {profile,glossary};}
export function observe(row,{validate=validateRegionTranslation,seed='canonical'}={}){
  const [speakerId,listenerId]=policy.pair[row.pair];
  const active=(policy.locked[row.pair]||[]).find(([,ch])=>ch.includes(row.chapter));
  const appliedSelfTerm=seed==='opposed'?'mày':active?.[2][0] ?? 'chị';
  const appliedAddressTerm=seed==='opposed'?'tao':active?.[2][1] ?? 'bạn';
  const region={id:row.id,source:row.source,text:'Câu cũ để kiểm tra chuyển tiếp.',
    speakerId,listenerId,appliedSelfTerm,appliedAddressTerm,assignmentConfirmed:true};
  let seen=0, changes=0, persists=0;
  run((selector,event,callback)=>{
    seen++;
    assert.deepEqual([selector,event],['#fldText','input']);
    callback({target:{value:row.edit}});
  },region,{translationProfile:profile,glossary},()=>row.chapter,(args)=>{
    changes++;
    return validate(args);
  },noop,noop,noop,noop,()=>null,noop,()=>persists++);
  assert.equal(seen,1,row.id);
  assert.equal(changes,1,row.id);
  assert.equal(persists,1,row.id);
  assert.equal(region.manual,true,row.id);
  assert.equal(region.text,row.edit,row.id);
  assert.deepEqual([region.speakerId,region.listenerId],[speakerId,listenerId],row.id);
  const warnings=activeProfileWarnings(region);
  const keys=warnings.map(({code,ruleId,scope})=>{
    assert.deepEqual([scope.speakerId,scope.listenerId,scope.chapterNumber],
      [speakerId,listenerId,row.chapter],row.id);
    assert.equal(typeof codes[code],'string',row.id+' unknown '+code);
    assert.equal(ruleId,code==='locked-glossary'?policy.glossary.source:active?.[0],row.id);
    return codes[code];
  }).sort();
  assert.equal(new Set(keys).size,keys.length,row.id+' duplicate warning');
  return {id:row.id,gold:row.expected,actual:keys,
    fp:keys.filter(v=>!row.expected.includes(v)),fn:row.expected.filter(v=>!keys.includes(v))};
}

export function report(rows=loadCorpus()){
  const records=rows.map(row=>{
    const first=observe(row);
    const opposed=observe(row,{seed:'opposed'});
    assert.deepEqual(first.actual,opposed.actual,row.id+' stale previous terms changed result');
    return first;
  });
  return {
    ...metrics(records),
    bySlice:Object.fromEntries([...new Set(records.map(r=>r.id[0]))]
      .map(slice=>[slice,metrics(records.filter(r=>r.id[0]===slice))])),
    records,
  };
}

if (import.meta.main) console.log(JSON.stringify(report(),null,2));
