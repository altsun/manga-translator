import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const here = name => new URL(name, import.meta.url);
const read = name => readFileSync(here(name));
const policy = JSON.parse(read('editorial-policy.json'));
export { policy };
export const violations = ['G', 'L', 'S'];
export const uncertain = ['UL', 'US'];
export const universe = [...violations, ...uncertain];
function unpack(encoded) {
  if (encoded === '-') return [];
  const labels = encoded.match(/U[LS]|[GLS]/gu) || [];
  assert.equal(labels.join(''), encoded);
  assert.equal(new Set(labels).size, labels.length);
  return labels.sort();
}
export function loadCorpus() {
  const freeze = JSON.parse(read('freeze.json'));
  assert.match(freeze.labelCommit, /^[0-9a-f]{40}$/u);
  for (const name of ['corpus.psv', 'editorial-policy.json']) {
    // ASCII CRLF checkout conversion is acceptable; codepoints are not changed.
    const text = read(name).toString('utf8').replaceAll('\r\n', '\n');
    assert.equal(createHash('sha256').update(text).digest('hex'), freeze.sha256[name], name + ' changed');
  }
  const lines = read('corpus.psv').toString('utf8').trimEnd().split(/\r?\n/u);
  const fields = lines.shift().split('|');
  assert.deepEqual(fields,['id','pair','chapter','source','edit','self','address','expected','note']);
  const rows = lines.map(line => {
    const cells = line.split('|');
    assert.equal(cells.length, fields.length);
    const row = Object.fromEntries(fields.map((k,i)=>[k,cells[i]]));
    row.chapter = Number(row.chapter);
    assert(Object.hasOwn(policy.pair,row.pair));
    assert(row.chapter >= 1 && row.chapter <= 13);
    row.expected = unpack(row.expected);
    assert.deepEqual(editorial(row),row.expected,row.id + ': stated annotation contradicts editorial oracle');
    return row;
  });
  assert.equal(rows.length,120);
  assert.equal(new Set(rows.map(r=>r.id)).size,120);
  assert.equal(new Set(rows.map(r=>r.edit)).size,120);
  return rows;
}

const fold = x => x.normalize('NFC').toLocaleLowerCase('vi');
// This does not try to infer speaker/listener from words. It applies the
// editorial roles attributed beforehand and an enumerated chapter table.
export function editorial(row) {
  const result = [];
  const rule = (policy.locked[row.pair] || []).find(([,chapters])=>chapters.includes(row.chapter));
  if (rule) {
    const a = [row.self,row.address];
    for (let i=0;i<2;i++) {
      const label = i ? 'L' : 'S';
      if (a[i] === '?') result.push('U'+label);
      else if (a[i] !== '-' && fold(a[i]) !== fold(rule[2][i])) result.push(label);
    }
  }
  // Fixture terms are exact, single names only. Infer nothing about role
  // inference globally, and do not use the production substring matcher.
  const words = s => fold(s).match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  if (words(row.source).includes(fold(policy.glossary.source)) &&
      !words(row.edit).includes(fold(policy.glossary.target))) result.push('G');
  return result.sort();
}

function ratio(a,b){return b===0?null:a/b;}
export function score(records, labels) {
  const keySet = new Set(labels);
  const totals = {tp:0,tn:0,fp:0,fn:0,exact:0,rows:records.length};
  const region = {tp:0,tn:0,fp:0,fn:0};
  for(const {gold,actual} of records){
    const unique = x => {
      assert(Array.isArray(x) && x.every(v=>universe.includes(v)));
      assert.equal(new Set(x).size,x.length);
      return new Set(x.filter(v=>keySet.has(v)));
    };
    const e=unique(gold), a=unique(actual);
    const miss = [...e].filter(x=>!a.has(x)).length;
    const extra= [...a].filter(x=>!e.has(x)).length;
    totals.tp+=e.size-miss;
    totals.fn+=miss;
    totals.fp+=extra;
    totals.tn+=labels.length-(e.size-miss)-miss-extra;
    totals.exact+=Number(!miss&&!extra);
    region[e.size ? (a.size ? 'tp':'fn') : (a.size ? 'fp':'tn')]++;
  }
  const rates = t=>({precision:ratio(t.tp,t.tp+t.fp),recall:ratio(t.tp,t.tp+t.fn)});
  return {...totals,...rates(totals),exactAccuracy:ratio(totals.exact,totals.rows),
    region:{...region,...rates(region)}};
}

export function metrics(records){
  const count = labels => records.filter(r=>r.actual.some(v=>labels.includes(v))).length;
  const countGold = labels => records.filter(r=>r.gold.some(v=>labels.includes(v))).length;
  return {
    violations:score(records,violations),
    address:score(records,['L','S']),
    glossary:score(records,['G']),
    allWarningSet:score(records,universe),
    unverified: {
      ...score(records,uncertain),
      actualRegions:count(uncertain),
      expectedRegions:countGold(uncertain),
      rate:ratio(count(uncertain),records.length),
      expectedRate:ratio(countGold(uncertain),records.length),
      selfRate:ratio(count(['US']),records.length),
      listenerRate:ratio(count(['UL']),records.length),
      bothRate:ratio(records.filter(r=>r.actual.includes('US')&&r.actual.includes('UL')).length,records.length),
    },
  };
}
