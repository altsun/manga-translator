import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
for(const checker of ['check-live-ci-read.mjs','check-live-artifact-binding.mjs','check-candidate-qualification.mjs','check-signer-observation.mjs','check-live-workflow.mjs']){
  test('attestation admission: '+checker,()=>{
    const path=fileURLToPath(new URL('../verification/release-attestation-workflow/'+checker,import.meta.url));
    const result=spawnSync(process.execPath,[path],{encoding:'utf8',timeout:60000});
    assert.equal(result.status,0,result.stderr+'\n'+result.stdout);
    assert.ok(result.stdout.trim(),'Expected non-vacuous verifier receipt');
  });
}
