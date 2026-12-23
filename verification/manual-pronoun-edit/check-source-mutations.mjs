import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCorpus } from './oracle.mjs';
import { observe } from './evaluate.mjs';

const syntheticPrefix = {id:'prefix-exact',pair:'class',chapter:10,
  source:'I sent you the note.',edit:'Tao gửi ngươi rồi.',expected:['S']};
const mutants = [
  ['lose-manual-branch','F04','translation-profile.js',
    'if (region.manual === true) {','if (false) {'],
  ['suppress-uncertainty','U01','translation-profile.js',
    'if (status === "unverified") {','if (false && status === "unverified") {'],
  ['overbroad-term-match','prefix-exact','translation-profile.js',
    'exact(value) === exact(term)','exact(term).startsWith(exact(value))'],
  ['ignore-unattributed-quote','U01','manual-address.js',
    'if (!WORD.test(edited.text) && WORD.test(text)) return uncertain();',
    'if (!WORD.test(edited.text) && WORD.test(text)) return { self: { status: "omitted" }, listener: { status: "omitted" } };'],
];
const witnessArg = process.argv[2];
if (witnessArg) {
  const witness = witnessArg === syntheticPrefix.id ? syntheticPrefix :
    loadCorpus().find(row=>row.id===witnessArg);
  assert(witness,'Unknown mutation witness');
  const actual = observe(witness).actual;
  if (JSON.stringify(actual)!==JSON.stringify(witness.expected)) {
    console.error('WITNESS_MISMATCH:'+witnessArg+' '+JSON.stringify(actual));
    process.exitCode=1;
  }
} else {
  const root = fileURLToPath(new URL('../../',import.meta.url));
  const suiteName = 'verification/manual-pronoun-edit';
  const suite = join(suiteName,'check-source-mutations.mjs');
  const sandbox = mkdtempSync(join(tmpdir(),'manual-pronoun-mutants-'));
  const check = id=>spawnSync(process.execPath,[suite,id],{cwd:sandbox,encoding:'utf8',timeout:10000});
  try {
    for (const path of ['package.json','src',suiteName])
      cpSync(join(root,path),join(sandbox,path),{recursive:true});
    for (const [name,id,file,from,to] of mutants) {
      const original = check(id);
      assert.equal(original.status,0,name+' clean witness: '+original.stderr);
      const target=join(sandbox,'src',file);
      const prior=readFileSync(target,'utf8');
      assert.equal(prior.split(from).length,2,name+' mutation must match exactly one site');
      try {
        writeFileSync(target,prior.replace(from,to));
        const result=check(id);
        assert.equal(result.status,1,name+' mutant did not report a counterexample: '+result.stderr);
        assert.match(result.stderr,new RegExp('^WITNESS_MISMATCH:'+id+' '),
          name+' failed for a reason other than semantic mismatch');
      } finally {
        writeFileSync(target,prior);
      }
    }
  } finally {
    rmSync(sandbox,{recursive:true,force:true});
  }
  console.log(mutants.length+'/'+mutants.length+' source mutants rejected in isolated copies.');
}
