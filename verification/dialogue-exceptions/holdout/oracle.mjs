// Known answers are written in corpus.psv. Independently cross-check them from
// speech-role annotations and aligned named entities, never from string matches.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const read = name => readFileSync(new URL(name, import.meta.url), "utf8");
export const policy = JSON.parse(read("policy.json"));
export const tokens = s => s === "-" ? [] : [...s];
const roles = {
  home: ["child","con","mẹ"], parent: ["mother","mẹ","con"],
  class: ["school","em","thầy"], coach: ["mentor","thầy","em"],
  friend: ["peers","tớ","cậu"], kin: ["grand","cháu","bà"],
  work: ["chief","tôi","sếp"], soft: [], free: [],
};
export function reference(pair, ch) {
  if (pair !== "arc") return roles[pair];
  if ([3,4,5].includes(ch)) return ["formal","tôi","anh"];
  if ([6,7,8].includes(ch)) return ["close","em","anh"];
  if (ch >= 10) return ["rift","ta","ngươi"];
  return [];
}
export function annotate(row) {
  const [rule, self, listener] = reference(row.pair, row.chapter);
  const gold = [];
  if (self && row.self !== "-" && row.self !== self) gold.push("S");
  if (listener && row.listener !== "-" && row.listener !== listener) gold.push("L");
  for (const term of ["R","B"]) {
    if (row.entities.includes(term) && !row.rendered.includes(term)) gold.push(term);
  }
  return { rule, gold };
}
export function verify(row) {
  assert(Object.hasOwn(policy.pairs, row.pair));
  assert(Number.isInteger(row.chapter) && row.chapter > 0);
  assert(row.text && row.source && row.note);
  for (const term of [row.self,row.listener]) {
    assert(term === "-" || row.text.toLowerCase().includes(term));
  }
  for (const field of [row.entities, row.rendered]) assert(/^(?:-|R|B|RB|O)$/.test(field));
  for (const term of tokens(row.rendered)) assert(row.entities.includes(term));
  const { gold } = annotate(row);
  assert.deepEqual(tokens(row.expected), gold, "gold disagreement " + row.id);
}
export function loadCases() {
  for (const name of ["corpus.psv", "policy.json", "oracle.mjs"]) {
    const digest = createHash("sha256").update(read(name).replaceAll("\r\n","\n")).digest("hex");
    assert.equal(digest, JSON.parse(read("freeze.json"))[name], "freeze mismatch " + name);
  }
  const [header,...lines] = read("corpus.psv").trimEnd().split(/\r?\n/);
  const fields = header.split("|");
  const rows = lines.map(line => {
    const values = line.split("|");
    assert.equal(values.length,fields.length);
    const row = Object.fromEntries(fields.map((k,i) => [k,values[i]]));
    row.chapter = Number(row.chapter);
    verify(row);
    return row;
  });
  assert.deepEqual(rows.map(r => r.id), [..."VCDAG"].flatMap(prefix =>
    Array.from({length:16}, (_,i) => prefix + String(i+1).padStart(2,"0"))));
  assert.equal(new Set(rows.map(r => JSON.stringify([r.pair,r.chapter,r.source,r.text]))).size, rows.length);
  return rows;
}
