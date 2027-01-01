globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateRegionTranslation } from '../../../src/translation-profile.js';
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../../src/ui-locale.js';

const source = readFileSync(new URL('../../../src/main.js', import.meta.url), 'utf8');
const from = source.indexOf('on("#fldText", "input", (e) => {');
const to = source.indexOf('on("#fldSpeaker"', from);
assert(from >= 0 && to > from, 'manual edit entry point must exist');
const noop = () => {};
// Execute the real registered handler body, with no browser or persistence side effects.
const run = new Function('on', 'r', 'state', 'activeChapterNumber',
  'validateRegionTranslation', 'tmRememberSoon', 'renderOverlay', 'renderRegionsList',
  'updatePageInfo', 'activePage', 'persistSoon', source.slice(from, to));
const profile = {
  characters: [{ id: 'Lan', name: 'Lan' }, { id: 'Nam', name: 'Nam' }],
  addressRules: [{ id: 'class', speakerId: 'Lan', listenerId: 'Nam', selfTerm: 'em',
    addressTerm: 'anh', enforcement: 'locked', startChapter: 1, endChapter: 4 }],
};
const warning = 'locked-address-self';
const validate = region => validateRegionTranslation({ profile, region, chapterNumber: 1 }).map(w => w.code);
const knownCases = [
  ['new violation', 'Em gửi anh.', 'Tao gửi anh.', 'em', 'anh', 'tao', 'anh', [], [warning]],
  ['corrected violation', 'Tao gửi anh.', 'Em gửi anh.', 'tao', 'anh', 'em', 'anh', [warning], []],
  ['same violation, punctuation edit', 'Tao gửi anh.', 'Tao gửi anh!', 'tao', 'anh', 'tao', 'anh', [warning], [warning]],
  ['valid pro-drop', 'Em gửi anh.', 'Gửi rồi.', 'em', 'anh', '', '', [], []],
  ['quoted forms not used by the speaker', 'Em gửi anh.', 'Em gửi anh câu “Tao gửi mày.”', 'em', 'anh', 'em', 'anh', [], []],
];
for (const [label, before, after, self, address, nextSelf, nextAddress, beforeWarnings, knownWarnings] of knownCases) {
  const region = { source: 'A letter.', text: before, speakerId: 'Lan', listenerId: 'Nam',
    appliedSelfTerm: self, appliedAddressTerm: address };
  assert.deepEqual(validate(region), beforeWarnings, label);
  region.validationWarnings = validateRegionTranslation({ profile, region, chapterNumber: 1 });
  run((selector, event, handler) => {
    assert.deepEqual([selector, event], ['#fldText', 'input']);
    handler({ target: { value: after } });
  }, region, { translationProfile: profile, glossary: [] }, () => 1, validateRegionTranslation,
  noop, noop, noop, noop, noop, noop);
  assert.deepEqual([region.speakerId, region.listenerId, region.appliedSelfTerm, region.appliedAddressTerm],
    ['Lan', 'Nam', '', ''], label);
  assert.deepEqual(region.validationWarnings.map(w => w.code), knownWarnings, label);
  assert.deepEqual(validate({ ...region, appliedSelfTerm: nextSelf, appliedAddressTerm: nextAddress }),
    knownWarnings, label);
}
console.log(`Manual edit: ${knownCases.length} known-answer transitions through the actual handler.`);
