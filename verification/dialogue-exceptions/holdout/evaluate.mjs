globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  activeProfileWarnings, normalizeProfileMetadata, profileValidationErrors,
  validateRegionTranslation,
} from "../../../src/translation-profile.js";
import { annotate, loadCases, policy, tokens, verify } from "./oracle.mjs";
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../../src/ui-locale.js';

const read = path => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n","\n");
const profile = {
  characters: [...new Set(Object.values(policy.pairs).flat())].map(id =>
    ({id, name:id, socialGroup:policy.groups[id]})),
  addressRules: policy.rules.map(([id,speakerId,to,selfTerm,addressTerm,startChapter,endChapter,enforcement]) =>
    ({id, speakerId, selfTerm, addressTerm, startChapter, endChapter, enforcement,
      ...(to.startsWith("@") ? {listenerGroup:to.slice(1)} : {listenerId:to})})),
};
const glossary = Object.values(policy.terms).map(([src,dst,enforcement]) => ({src,dst,enforcement}));
assert.deepEqual(profileValidationErrors(profile), []);
const main = read("../../../src/main.js");
const start = main.indexOf('on("#fldText", "input", (e) => {');
const end = main.indexOf('on("#fldSpeaker"', start);
assert(start >= 0 && end > start, "manual handler missing");
const noop = () => {};
// Execute the repository callback. Isolate DOM rendering, storage and translation memory.
const bind = new Function("on","r","state","activeChapterNumber","validateRegionTranslation",
  "tmRememberSoon","renderOverlay","renderRegionsList","updatePageInfo","activePage","persistSoon",
  main.slice(start,end));

export function detectDetails(row, manual = false) {
  const [speaker,listener] = policy.pairs[row.pair];
  const meta = normalizeProfileMetadata({speaker,listener,
    self:row.self === "-" ? "" : row.self, address:row.listener === "-" ? "" : row.listener}, profile);
  assert.deepEqual([meta.speakerId,meta.listenerId],[speaker,listener]);
  const region = { id:row.id, source:row.source, text:row.text, ...meta };
  const chapterNumber = row.chapter;
  if (manual) {
    region.text = "…";
    let calls = 0;
    bind((name,event,fn) => {
      assert.deepEqual([name,event],["#fldText","input"]);
      calls++;
      fn({target:{value:row.text}});
    },region,{translationProfile:profile,glossary},() => chapterNumber,
    validateRegionTranslation,noop,noop,noop,noop,noop,noop);
    assert.equal(calls,1);
    assert.equal(region.manual,true);
    assert.equal(region.text,row.text);
    assert.deepEqual([region.speakerId,region.listenerId],[speaker,listener]);
  } else {
    region.validationWarnings = validateRegionTranslation({profile,glossary,region,chapterNumber});
  }
  const warnings = activeProfileWarnings(region);
  assert.deepEqual(warnings,region.validationWarnings);
  const rule = annotate(row).rule;
  const unverified = [];
  const actual = warnings.flatMap(({code,ruleId,scope}) => {
    assert.deepEqual([scope.speakerId,scope.listenerId,scope.chapterNumber],[speaker,listener,chapterNumber]);
    if (manual && (code === "unverified-address-self" || code === "unverified-address-listener")) {
      assert.equal(ruleId, rule, row.id + ": unexpected uncertain role scope");
      unverified.push(code === "unverified-address-self" ? "S" : "L");
      return [];
    }
    const key = [..."SLRB"].find(k => policy.codes[k] === code &&
      ruleId === (policy.terms[k]?.[0] ?? rule));
    assert(key, row.id + ": unexpected code or rule " + code + "/" + ruleId);
    return key;
  });
  assert.equal(new Set(actual).size,actual.length,"duplicate warning identity");
  assert.equal(new Set(unverified).size,unverified.length,"duplicate uncertain role identity");
  return { actual:[..."SLRB"].filter(k => actual.includes(k)), unverified };
}
export function detect(row, manual = false) {
  return detectDetails(row, manual).actual;
}

export function cases() {
  const rows = loadCases();
  const checks = read("design.sha256").trim().split("\n");
  assert.equal(checks.length,2);
  for (const [i,name] of ["probes.psv","design.md"].entries()) {
    const sha = createHash("sha256").update(read(name)).digest("hex");
    assert.equal(checks[i],sha+"  "+name);
  }
  const [header,...lines] = read("probes.psv").trimEnd().split("\n");
  const probes = lines.map(line => {
    const cells = line.split("|");
    const row = Object.fromEntries(header.split("|").map((k,i) => [k,cells[i]]));
    row.chapter = Number(row.chapter);
    verify(row);
    return row;
  });
  assert.deepEqual(probes.map(x=>x.id),["P01","P02","P03","P04"]);
  return {rows,probes};
}
export function compare(row,actual) {
  const gold = tokens(row.expected);
  return {id:row.id, gold, actual, fp:actual.filter(k=>!gold.includes(k)), fn:gold.filter(k=>!actual.includes(k))};
}
export function matrix(records, keys) {
  const result = {tp:0,tn:0,fp:0,fn:0};
  for (const {gold,actual} of records) {
    const wanted = gold.some(k => keys.includes(k));
    const found = actual.some(k => keys.includes(k));
    result[wanted ? (found ? "tp":"fn") : (found ? "fp":"tn")]++;
  }
  return result;
}
export function report(rows, manual=false) {
  const records = rows.map(row => {
    const {actual, unverified} = detectDetails(row, manual);
    return {...compare(row, actual), unverified};
  });
  return {
    n:records.length,
    unverifiedRegions:records.filter(row=>row.unverified.length).length,
    unverifiedRoles:records.reduce((n,row)=>n+row.unverified.length,0),
    exact:records.filter(x=>!x.fp.length && !x.fn.length).length,
    any:matrix(records,"SLRB"),address:matrix(records,"SL"),glossary:matrix(records,"RB"),
    perLabel:Object.fromEntries([..."SLRB"].map(k=>[k,matrix(records,k)])),
    bySlice:Object.fromEntries([...new Set(records.map(r=>r.id[0]))].map(k =>
      [k,matrix(records.filter(r=>r.id[0]===k),"SLRB")])),
    records,
  };
}
if (import.meta.main) {
  const {rows,probes} = cases();
  console.log(JSON.stringify({aligned:report(rows),manual:report(rows,true),probes:report(probes)},null,2));
}
