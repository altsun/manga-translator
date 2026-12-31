import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { readProposedBaseline } from '../verification/release-auto-publisher/run-automatic-build-gate.mjs';
import { projectSignerJobs } from '../verification/release-auto-publisher/signer-job-census.mjs';
const origin='https://manga-translator-altsun.pages.dev', source='1'.repeat(40);
function transport(mode='positive'){
  let count=0;
  return async(url,init)=>{
    assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');assert.deepEqual(init.headers,{'User-Agent':'MangaTranslator-ReleaseVerifier/1.0'});
    count++;
    const isSource=url===origin+'/src/build-info.js';
    assert.ok(isSource||url===origin+'/src/version.js');
    const value=isSource?`export const BUILD_COMMIT = "${mode==='changed'&&count>2?'2'.repeat(40):source}";\n`:'export const APP_VERSION = "7.8.9";\n';
    return {url:mode==='redirect'?url+'x':url,status:200,redirected:false,
      body:new Response(mode==='bad-sha'&&isSource?'short':mode==='oversize'?'x'.repeat(513):value).body};
  };
}
test('bounded exact public baseline proposal and no credentials, four negative controls',async()=>{
  assert.deepEqual(await readProposedBaseline(transport()),{origin,sha:source,version:'7.8.9'});
  for(const mode of ['changed','redirect','bad-sha','oversize'])await assert.rejects(readProposedBaseline(transport(mode)));
});
test('automatic signer late-created third-job admission and exact projection, literal controls',async()=>{
  const env={BUILD_RUN_ID:'45',SOURCE_SHA:source};
  const path='/repos/altsun/manga-translator/actions/runs/45/attempts/1/jobs?per_page=100';
  const job=(id,name,status)=>({id,name,status,conclusion:null,run_id:45,run_attempt:1,head_sha:source});
  const jobs=[job(1,'build','completed'),job(2,'attest','in_progress'),job(3,'publish','queued')];
  const invoke=rows=>projectSignerJobs(async()=>({jobs:rows,total_count:rows.length}),env)(path);
  assert.deepEqual(await invoke(jobs),{total_count:2,jobs:jobs.slice(0,2)});
  assert.deepEqual(await invoke(jobs.slice(0,2)),{total_count:2,jobs:jobs.slice(0,2)});
  for(const rows of [[jobs[0]],[...jobs,job(4,'foreign','queued')],[...jobs.slice(0,2),job(3,'publish','in_progress')],
    [...jobs.slice(0,2),{...jobs[2],head_sha:'2'.repeat(40)}],[jobs[0],jobs[1],{...jobs[2],id:1}],
    [jobs[0],{...jobs[1],name:'build'},jobs[2]]])await assert.rejects(invoke(rows));
});
test('generated workflow has dual activation, last-step credential and no version pin',async()=>{
  const raw=readFileSync(new URL('../.github/workflows/release-attestation.yml',import.meta.url),'utf8');
  const y=raw.replaceAll('\r\n','\n');
  const {generateAutomaticCandidate,generateAutomaticBeforeReceipt}=await import('../verification/release-auto-publisher/generate-candidate.mjs');
  // Exact public workflow byte fixtures, independently frozen against the
  // existing SHA256 content identities (see verification receipt).
  const historical=readFileSync(new URL('../verification/release-auto-publisher/automatic-before-receipt.fixture.txt',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const reviewed=readFileSync(new URL('../verification/release-github-releases/original-release-with-receipt.staged.yml',import.meta.url),'utf8').replaceAll('\r\n','\n');
  assert.equal(generateAutomaticBeforeReceipt(),historical);
  assert.equal(y,reviewed);
  assert.equal(generateAutomaticCandidate(),reviewed);
  // CI already uses Python for the existing verification tools. Require the
  // independent original digest oracle; do not silently skip fixture drift.
  const {execFileSync}=await import('node:child_process');
  const {fileURLToPath}=await import('node:url');
  const digestProof=fileURLToPath(new URL('../verification/codeql-verifier-fixes/check-fixture-digests.py',import.meta.url));
  const python=process.platform==='win32'?'python':'python3';
  const ordinary=execFileSync(python,['-B',digestProof],{encoding:'utf8',timeout:10000});
  const optimized=execFileSync(python,['-B','-O',digestProof],{encoding:'utf8',timeout:10000});
  assert.equal(ordinary,optimized);
  assert.equal(ordinary.trim(),'6 exact fixture positives; 9 byte-drift refusals; 1 nonvacuous omission mutant; FP/FN 0');
  const check=active=>{
    assert.equal(active,generateAutomaticCandidate());
    assert.match(active,/branches: \[fork-main\]/u);assert.match(active,/cancel-in-progress: false/u);
    assert.equal(active.match(/vars\.MANGA_RELEASE_AUTOMATION_ENABLED == 'true'/gu).length,3);
    const [producer,publisher]=active.split('\n  publish:\n');
    assert.ok(producer&&publisher&&!producer.includes('CLOUDFLARE_API_TOKEN')&&!producer.includes('secrets.'));
    assert.match(publisher,/environment: manga-release-production/u);
    assert.equal(publisher.match(/secrets\.CLOUDFLARE_API_TOKEN/gu).length,1);
    assert.ok(publisher.indexOf('CLOUDFLARE_API_TOKEN:')>publisher.indexOf('Download exact same-run transport'));
    assert.match(publisher,/MANGA_RELEASE_PRODUCTION_ENABLED: \$\{\{ vars.MANGA_RELEASE_PRODUCTION_ENABLED \}\}/u);
    assert.ok(!active.includes('0.14.110')&&!active.includes('workflow_dispatch'));
    assert.match(active,/const projected=projectSignerJobs\(get,process\.env\)/u);
    assert.ok(active.includes('runSignerObservation(process.env,projected,process.env.RELEASE_VERSION)'));
    assert.match(publisher,/run: node verification\/release-auto-publisher\/live-publisher.mjs/u);
    assert.equal((publisher.match(/attestations: write/gu)||[]).length,1);
    assert.equal((publisher.match(/id-token: write/gu)||[]).length,1);
    const suffix=publisher.slice(publisher.indexOf('      - name: Create exact served baseline receipt after verified publish'));
    assert.equal((suffix.match(/if: success\(\) && vars\.MANGA_RELEASE_RECEIPT_ENABLED == 'true'/gu)||[]).length,3);
    assert.match(suffix,/subject-path:.*served-baseline-receipt\.json/u);
    assert.match(suffix,/name: release-served-baseline-receipt/u);
    assert.match(suffix,/retention-days: 1/u);
    assert.doesNotMatch(suffix,/secrets\.|CLOUDFLARE|manga-static\.tar|npm ci|deploy/u);
  };
  check(y);
  // Git for Windows may physically check out CRLF. Normalize the transport
  // only; the generated LF workflow remains compared byte-for-byte.
  check(y.replaceAll('\n','\r\n').replaceAll('\r\n','\n'));
  for(const [before,after] of [
    ["vars.MANGA_RELEASE_AUTOMATION_ENABLED == 'true'","true"],
    ['environment: manga-release-production','environment: other'],
    ['vars.MANGA_RELEASE_PRODUCTION_ENABLED','vars.WRONG_FLAG'],
    ['secrets.CLOUDFLARE_API_TOKEN','secrets.WRONG_TOKEN'],
    ['skip-decompress: true','skip-decompress: false'],
    ['github.run_attempt == 1','github.run_attempt >= 1'],
    ['cancel-in-progress: false','cancel-in-progress: true']]){
      const changed=y.replace(before,after);assert.notEqual(changed,y);assert.throws(()=>check(changed));
  }
  for(const [before,after] of [
    ["if: success() && vars.MANGA_RELEASE_RECEIPT_ENABLED == 'true'","if: success()"],
    ['attestations: write # includes read; separately approved only','attestations: read'],
    ['id-token: write # job-wide; separate owner approval required','id-token: read'],
    ['served-baseline-receipt/served-baseline-receipt.json','manga-static.tar'],
    ['name: release-served-baseline-receipt','name: wrong-receipt'],
    ['overwrite: false','overwrite: true'],
  ]){
    const start=y.indexOf('  publish:');
    const changed=y.slice(0,start)+y.slice(start).replace(before,after);
    assert.notEqual(changed,y);assert.throws(()=>check(changed));
  }
  assert.throws(()=>check(generateAutomaticBeforeReceipt()),'missing receipt suffix must be rejected');
  // Actual generator omission mutant: no receipt generation produces the
  // exact historical pre-receipt candidate, which the active checker rejects.
  const generatorURL=new URL('../verification/release-auto-publisher/generate-candidate.mjs',import.meta.url);
  const generatorSource=readFileSync(generatorURL,'utf8');
  const omission='let y=generateAutomaticBeforeReceipt();';
  assert.equal(generatorSource.split(omission).length,2);
  const mutantURL=new URL('../verification/release-auto-publisher/.receipt-generator-mutant-'+process.pid+'.mjs',import.meta.url);
  writeFileSync(mutantURL,generatorSource.replace(omission,'return generateAutomaticBeforeReceipt(); let y;'),{flag:'wx'});
  try{
    const mutant=await import(mutantURL.href);
    const generated=mutant.generateAutomaticCandidate();
    assert.equal(generated,historical);
    assert.notEqual(generated,y);
    assert.throws(()=>check(generated));
  }finally{unlinkSync(mutantURL);}
});

test('Linux durable archive/certificate boundary replays normal and optimized Python byte-identically',
  {skip:process.platform!=='linux'?'Linux hosted publisher fixture; Windows does not use this Python bridge':false,timeout:120000},async()=>{
    const {execFileSync}=await import('node:child_process');
    const script=new URL('../verification/release-auto-publisher/replay-prior-fixture.py',import.meta.url);
    const {fileURLToPath}=await import('node:url');
    const env={...process.env,PYTHONDONTWRITEBYTECODE:'1'};
    const normal=execFileSync('python3',['-B',fileURLToPath(script)],{env,timeout:60000,encoding:'utf8'});
    const optimized=execFileSync('python3',['-B','-O',fileURLToPath(script)],{env,timeout:60000,encoding:'utf8'});
    assert.equal(optimized,normal);
    const [prior,candidate]=normal.trim().split('\n').map(JSON.parse);
    assert.equal(prior.negativeControls,15);assert.equal(candidate.negativeControls,10);
    assert.equal(prior.subjectSha,candidate.subjectSha);assert.equal(prior.actualCryptographicVerification,false);
    const archive=fileURLToPath(new URL('../verification/release-auto-publisher/check-subject.py',import.meta.url));
    const plain=execFileSync('python3',['-B',archive],{env,timeout:60000,encoding:'utf8'});
    const opt=execFileSync('python3',['-B','-O',archive],{env,timeout:60000,encoding:'utf8'});
    assert.equal(plain,opt);assert.match(plain,/positive: 1; literal rejection controls: 5/u);
  });
