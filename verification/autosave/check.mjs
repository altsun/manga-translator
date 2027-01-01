import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSaveIndicator } from "../../src/save-indicator.js";

// Specification (history oracle): a current-editor library receipt is
// sufficient iff every edit/write request in this editor epoch precedes or is
// that acknowledged request. The last such commit is authoritative; an export
// and completed callbacks belonging to earlier epochs confer no receipt.
// The oracle operates on immutable event history, not implementation counters.
function expected(history) {
  const start = history.findLastIndex(e => e.type === "activate");
  const scope = history.slice(start + 1);
  const changes = scope.filter(e => e.type === "touch" || e.type === "begin");
  const starts = scope.filter(e => e.type === "begin");
  const exits = scope.filter(e => ["ok", "fail"].includes(e.type)
    && starts.some(s => s.id === e.id));
  const active = starts.filter(s => !exits.some(x => x.id === s.id));
  const latest = changes.at(-1);
  const ack = exits.some(e => e.type === "ok" && latest?.id === e.id
    && latest.type === "begin");
  // A failure remains until an acknowledgment covered all edits known at
  // its own completion, even if a subsequent edit opens a new dirty interval.
  const lastClean = scope.findLastIndex((e, i) => e.type === "ok"
    && scope.slice(0, i).findLast(x => x.type === "touch" || x.type === "begin")?.id === e.id);
  const error = exits.some(e => e.type === "fail" && scope.indexOf(e) > lastClean);
  const status = error ? "failed" : active.length ? "saving"
    : ack ? "saved" : changes.length ? "dirty" : "unconfirmed";
  return {
    status, unsaved: changes.length > 0 && !ack,
    retry: !active.length && changes.length > 0 && !ack,
  };
}

const p = {}, q = {};
const testError = Error("synthetic write refusal");
function verify(trace, factory = createSaveIndicator) {
  const observed = factory();
  const tickets = new Map();
  let project = p;
  const history = [];
  for (const event of trace) {
    history.push(event);
    switch (event.type) {
      case "activate":
        project = event.id === "other" ? q : p;
        observed.activate(project);
        for (const old of tickets.values()) assert.equal(observed.owns(old), false, "old epoch receipt");
        break;
      case "touch": observed.touch(project); break;
      case "begin": tickets.set(event.id, observed.begin(project)); break;
      case "ok": observed.settle(tickets.get(event.id)); break;
      case "fail": observed.settle(tickets.get(event.id), testError); break;
      case "export": break; // separate from library save; no receipt
    }
    const { status, unsaved, retry } = observed.view();
    assert.deepEqual({ status, unsaved, retry }, expected(history),
      JSON.stringify(history));
  }
}
const init = [{ type: "activate", id: "same" }];
function enumerate(trace, pending, remaining, factory) {
  verify(trace, factory);
  if (!remaining) return 1;
  const possibilities = [
    [{ type: "touch", id: "edit-" + trace.length }, pending],
    [{ type: "begin", id: trace.length }, [...pending, trace.length]],
    [{ type: "activate", id: "same" }, pending],
    [{ type: "activate", id: "other" }, pending],
    [{ type: "export" }, pending],
  ];
  // Native writeTail serializes completions, including tickets from old epochs.
  if (pending.length) {
    for (const type of ["ok", "fail"]) possibilities.push([
      { type, id: pending[0] }, pending.slice(1),
    ]);
  }
  return 1 + possibilities.reduce((sum, [e, p]) =>
    sum + enumerate([...trace, e], p, remaining - 1, factory), 0);
}
const count = enumerate(init, [], 6, createSaveIndicator);
const witness = [...init, { type: "begin", id: 1 }, { type: "touch", id: "B" },
  { type: "ok", id: 1 }, { type: "begin", id: 2 }, { type: "fail", id: 2 },
  { type: "export" }, { type: "begin", id: 3 }, { type: "ok", id: 3 }];
const reopened = [...init, { type: "begin", id: 1 }, { type: "activate", id: "same" },
  { type: "touch", id: "new epoch" }, { type: "fail", id: 1 },
  { type: "begin", id: 2 }, { type: "ok", id: 2 }];
verify(witness); verify(reopened);
const isolated = createSaveIndicator();
isolated.activate(p);
const original = isolated.view();
isolated.touch(q);
assert.equal(isolated.begin(q), null);
assert.deepEqual(isolated.view(), original);
const ticket = isolated.begin(p);
isolated.activate(p); // same object, new editor epoch
assert.equal(isolated.owns(ticket), false);
assert.equal(isolated.settle(ticket), false);
assert.equal(isolated.view().status, "unconfirmed");
const falsy = createSaveIndicator();
falsy.activate(p);
assert.equal(falsy.settle(falsy.begin(p), undefined), false);
assert.equal(falsy.view().status, "failed");
assert.equal(falsy.settle(falsy.begin(p)), true);
assert.equal(falsy.view().status, "saved");

// Git for Windows can materialize CRLF; only normalize physical line
// endings in this plain source file (no multiline literals).
const source = readFileSync(new URL("../../src/save-indicator.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const mutants = [
  ["older completion acknowledges later edit", "committed = Math.max(committed, ticket.generation)", "committed = generation", witness],
  ["reopen reuses old epoch identity", "epoch++;", "/* old epoch reused */", reopened],
  ["reopen leaves prior epoch tickets active", "pending = new Set();\n    publish();", "/* stale pending retained */\n    publish();", reopened],
  ["failed write certifies generation", 'if (ticket.generation > committed) failure = rejection[0] || new Error(uiTextIn(null, "khong-luu-duoc-project"));', "committed = generation;", witness],
  ["input debounce loses edit", "generation++;\n    publish();", "publish();", witness],
];
for (const [name, before, after, trace] of mutants) {
  assert.equal(source.split(before).length, 2, name);
  // Run a semantic mutation of the actual controller, not a mutated oracle.
  const code = source.replace(before, after).replace("export function ", "function ").replace(/^import .*$/gm, "");
  const factory = Function(code + "\nreturn createSaveIndicator;")();
  let detected = false;
  try { verify(trace, factory); }
  catch (err) { if (err.code !== "ERR_ASSERTION") throw err; detected = true; }
  // Reopening also replaces the pending set: detect a missing epoch guard with
  // a direct old-ticket receipt attempt plus same-object reuse witness below.
  assert.ok(detected, "surviving mutant: " + name);
}
console.log("PASS autosave history oracle:", count, "bounded traces, 2 directed witnesses,", mutants.length, "semantic mutations");
