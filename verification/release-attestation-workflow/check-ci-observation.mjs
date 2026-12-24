import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {inspectCiObservation} from './ci-observation.mjs';
const baseline = JSON.parse(readFileSync(new URL('./ci-observation-20261224.json',import.meta.url)));
const expected = {result:'ci-observation-only',sourceSha:'736b81195fdefb3c086ee18d38033eaa5325d327',sourceTree:'0108efcf6bb5efb8972b4971f139b94c0c92d7e3',
  ubuntu:{runId:51475010945,attempt:1,jobId:159073388520},windows:{runId:51475011019,attempt:1,jobId:159073388962},
  releaseSubjectShape:false,releaseApproved:false,signingApproved:false,publicationApproved:false};
assert.deepEqual(inspectCiObservation(baseline),expected);
const u='452272213', w='465186990';
const mutants=[
  r=>r.repoId++, r=>r.before.branch.protected=false,
  r=>r.after.branch.commit.sha='a'.repeat(40), r=>r.after.branch.commit.tree='b'.repeat(40),
  r=>r.before.runs.total_count++, r=>r.after.runs.workflow_runs[0].run_attempt++,
  r=>r.jobs[u].jobs[0].conclusion='failure', r=>r.jobs[w].jobs[0].head_sha='c'.repeat(40),
];
let accepted=[];
for(let mask=0;mask<2**mutants.length;mask++) {
  const r=structuredClone(baseline);
  mutants.forEach((m,i)=>{if(mask&(1<<i))m(r)});
  let actual;try{actual=inspectCiObservation(r)}catch(e){if(mask===0)throw e;continue}
  assert.deepEqual(actual,expected);accepted.push(mask);
}
assert.deepEqual(accepted,[0]);
const targeted=[
  [r=>r.before.runs.workflow_runs[0].event='pull_request',/run scope/],
  [r=>r.before.runs.workflow_runs[0].path='wrong',/path mismatch/],
  [r=>r.before.runs.workflow_runs[0].workflow_id=123, /wrong identity/],
  [r=>r.jobs[w].jobs[0].id=r.jobs[u].jobs[0].id,/identities collide/],
  [r=>r.after.runs.workflow_runs.push(r.after.runs.workflow_runs[0]), /Incomplete run listing/],
  [r=>r.jobs[u].total_count=2,/incomplete CI listing/],
  [r=>r.jobs[w].jobs[0].run_attempt=2,/mismatched Windows CI/],
  [r=>delete r.jobs[w],/job lane/],
  [r=>r.before.runs.workflow_runs[0].head_repository.id++,/run scope/],
];
for(const [mutate,reason] of targeted){const r=structuredClone(baseline);mutate(r);assert.throws(()=>inspectCiObservation(r),reason)}
const reshaped=structuredClone(baseline);reshaped.source.subject='chore(release): bump version to 0.14.110';
assert.deepEqual(inspectCiObservation(reshaped),{...expected,releaseSubjectShape:true});
console.log('PASS: actual public CI replay, 256 bounded worlds (one accepted), 9 targeted refusals, release-shaped subject never grants authority');
