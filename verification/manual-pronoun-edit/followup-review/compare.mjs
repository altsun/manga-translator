import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const [before,after]=process.argv.slice(2).map(p=>JSON.parse(readFileSync(p,'utf8')));
const checks=(record)=>record.results.map(({id,expected,source,edit})=>[id,expected,source,edit]);
assert.deepEqual(checks(before),checks(after),'probe drift');
const changed=after.results.flatMap((next,i)=>{
  const old=before.results[i];
  if (JSON.stringify([old.listener,old.warningSet]) === JSON.stringify([next.listener,next.warningSet])) return [];
  return [{id:next.id,old:{listener:old.listener,warnings:old.warningSet,passed:old.passed},
    next:{listener:next.listener,warnings:next.warningSet,passed:next.passed}}];
});
console.log(JSON.stringify({required:after.required,exploratory:after.exploratory,changed},null,2));
