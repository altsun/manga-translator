// Generate the disabled-by-default automatic release workflow. No configuration
// or activation is performed. Old single-release fixture remains historical.
import { readFileSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { generateLiveWorkflow } from '../release-attestation-workflow/generate-live-workflow.mjs';
import { projectSignerJobs } from './signer-job-census.mjs';
const expr=s=>'$'+'{{ '+s+' }}';
function once(s,before,after){if(s.split(before).length!==2)throw Error('Template drift: '+before);return s.replace(before,()=>after);}
export function generateAutomaticBeforeReceipt(){
  let y=generateLiveWorkflow();
  y=once(y,'# Single-release attestation only; no publication or deployment.','# Generated automatic release: disabled until separately approved repository and environment flags.');
  y=once(y,'name: Release artifact provenance (attestation only)','name: Release artifact provenance (automatic candidate)');
  y=once(y,'permissions:\n  contents: read\njobs:',"permissions:\n  contents: read\nconcurrency:\n  group: manga-release-production\n  cancel-in-progress: false\njobs:");
  y=once(y,"      github.ref_protected == true && github.run_attempt == 1\n","      github.ref_protected == true && github.run_attempt == 1 &&\n      vars.MANGA_RELEASE_AUTOMATION_ENABLED == 'true'\n");
  y=once(y,'    outputs:\n','    outputs:\n      release-version: '+expr('steps.admission.outputs.release_version')+'\n      baseline-sha: '+expr('steps.admission.outputs.baseline_sha')+'\n      baseline-version: '+expr('steps.admission.outputs.baseline_version')+'\n');
  y=once(y,'          GITHUB_TOKEN: '+expr('github.token')+'\n        run: node verification/release-attestation-workflow/run-live-build-gate.mjs 5afaad0fb816299fc5002800ace8197937e98d4d 0.14.106 0.14.110',
    '          GITHUB_TOKEN: '+expr('github.token')+'\n          MANGA_RELEASE_AUTOMATION_ENABLED: '+expr('vars.MANGA_RELEASE_AUTOMATION_ENABLED')+'\n        run: node verification/release-auto-publisher/run-automatic-build-gate.mjs');
  y=once(y,'      github.run_attempt == 1 && needs.build.outputs.run-id == github.run_id &&',
    "      github.run_attempt == 1 && vars.MANGA_RELEASE_AUTOMATION_ENABLED == 'true' && needs.build.outputs.run-id == github.run_id &&");
  // The original manual environment is preserved in the live workflow only.
  // Automatic signer has no Pages credential; repository flag remains
  // disabled until explicit one-time activation of the reviewed workflow.
  y=once(y,'    environment: release-attestation-approval\n','');
  y=once(y,'      - name: Re-observe exact push CI and same-run artifact after environment approval','      - name: Re-observe exact push CI and same-run artifact before automatic signing');
  y=once(y,'          SOURCE_SHA: '+expr('needs.build.outputs.source-sha')+'\n          SOURCE_TREE:', '          RELEASE_VERSION: '+expr('needs.build.outputs.release-version')+'\n          SOURCE_SHA: '+expr('needs.build.outputs.source-sha')+'\n          SOURCE_TREE:');
  y=once(y,"          try { await runSignerObservation(process.env,fixedGithubRead(process.env.GITHUB_TOKEN),'0.14.110');",[
    "          // The publisher may not exist yet; validate any enumerated third job before projection.",
    "          const get=fixedGithubRead(process.env.GITHUB_TOKEN);",
    ...projectSignerJobs.toString().replaceAll('\r\n','\n').split('\n').map(line=>'          '+line),
    "          const projected=projectSignerJobs(get,process.env);",
    "          try { await runSignerObservation(process.env,projected,process.env.RELEASE_VERSION);"
  ].join('\n'));
  y+=[
    '  publish:',
    '    needs: [build, attest]',
    '    if: >-',
    "      needs.build.result == 'success' && needs.attest.result == 'success' &&",
    "      vars.MANGA_RELEASE_AUTOMATION_ENABLED == 'true' && github.event_name == 'push' &&",
    "      github.repository_id == '1469579118' && github.event.repository.private == false &&",
    "      github.ref == 'refs/heads/fork-main' && github.ref_protected == true &&",
    '      github.run_attempt == 1 && needs.build.outputs.run-id == github.run_id &&',
    '      needs.build.outputs.run-attempt == github.run_attempt && needs.build.outputs.source-sha == github.sha',
    '    environment: manga-release-production',
    '    runs-on: ubuntu-24.04',
    '    timeout-minutes: 15',
    '    permissions:',
    '      contents: read',
    '      actions: read',
    '      attestations: read',
    '    steps:',
    '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    '        with:',
    '          ref: '+expr('github.sha'),
    '          persist-credentials: false',
    '          fetch-depth: 0',
    '      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
    '        with:',
    "          node-version-file: '.node-version'",
    '          package-manager-cache: false',
    '      - name: Credential-free locked publisher toolchain',
    '        run: |',
    '          python3 -B verification/release-auto-publisher/install-gh.py --target "$RUNNER_TEMP/manga-release-toolchain"',
    '          "$RUNNER_TEMP/manga-release-toolchain/gh_2.108.0_linux_amd64/bin/gh" --version',
    '          npm ci --prefix verification/release-auto-publisher/uploader --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org/',
    '          node verification/release-auto-publisher/uploader/check.mjs',
    '      - name: Download exact same-run transport without extraction',
    '        uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
    '        with:',
    '          artifact-ids: '+expr('needs.build.outputs.artifact-id'),
    '          path: '+expr('runner.temp')+'/release-auto-download',
    '          skip-decompress: true',
    '          digest-mismatch: error',
    '      - name: Verify exact prior and current subjects, publish once, observe or fail closed',
    '        env:',
    '          GITHUB_TOKEN: '+expr('github.token'),
    '          GH_TOKEN: '+expr('github.token'),
    '          CLOUDFLARE_API_TOKEN: '+expr('secrets.CLOUDFLARE_API_TOKEN'),
    '          MANGA_RELEASE_AUTOMATION_ENABLED: '+expr('vars.MANGA_RELEASE_AUTOMATION_ENABLED'),
    '          MANGA_RELEASE_PRODUCTION_ENABLED: '+expr('vars.MANGA_RELEASE_PRODUCTION_ENABLED'),
    ...[['BASELINE_SHA','baseline-sha'],['BASELINE_VERSION','baseline-version'],['RELEASE_VERSION','release-version'],
      ['SOURCE_SHA','source-sha'],['SOURCE_TREE','source-tree'],['ARTIFACT_ID','artifact-id'],
      ['TRANSPORT_SHA','transport-sha'],['SUBJECT_SHA','subject-sha'],['BUILD_RUN_ID','run-id'],['BUILD_ATTEMPT','run-attempt'],
      ['UBUNTU_RUN','ubuntu-run'],['UBUNTU_ATTEMPT','ubuntu-attempt'],['UBUNTU_JOB','ubuntu-job'],
      ['WINDOWS_RUN','windows-run'],['WINDOWS_ATTEMPT','windows-attempt'],['WINDOWS_JOB','windows-job']]
      .map(([key,v])=>'          '+key+': '+expr('needs.build.outputs.'+v)),
    '        run: node verification/release-auto-publisher/live-publisher.mjs',
    ''
  ].join('\n');
  return y;
}
// Preserve the independently pinned pre-receipt generator as historical proof.
// Generate only the reviewed receipt suffix and narrowly disclosed permission
// changes; no active workflow bytes are read as source for this generation.
export function generateAutomaticCandidate(){
  let y=generateAutomaticBeforeReceipt();
  y=once(y,'      attestations: read\n    steps:',[
    '      attestations: write # includes read; separately approved only',
    '      id-token: write # job-wide; separate owner approval required',
    '    steps:',
  ].join('\n'));
  y+=[
    '      - name: Create exact served baseline receipt after verified publish',
    "        if: success() && vars.MANGA_RELEASE_RECEIPT_ENABLED == 'true'",
    '        env:',
    '          MANGA_RELEASE_RECEIPT_ENABLED: '+expr('vars.MANGA_RELEASE_RECEIPT_ENABLED'),
    '          GITHUB_TOKEN: '+expr('github.token'),
    ...[['BASELINE_SHA','baseline-sha'],['BASELINE_VERSION','baseline-version'],['RELEASE_VERSION','release-version'],
      ['SOURCE_SHA','source-sha'],['SOURCE_TREE','source-tree'],['ARTIFACT_ID','artifact-id'],
      ['TRANSPORT_SHA','transport-sha'],['SUBJECT_SHA','subject-sha'],['BUILD_RUN_ID','run-id'],['BUILD_ATTEMPT','run-attempt']]
      .map(([key,v])=>'          '+key+': '+expr('needs.build.outputs.'+v)),
    '        run: node verification/release-github-releases/receipt-run.mjs',
    '      - name: Attest served baseline receipt only',
    "        if: success() && vars.MANGA_RELEASE_RECEIPT_ENABLED == 'true'",
    '        uses: actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6',
    '        with:',
    '          subject-path: '+expr('runner.temp')+'/served-baseline-receipt/served-baseline-receipt.json',
    '      - name: Retain immutable served baseline receipt',
    "        if: success() && vars.MANGA_RELEASE_RECEIPT_ENABLED == 'true'",
    '        uses: actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a',
    '        with:',
    '          name: release-served-baseline-receipt',
    '          path: '+expr('runner.temp')+'/served-baseline-receipt/served-baseline-receipt.json',
    '          if-no-files-found: error',
    '          retention-days: 1',
    '          include-hidden-files: false',
    '          overwrite: false',
    '          archive: true',
    ''
  ].join('\n');
  return y;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
const result=generateAutomaticCandidate(),file=new URL('../../.github/workflows/release-attestation.yml',import.meta.url);
if(process.argv[2]==='--write')writeFileSync(file,result);
else if(process.argv[2]==='--check'){
  if(readFileSync(file,'utf8').replaceAll('\r\n','\n')!==result)throw Error('Dormant workflow generation drift');
  console.log('Dormant workflow exact; activation variables required');
}else throw Error('Use --write or --check');
}
