import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {generateLiveWorkflow} from './generate-live-workflow.mjs';
const active=readFileSync(new URL('../../.github/workflows/release-attestation.yml',import.meta.url),'utf8').replaceAll('\r\n','\n');
const staged=readFileSync(new URL('./candidate.yml',import.meta.url),'utf8').replaceAll('\r\n','\n');
function check(yaml){
  assert.equal(yaml,generateLiveWorkflow().replaceAll('\r\n','\n'));
  assert.ok(yaml.includes("'on':\n  push:\n    branches: [fork-main]\n    paths: [package.json, package-lock.json, src/version.js]\npermissions:\n  contents: read\n"));
  const [header,rest]=yaml.split('\njobs:\n  build:\n');assert.ok(header&&rest);
  const [build,signer,...extra]=rest.split('\n  attest:\n');assert.equal(extra.length,0);
  assert.ok(build.indexOf('id: admission')<build.indexOf('npm ci')&&build.includes('fetch-depth: 0')&&build.includes('persist-credentials: false'));
  assert.ok(build.includes('run: node verification/release-attestation-workflow/run-live-build-gate.mjs 5afaad0fb816299fc5002800ace8197937e98d4d 0.14.106 0.14.110'));
  assert.ok(!/(id-token:|attestations:|contents: write|environment:)/u.test(build));
  assert.ok(signer.includes('environment: release-attestation-approval\n')&&signer.includes('      actions: read\n      id-token: write\n      attestations: write\n'));
  assert.ok(!/(actions\/checkout|npm ci|contents: write|deploy:|workflow_dispatch:|pull_request:)/u.test(signer));
  const marker="          node --input-type=module <<'SIGNER_OBSERVE'\n";
  assert.equal(signer.split(marker).length,2);
  const inline=signer.split(marker)[1].split('\n          SIGNER_OBSERVE\n')[0].split('\n').map(s=>s.slice(10)).join('\n');
  const syntax=spawnSync(process.execPath,['--input-type=module','--check'],{input:inline,encoding:'utf8',timeout:10000});
  assert.equal(syntax.status,0,syntax.stderr);
  assert.ok(signer.indexOf('SIGNER_OBSERVE\n')<signer.indexOf('Download the exact same-run artifact'));
  assert.ok(signer.includes('skip-decompress: true\n          digest-mismatch: error'));
  assert.equal(signer.slice(signer.indexOf('      - name: Validate handoff metadata')),staged.slice(staged.indexOf('      - name: Validate handoff metadata'))); // exact historical archive inspector + pins
  const pins=[...yaml.matchAll(/^\s+(?:- )?uses: (.+)$/gmu)].map(m=>m[1]);
  assert.deepEqual(pins,[
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
    'actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a',
    'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
    'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
    'actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6',
  ]);
}
check(active);
const changes=[
 ["branches: [fork-main]","branches: [main]"],
 ["  push:","  workflow_dispatch:"],
 ["github.run_attempt == 1","github.run_attempt >= 1"],
 ["      contents: read","      contents: write"],
 ["environment: release-attestation-approval","environment: other"],
 ["skip-decompress: true","skip-decompress: false"],
 ["  attest:","  release:"],
 ["node-version: '24.22.3'","node-version: 'latest'"],
 ["SIGNER_OBSERVE","SIGNER_OBSERVED"],
 ["0.14.106 0.14.110","0.14.106 0.14.111"],
];
for(const [from,to] of changes){const changed=active.replace(from,to);assert.notEqual(changed,active);assert.throws(()=>check(changed));}
console.log(JSON.stringify({positive:1,negative:changes.length,scope:'generated exact workflow and static policy; not hosted execution or signing'}));
