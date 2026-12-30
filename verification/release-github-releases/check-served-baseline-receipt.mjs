import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {verifyServedBaselineReceipt} from './served-baseline-receipt.mjs';
const sha=c=>c.repeat(40), digest=c=>c.repeat(64);
const row={schema:1,repository:'altsun/manga-translator',sourceSha:sha('1'),sourceTree:sha('2'),sourceVersion:'1.2.5',
 runId:301,attempt:1,buildJobId:501,publishJobId:503,artifactId:601,transportSha:digest('3'),subjectSha:digest('4'),
 baselineSha:sha('5'),baselineVersion:'1.2.2',origin:'https://manga-translator-altsun.pages.dev'};
const expected={sourceSha:sha('1'),sourceTree:sha('2'),sourceVersion:'1.2.5',runId:301,buildJobId:501,publishJobId:503,
 artifactId:601,transportSha:digest('3'),subjectSha:digest('4'),signerWorkflowDigest:sha('1')};
const bytes=r=>Buffer.from(JSON.stringify(r)+'\n'), hash=b=>createHash('sha256').update(b).digest('hex');
const authority=b=>({result:'verified-exact-served-baseline-attestation',repository:'altsun/manga-translator',
 workflow:'.github/workflows/release-attestation.yml',signerWorkflowDigest:sha('1'),sourceSha:sha('1'),sourceRef:'refs/heads/fork-main',
 runId:301,attempt:1,runnerEnvironment:'github-hosted',subjectName:'served-baseline-receipt.json',subjectSha:hash(b)});
assert.deepEqual(verifyServedBaselineReceipt(bytes(row),expected,authority(bytes(row))),{origin:row.origin,sha:sha('5'),version:'1.2.2',receiptSha:hash(bytes(row)),servedBaselineVerified:true,publicationApproved:false});
let negative=0;
for(const [key,value] of [['sourceSha',sha('7')],['sourceTree',sha('7')],['sourceVersion','1.2.4'],['runId',302],['attempt',2],['buildJobId',502],['publishJobId',502],['artifactId',602],['transportSha',digest('7')],['subjectSha',digest('7')],['baselineSha',row.sourceSha],['baselineVersion',row.sourceVersion],['origin','https://example.invalid'],['schema',2]]){
 const b=bytes({...row,[key]:value});
 assert.throws(()=>verifyServedBaselineReceipt(b,expected,authority(b)),/UNVERIFIED/);negative++;
}
for(const [key,value] of [['result','unverified'],['repository','another/repo'],['workflow','other.yml'],['signerWorkflowDigest',sha('7')],['sourceSha',sha('7')],['sourceRef','refs/heads/main'],['runId',302],['attempt',2],['signerJobId',502],['runnerEnvironment','self-hosted'],['subjectName','wrong.json'],['subjectSha',digest('7')]]){
 assert.throws(()=>verifyServedBaselineReceipt(bytes(row),expected,{...authority(bytes(row)),[key]:value}),/UNVERIFIED/);negative++;
}
for(const b of [Buffer.from(JSON.stringify(row)),Buffer.from(JSON.stringify(row).replace('"schema":1','"schema":1,"schema":1')+'\n'),bytes({...row,extra:true}),Buffer.alloc(4097)]){
 assert.throws(()=>verifyServedBaselineReceipt(b,expected,authority(b)),/UNVERIFIED/);negative++;
}
assert.throws(()=>verifyServedBaselineReceipt(bytes(row),expected,null),/UNVERIFIED/);negative++;
let mutants=0;
const source=readFileSync(new URL('./served-baseline-receipt.mjs',import.meta.url),'utf8');
for(const [from,to,b,a] of [
 ['authority.subjectSha===digest(bytes)','true',bytes(row),{...authority(bytes(row)),subjectSha:digest('7')}],
 ['canonical.equals(bytes)','true',Buffer.from(JSON.stringify(row)),authority(Buffer.from(JSON.stringify(row)))],
 ['row[k]===expected[k]','true',bytes({...row,artifactId:602}),authority(bytes({...row,artifactId:602}))],
]){
 assert.equal(source.split(from).length,2);
 const mutated=source.replace(from,to).replace("from 'node:crypto'","from 'node:crypto'");
 const {verifyServedBaselineReceipt:run}=await import('data:text/javascript;base64,'+Buffer.from(mutated).toString('base64'));
 assert.throws(()=>verifyServedBaselineReceipt(b,expected,a),/UNVERIFIED/);
 assert.equal(run(b,expected,a).servedBaselineVerified,true);mutants++;
}
// This fixture models an actual served source older than the last allocated or
// last successful workflow; receipt does not need to equal either. Independent
// existing planner must still prove its first-parent/source-version relation.
console.log(JSON.stringify({scope:'synthetic trust-boundary contract only; actual hosted attestation NOT RUN',positive:1,negative,mutants,fp:0,fn:0,rollbackOlderBaseline:true,providerCalls:0}));
