import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
const root = mkdtempSync(join(tmpdir(), "mt-rollback-mutants-"));
const verifier = fileURLToPath(new URL("./check.mjs", import.meta.url));
const original = readFileSync(new URL("../../scripts/prepare-rollback.mjs", import.meta.url), "utf8");
const mutations = [
  ["conflict", "original.includes(target) && digest(join(base, target)) !== manifest[name]", "false", /Conflicting/],
  ["ignore existing output", "mkdirSync(dest);", "mkdirSync(dest, {recursive:true});", /EEXIST/],
  ["omit notice", "activeNames.includes(name) && !Object.hasOwn(manifest, name)", "false", /companion/],
  ["ignore incomplete manifest", "required.some(name => !Object.hasOwn(manifest, name))", "false", /Incomplete/],
  ["case-sensitive only", "const folded = path.toLowerCase();", "const folded = path;", /Case-alias/],
  ["misspelled output on disk", "const written = files(dest);", 'mkdirSync(join(dest, "unexpected")); copyFileSync(join(base, "index.html"), join(dest, "unexpected", "asset")); const written = files(dest);', /Output file paths differ/],
  ["drifted historical pin", '"jszip-3.10.2-jszip.min.js"', '"jszip-4.0.0-jszip.min.js"', /Incomplete/],
];
try {
  for (const [name,before,after,diagnostic] of mutations) {
    assert.ok(original.includes(before),name);
    const mutant = join(root, name+".mjs");
    writeFileSync(mutant, original.replace(before, after));
    const run = spawnSync(process.execPath,[verifier],{encoding:"utf8",env:{...process.env,ROLLBACK_VERIFIER_MODULE:mutant},timeout:15000});
    assert.ifError(run.error);
    assert.equal(run.status,1,name+" unexpectedly passed");
    assert.doesNotMatch(run.stderr,/ERR_MODULE_NOT_FOUND|SyntaxError/,name+" must exercise the verifier");
    // For failing positive witnesses, the intended implementation guard may
    // throw directly; the matched diagnostic must be specific to this mutant.
    assert.match(run.stderr,diagnostic,name+" must fail the intended assertion");
  }
  console.log(`${mutations.length} targeted rollback verifier mutants rejected.`);
} finally {rmSync(root,{recursive:true,force:true})}
