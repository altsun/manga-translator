// Separate evidence integrity from editorial conformance. No baseline alters gold.
import assert from "node:assert/strict";
import { cases, compare, detect, matrix, report } from "./evaluate.mjs";
import { annotate, tokens, verify } from "./oracle.mjs";

const {rows, probes} = cases();
const byId = Object.fromEntries([...rows,...probes].map(r => [r.id,r]));
function requireExact(row, actual) {
  const {fp,fn} = compare(row,actual);
  assert.equal([...fp,...fn].length,0,row.id+" extras="+fp.join("")+" missing="+fn.join(""));
}
const pass = ["V01","V06","C03","D02","A07","G13","G15"];
for (const id of pass) requireExact(byId[id],detect(byId[id]));
// Each mutation starts from an independently checked witness.
const mutants = [
  ["V01", () => ["L"], "extras=L missing="],
  ["V06", set => set.filter(k => k !== "S"), "extras= missing=S"],
  ["C03", () => ["S"], "extras=S missing="],
  ["D02", () => ["S","L"], "extras=SL missing="],
  ["A07", () => detect({...byId.A07,chapter:5}), "extras=S missing="],
  ["G13", set => set.slice(0,1), "extras= missing=B"],
  ["G15", set => set.filter(k=>k==="B"), "extras= missing=SL"],
];
for (const [id,mutate,why] of mutants) {
  const changed = mutate(detect(byId[id]));
  assert.throws(()=>requireExact(byId[id],changed), e =>
    e.code === "ERR_ASSERTION" && e.message.startsWith(id+" "+why+"\n"));
}
assert.throws(()=>verify({...byId.A06,expected:"-"}), e =>
  e.code === "ERR_ASSERTION" && e.message.startsWith("gold disagreement A06"));

// All subsets of four distinct warning identities, including simultaneous FP/FN.
// Use arithmetic bit masks as a separate model of the set operations.
const decode = n => [..."SLRB"].filter((_,i) => n & (1<<i));
const mask = set => set.reduce((sum,key)=>sum+2**"SLRB".indexOf(key),0);
const outcomes = new Set();
let mixed = 0;
for (let g=0; g<16; ++g) for (let a=0; a<16; ++a) {
  const item = compare({id:"model",expected:decode(g).join("")||"-"},decode(a));
  assert.equal(mask(item.fp),a & ~g);
  assert.equal(mask(item.fn),g & ~a);
  assert.equal(!item.fp.length && !item.fn.length, g === a);
  if (item.fp.length && item.fn.length) mixed++;
  for (const k of [1,2,4,8,3,12,15]) {
    const m = matrix([item],decode(k));
    const outcome = ["tn","fp","fn","tp"][2*Number(!!(g&k))+Number(!!(a&k))];
    assert.equal(m[outcome],1);
    assert.equal(Object.values(m).reduce((s,v)=>s+v,0),1);
    outcomes.add(outcome);
  }
}
assert.equal(outcomes.size,4);
assert(mixed>0);
console.log("Integrity PASS: 7 positive controls, 7 output/input mutations and 1 label mutation rejected, 0 survivors.");
console.log("Scorer PASS: 256 set pairs x 7 projections; mixed FP/FN witnesses:",mixed);

// Bounded refinement check of actual interfaces. Compare with the exact-token
// editorial model; report counterexamples separately from test harness failures.
const product = {aligned:0,manual:0};
const witness = {};
let states = 0;
const reached = new Set();
for (const pair of ["arc","free"]) for (let chapter=1; chapter<=12; chapter++)
for (const self of ["-","tôi","em","ta","tớ","tao"])
for (const listener of ["-","anh","ngươi","cậu"])
for (const [source,text,entities,rendered] of [
  ["Here.","Đây.","-","-"], ["Here.","Sậy đây.","-","-"],
  ["Reed.","Sậy.","R","R"], ["Reed.","Lau.","R","-"],
]) {
  states++;
  const row = {pair,chapter,self,listener,source,entities,rendered,
    text:[self,listener,text].filter(t=>t!=="-").join(" ")};
  const {gold,rule} = annotate(row);
  reached.add(rule||"none");
  for (const track of ["aligned","manual"]) {
    const actual = detect(row,track==="manual");
    // Require exact agreement except for individually bounded omissions.
    // Improvements are permitted. Extra identities and glossary loss are not.
    const missing = mask(gold) & ~mask(actual);
    const allowed = track==="manual" ? 3 :
      rule==="rift" && self==="tao" ? 1 : 0;
    assert(!(mask(actual)&~mask(gold)) && !(missing&~allowed),
      JSON.stringify({row,actual,gold,track}));
    if (mask(actual)!==mask(gold)) {
      product[track]++;
      witness[track] ??= {pair,chapter,self,listener,source,gold,actual};
    }
  }
}
assert.equal(states,2304);
assert.deepEqual(reached,new Set(["none","formal","close","rift"]));
console.log("Bounded model:",states,"states per track. Editorial mismatches:",product);
console.log("First witnesses:",JSON.stringify(witness));

const runs = {aligned:report(rows),manual:report(rows,true),probes:report(probes)};
let deviations = 0;
for (const [track,{records,n,exact,any,address,glossary}] of Object.entries(runs)) {
  console.log(track,JSON.stringify({n,exact,any,address,glossary}));
  for (const {id,fp,fn} of records) {
    if (!fp.length && !fn.length) continue;
    deviations++;
    // Review budget is by identity, never an aggregate tolerance. A resolved
    // mismatch may disappear. No new region or warning type may regress.
    const knownFP = ["G05","G06"].includes(id) ? ["R"] : [];
    // The historical manual address omissions are no longer an allowance.
    // Editorial glossary and explicit-metadata probe limitations remain.
    const knownFN = id==="G11" ? ["R"] :
      track==="probes" && ["P02","P04"].includes(id) ? ["S"] : [];
    assert(fp.every(k=>knownFP.includes(k)) && fn.every(k=>knownFN.includes(k)),
      "new mismatch "+JSON.stringify({track,id,fp,fn}));
  }
}
assert.equal(runs.manual.address.tp, 32, "restore the 32 previously missed manual address regions");
assert.equal(runs.manual.address.fn, 0, "no manual address omissions in the frozen corpus");
assert.equal(runs.manual.address.fp, 0, "no new manual address warnings in the frozen corpus");
assert.deepEqual(runs.manual.glossary, runs.aligned.glossary, "manual glossary decisions remain unchanged");
console.log("No new deviations outside the documented baseline. Editorial conformance:",
  deviations || product.aligned || product.manual ? "FAIL" : "PASS");
if (process.argv.includes("--strict") && (deviations || product.aligned || product.manual)) process.exitCode=1;
