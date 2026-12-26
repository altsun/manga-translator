// Deterministic static generation. Runtime signer executes only inline reviewed
// text, never imports a candidate checkout or dynamically fetched code.
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r\n','\n');
const expr=s=>'$'+'{{ '+s+' }}';
const once=(s,from,to)=>{
  if(s.split(from).length!==2)throw Error('Expected exactly one template anchor');
  return s.replace(from,()=>to);
};
function embed(name,fn,imports=[]){
  let code=read(name);
  for(const line of imports)code=once(code,line+'\n','');
  code=once(code,'export '+(fn==='fixedGithubRead'?'':'async ')+'function '+fn,' '+(fn==='fixedGithubRead'?'':'async ')+'function '+fn);
  if(/^\s*(?:import|export)\b/mu.test(code))throw Error('Unexpected module boundary');
  return 'const '+fn+' = (()=>{\n'+code+'\nreturn '+fn+';\n})();';
}
export function generateLiveWorkflow(){
  const transports=embed('./official-github-read.mjs','fixedGithubRead');
  const ci=embed('./signer-ci-binding.mjs','recheckSignerCi');
  const artifact=embed('./live-artifact-binding.mjs','observeBuildArtifact');
  const gate=embed('./signer-observation-gate.mjs','runSignerObservation',[
    "import {recheckSignerCi} from './signer-ci-binding.mjs';",
    "import {observeBuildArtifact} from './live-artifact-binding.mjs';",
  ]);
  const program=[transports,ci,artifact,gate,
    "try { await runSignerObservation(process.env,fixedGithubRead(process.env.GITHUB_TOKEN),'0.14.110');",
    "console.log('Exact CI and artifact metadata observed; no additional authority.'); }",
    "catch { console.error('Signer observation refused.'); process.exitCode=1; }",
  ].join('\n');
  let yaml=read('./candidate.yml');
  yaml=once(yaml,'# REVIEW CANDIDATE ONLY. This file deliberately lives outside .github/workflows.\n# The activation barrier is a real failure, not a skipped success.','# Generated: node verification/release-attestation-workflow/generate-live-workflow.mjs\n# Single-release attestation only; no publication or deployment.');
  yaml=once(yaml,'    timeout-minutes: 8\n    permissions:\n      contents: read','    timeout-minutes: 18\n    permissions:\n      contents: read\n      actions: read');
  yaml=once(yaml,'    timeout-minutes: 5\n    permissions:\n      contents: read','    timeout-minutes: 8\n    permissions:\n      contents: read\n      actions: read');
  const keys=['source-tree','ubuntu-run','ubuntu-attempt','ubuntu-job','windows-run','windows-attempt','windows-job'];
  yaml=once(yaml,'    outputs:\n','    outputs:\n'+keys.map(k=>'      '+k+': '+expr('steps.admission.outputs.'+k.replaceAll('-','_'))).join('\n')+'\n');
  yaml=once(yaml,'      - name: Activation HOLD (no verified live release admission adapter)\n        run: exit 1\n','');
  yaml=once(yaml,'          fetch-depth: 2','          fetch-depth: 0');
  yaml=once(yaml,'      - name: Build locked static output',[
    '      - name: Qualify exact version-only protected source and push CI',
    '        id: admission',
    '        env:',
    '          GITHUB_TOKEN: '+expr('github.token'),
    '        run: node verification/release-attestation-workflow/run-live-build-gate.mjs 5afaad0fb816299fc5002800ace8197937e98d4d 0.14.106 0.14.110',
    '      - name: Build locked static output',
  ].join('\n'));
  const names=['source-sha','source-tree','artifact-id','transport-sha','run-id','run-attempt',...keys.slice(1)];
  const envNames=['SOURCE_SHA','SOURCE_TREE','ARTIFACT_ID','TRANSPORT_SHA','BUILD_RUN_ID','BUILD_ATTEMPT',...keys.slice(1).map(k=>k.toUpperCase().replaceAll('-','_'))];
  yaml=once(yaml,'      - name: Activation HOLD (owner review environment not independently verified)\n        run: exit 1',[
    '      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
    '        with:',
    "          node-version: '24.22.3'",
    '          package-manager-cache: false',
    '      - name: Re-observe exact push CI and same-run artifact after environment approval',
    '        env:',
    '          GITHUB_TOKEN: '+expr('github.token'),
    ...names.map((key,i)=>'          '+envNames[i]+': '+expr('needs.build.outputs.'+key)),
    '        run: |',
    "          node --input-type=module <<'SIGNER_OBSERVE'",
    ...program.split('\n').map(line=>line?'          '+line:''),
    '          SIGNER_OBSERVE',
  ].join('\n'));
  return yaml;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const target=new URL('../../.github/workflows/release-attestation.yml',import.meta.url);
  const expected=generateLiveWorkflow();
  if(process.argv[2]==='--check'){
    if(readFileSync(target,'utf8').replaceAll('\r\n','\n')!==expected)throw Error('Workflow generation drift');
    console.log('Generated workflow exact');
  }else if(process.argv.length===2){
    writeFileSync(target,expected);
  }else throw Error('Unexpected argument');
}
