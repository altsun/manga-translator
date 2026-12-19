import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
const root = mkdtempSync(join(tmpdir(), "mt-rollback-mutants-"));
const verifier = fileURLToPath(new URL("./check.mjs", import.meta.url));
const original = readFileSync(new URL("../../scripts/prepare-rollback.mjs", import.meta.url), "utf8")
  .replace('"./vendor-assets.mjs"', JSON.stringify(new URL("../../scripts/vendor-assets.mjs", import.meta.url).href))
  .replace('"../src/browser-deps.js"', JSON.stringify(new URL("../../src/browser-deps.js", import.meta.url).href));
const mutations = [
  ["conflict", "original.includes(target) && digest(join(base, target)) !== manifest[name]", "false", /Conflicting/],
  ["ignore existing output", "mkdirSync(dest);", "mkdirSync(dest, {recursive:true});", /EEXIST/],
  ["omit notice", "readdirSync(vendor).includes(name) && !Object.hasOwn(manifest, name)", "false", /companion/],
  ["ignore incomplete manifest", "required.some(name => !Object.hasOwn(manifest, name))", "false", /Incomplete/],
];
try {
  for (const [name,before,after,diagnostic] of mutations) {
    assert.ok(original.includes(before),name);
    const mutant = join(root, name+".mjs");
    writeFileSync(mutant, original.replace(before, after));
    const run = spawnSync(process.execPath,[verifier],{encoding:"utf8",env:{...process.env,ROLLBACK_VERIFIER_MODULE:mutant},timeout:15000});
    assert.ifError(run.error);
    assert.equal(run.status,1,name+" unexpectedly passed");
    assert.match(run.stderr,/AssertionError/,name+" must fail the assertion, not crash on load");
    assert.match(run.stderr,diagnostic,name+" must fail the intended assertion");
  }
  console.log("Four targeted rollback verifier mutants rejected.");
} finally {rmSync(root,{recursive:true,force:true})}
