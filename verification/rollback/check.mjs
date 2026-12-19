import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
const moduleUrl = process.env.ROLLBACK_VERIFIER_MODULE
  ? pathToFileURL(process.env.ROLLBACK_VERIFIER_MODULE)
  : new URL("../../scripts/prepare-rollback.mjs", import.meta.url);
const { prepareRollback } = await import(moduleUrl);

// The operator contract (not generated from the implementation).
const targets = [
  "jszip-3.10.2-jszip.min.js", "tesseract.js-7.0.0-tesseract.min.js",
  "tesseract.js-7.0.0-worker.min.js", "jszip-3.10.2-LICENSE.txt",
  "tesseract.js-7.0.0-LICENSE.txt",
];
const sha = value => createHash("sha256").update(value).digest("hex");
const root = mkdtempSync(join(tmpdir(), "mt-rollback-"));
const old = join(root, "base"), active = join(root, "active"), output = join(root, "new");
mkdirSync(old); mkdirSync(active); mkdirSync(join(old,"src")); mkdirSync(join(active,"vendor"));
const originals = {"index.html":"original html","_headers":"original headers","src/main.js":"original main"};
for (const [path, bytes] of Object.entries(originals)) writeFileSync(join(old,path),bytes);
const manifest = Object.fromEntries(targets.map(n=>[n,sha("trusted:"+n)]));
for(const n of targets) writeFileSync(join(active,"vendor",n),"trusted:"+n);
writeFileSync(join(active,"vendor","excluded.js"),"never copy");
function checkOutput(extra = []) {
  assert.deepEqual(readdirSync(output).sort(), ["_headers","index.html","src","vendor"]);
  assert.deepEqual(readdirSync(join(output,"vendor")).sort(), [...targets,...extra].sort());
  for(const [p,v] of Object.entries(originals)) assert.equal(readFileSync(join(output,p),"utf8"),v);
  for(const n of targets) assert.equal(sha(readFileSync(join(output,"vendor",n))),manifest[n]);
}
let pass=0, fail=0, caseControls=0;
const absentOutput = () => assert.ok(!existsSync(output), "a rejected input must not leave a publishable artifact");
const place = (container, name, bytes) => writeFileSync(join(container, name), bytes);
try {
  // Exhaust all 3^3 states of previous presence (absent, matching, conflicting)
  // of the three executable URLs. Independent acceptance = no conflicting bytes.
  for(let mask=0;mask<27;mask++){
    rmSync(join(old,"vendor"),{recursive:true,force:true});mkdirSync(join(old,"vendor"));
    let c=mask, conflict=false;
    for(const n of targets.slice(0,3)){
      const digit=c%3;c=Math.floor(c/3);
      if(digit)writeFileSync(join(old,"vendor",n),digit===1?"trusted:"+n:"conflict");
      conflict ||= digit===2;
    }
    if(conflict){assert.throws(()=>prepareRollback(old,active,output,manifest),/Conflicting/);assert.ok(!existsSync(output));fail++}
    else{prepareRollback(old,active,output,manifest);checkOutput();rmSync(output,{recursive:true});pass++}
  }
  rmSync(join(old,"vendor"),{recursive:true,force:true});
  for(const n of targets){
    const incomplete={...manifest};delete incomplete[n];
    assert.throws(()=>prepareRollback(old,active,output,incomplete),/Incomplete/);
    assert.throws(()=>prepareRollback(old,active,output,{...manifest,[n]:"0".repeat(64)}),/checksum/);
    assert.ok(!existsSync(output));
  }
  assert.throws(()=>prepareRollback(old,active,output,{...manifest,"../evil":"0".repeat(64)}),/unrecognized/);
  // Independently enumerate representative spellings. Case-mismatched path
  // controls execute on a case-sensitive host too, not just under Windows.
  for (const alias of ["Vendor", "VENDOR", "venDoR"]) {
    const dir = join(old, alias);
    mkdirSync(dir);
    assert.throws(() => prepareRollback(old,active,output,manifest), /Case-alias/);
    absentOutput();caseControls++;
    place(dir, "static.txt", "older bytes");
    assert.throws(() => prepareRollback(old,active,output,manifest), /Case-alias/);
    absentOutput();caseControls++;
    assert.equal(readFileSync(join(dir,"static.txt"),"utf8"),"older bytes");
    rmSync(dir,{recursive:true});
  }
  mkdirSync(join(old,"vendor"));
  const alias = targets[0].toUpperCase();
  place(join(old,"vendor"), alias, "trusted:"+targets[0]);
  assert.throws(() => prepareRollback(old,active,output,manifest), /Case-alias/);
  absentOutput();caseControls++;
  assert.equal(readFileSync(join(old,"vendor",alias),"utf8"),"trusted:"+targets[0]);
  rmSync(join(old,"vendor"),{recursive:true});
  rmSync(join(active,"vendor",targets[0]));
  place(join(active,"vendor"), alias, "trusted:"+targets[0]);
  assert.throws(() => prepareRollback(old,active,output,manifest), /Case-alias/);
  absentOutput();caseControls++;
  rmSync(join(active,"vendor",alias));
  place(join(active,"vendor"), targets[0], "trusted:"+targets[0]);
  const companion=targets[1]+".LICENSE.txt";
  writeFileSync(join(active,"vendor",companion),"notice");
  assert.throws(()=>prepareRollback(old,active,output,manifest),/companion/);
  prepareRollback(old,active,output,{...manifest,[companion]:sha("notice")});checkOutput([companion]);
  assert.equal(readFileSync(join(output,"vendor",companion),"utf8"),"notice");
  assert.throws(()=>prepareRollback(old,active,output,manifest));
  rmSync(output,{recursive:true});rmSync(join(active,"vendor",companion));
  prepareRollback(old,active,output,manifest); checkOutput();
  assert.throws(()=>prepareRollback(old,active,output,manifest), {code:"EEXIST"});
  checkOutput();rmSync(output,{recursive:true});
  assert.throws(()=>prepareRollback(old,active,join(old,"nested"),manifest),/separate/);
  if(process.platform!=="win32"){
    symlinkSync(join(old,"index.html"),join(old,"alias"));
    assert.throws(()=>prepareRollback(old,active,output,manifest),/Non-regular/);
    rmSync(join(old,"alias"));
  }
  absentOutput();
  // Execute the operator's CLI in a directory with no browser-deps/vendor-
  // assets modules. The historical artifact is self-contained even if the
  // currently installed browser package versions change in later releases.
  const standalone = join(root,"standalone.mjs");
  const manifestFile = join(root,"manifest.json");
  writeFileSync(standalone,readFileSync(moduleUrl));
  writeFileSync(manifestFile,JSON.stringify(manifest));
  const cli = spawnSync(process.execPath,[standalone,old,active,output,manifestFile],{encoding:"utf8",timeout:15000});
  assert.ifError(cli.error);
  assert.equal(cli.status,0, `historical CLI should work independently: ${cli.stderr}`);
  assert.equal(JSON.parse(cli.stdout).retained, targets.length);
  checkOutput();
  console.log(JSON.stringify({states:27,knownValid:pass,knownInvalid:fail,missingHashRejections:5,wrongHashRejections:5,caseControls,otherControls:"unknown name, missing notice, existing output, nested output, symlink, standalone historical CLI",result:"PASS"}));
}finally{rmSync(root,{recursive:true,force:true})}
