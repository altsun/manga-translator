import assert from "node:assert/strict";
import fs from "node:fs";
import { markCleanupRetry, needsAutomation, processAutomaticPage } from "../../src/automation.js";
import { originalPage } from "../../src/page-policy.js";
const restore = page => ({ ...page, regions: structuredClone(page.regions) });
const page = () => ({imageBlob: new Blob(["fixture"]), cleanBlob: null,
  regions:[{source:"fixture", text:"Dịch", style:{eraseMode:"auto"}}]});
let states = 0;
for (const pending of [false,true]) for (const keep of [false,true])
for (const incomplete of [false,true]) for (const clean of [false,true])
for (const intent of [undefined,false,true,1,"true"]) {
  const p=page();
  Object.assign(p,{pending,keepOriginal:keep,cleanBlob:clean?new Blob(["clean"]):null,cleanupRetryPending:intent});
  if(incomplete)p.regions[0].text="";
  assert.equal(needsAutomation(restore(p)), !(pending||keep||(!incomplete&&(clean||intent!==true))));
  states++;
}
const p=page(), before=restore(p);
p.regions[0].cleanupReview={status:"kept"};
markCleanupRetry(p);
const after=restore(p), old=new WeakSet([p]);
assert.equal(needsAutomation(restore(before)),false);
assert.equal(needsAutomation(restore(after)),true);
assert.equal(old.has(restore(p)),false);
const env={detect:()=>assert.fail(),ocr:()=>assert.fail(),translate:()=>assert.fail(),offline:true,needsKey:()=>false,isCurrent:()=>true};
assert.equal((await processAutomaticPage(after,{...env,cleanup:async()=>({failed:true})})).status,"failed");
assert.equal(needsAutomation(restore(after)),true);
assert.equal((await processAutomaticPage(after,{...env,cleanup:async x=>{x.cleanBlob=new Blob(["clean"]);return{processed:1}}})).status,"done");
assert.equal(needsAutomation(restore(after)),false);
assert(!Object.hasOwn(after,"cleanupRetryPending"));
assert(!Object.hasOwn(originalPage(p),"cleanupRetryPending"));
const main=fs.readFileSync(new URL("../../src/main.js",import.meta.url),"utf8");
const keep=main.split("async function keepCleanupReviewOriginal(region) {")[1].split("\n  } catch")[0];
const mutation=main.split("function applyCleanupReviewMutation(project, before, mutate) {")[1].split("\n}")[0];
assert.match(mutation,/recordSnapshot\(before\);\s*mutate\(\);\s*recordSnapshot\(cloneModel\(project\)\)/);
const commit=keep.split("applyCleanupReviewMutation(project, before, () => {")[1].split("\n    });")[0];
assert.equal(keep.match(/markCleanupRetry\(page\)/g).length,1);
assert.match(commit,/status: "kept"[\s\S]*markCleanupRetry\(page\)/);
assert.match(main,/pages: s\.pages\.map\(\(p\) => \(\{\s*\.\.\.p,/);
assert.match(main,/state\.pages = snap\.pages\.map\(\(p\) => \(\{\s*\.\.\.p,/);
console.log(`PASS: ${states} selection states; undo, redo, failure, success, reset and pre-fix identity-only control`);
