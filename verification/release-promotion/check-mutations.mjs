import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const source=readFileSync(new URL('./rehearsal.mjs',import.meta.url),'utf8');
const cases=[
  ['approval','if (await io.approve({ candidate, baseline, oldRef, ...proposed }) !== true)','if (false)'],
  ['post-approval-attempt','if (!same(proposed, approved))','if (false)'],
  ['final-observation','const final = await observe();','const final = approved;']
];
const path=mkdtempSync(join(tmpdir(),'mt-promotion-mutants-'));
try {
  const verification=join(path,'verification/release-promotion');
  const scripts=join(path,'scripts');
  mkdirSync(verification,{recursive:true});mkdirSync(scripts);
  for (const file of ['check.mjs','receipts.json']) copyFileSync(new URL(file,import.meta.url),join(verification,file));
  for (const file of ['prepare-release.mjs','release-preflight.mjs'])
    copyFileSync(new URL('../../scripts/'+file,import.meta.url),join(scripts,file));
  const run=(env=process.env)=>spawnSync(process.execPath,[join(verification,'check.mjs')],{env,encoding:'utf8',timeout:20000});
  writeFileSync(join(verification,'rehearsal.mjs'),source);
  assert.equal(run().status,0,'Positive copied verifier must pass');
  for (const [name,before,after] of cases) {
    assert.equal(source.split(before).length,2,name+' must have one mutation site');
    writeFileSync(join(verification,'rehearsal.mjs'),source.replace(before,after));
    const result=run();
    assert.equal(result.status,1,name+' must be rejected, not crash');
    assert.match(result.stderr,/AssertionError.*(?:ERR_ASSERTION|Expected values)/s,name+' must violate modeled expectations');
  }
  writeFileSync(join(verification,'rehearsal.mjs'),source);
  const canary=join(path,'outside-fixture');
  mkdirSync(canary);
  writeFileSync(join(canary,'sentinel'),'caller repository must stay unchanged');
  // Invalid inherited paths must never become the destination of fixture Git commands.
  const inherited={...process.env,GIT_DIR:canary,GIT_WORK_TREE:canary,
    GIT_INDEX_FILE:join(canary,'index'),GIT_OBJECT_DIRECTORY:join(canary,'objects'),
    GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'core.bare',GIT_CONFIG_VALUE_0:'true'};
  assert.equal(run(inherited).status,0,'Caller Git override isolation must pass');
  const {readdirSync}=await import('node:fs');
  assert.deepEqual(readdirSync(canary),['sentinel']);
  assert.equal(readFileSync(join(canary,'sentinel'),'utf8'),'caller repository must stay unchanged');
  console.log('3/3 orchestration mutations rejected; inherited Git override isolation passed.');
} finally {rmSync(path,{recursive:true,force:true});}
