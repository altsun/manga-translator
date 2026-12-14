#!/usr/bin/env node
/**
 * Exhaustive finite-state models for the client-side project/import/image policies.
 * Specifications and implementation mapping are documented in SPEC.md next to this file.
 */
import assert from "node:assert/strict";

const key = (value) => JSON.stringify(value);
const clone = (value) => structuredClone(value);

function explore(initialStates, candidates, transition, check) {
  const queue = clone(initialStates);
  const seen = new Set(queue.map(key));
  const traces = new Map(queue.map((state) => [key(state), []]));
  let transitions = 0;
  for (let head = 0; head < queue.length; head++) {
    const state = queue[head];
    const trace = traces.get(key(state));
    for (const action of candidates(state)) {
      const { next, info } = transition(state, action);
      transitions++;
      try {
        check(state, action, next, info);
      } catch (error) {
        throw new Error(`Invariant failed after ${key(action)}\nTrace: ${key([...trace, action])}`, { cause: error });
      }
      const nextKey = key(next);
      if (!seen.has(nextKey)) {
        seen.add(nextKey);
        queue.push(next);
        traces.set(nextKey, [...trace, action]);
      }
    }
  }
  return { states: seen.size, transitions };
}

/* ---------- 1. Versioned multi-project IndexedDB writes ---------- */

function verifyWorkspaceRevisions() {
  const MAX_REV = 2;
  const initial = {
    db: { p1: { rev: 1, value: "seed" }, p2: null },
    tabs: { A: { p1: null, p2: null }, B: { p1: null, p2: null } },
  };
  const candidates = () => {
    const actions = [];
    for (const tab of ["A", "B"]) {
      for (const project of ["p1", "p2"]) {
        actions.push({ type: "open", tab, project });
        for (const value of ["one", "two"]) actions.push({ type: "save", tab, project, value });
      }
    }
    return actions;
  };
  const transition = (state, action) => {
    const next = clone(state);
    if (action.type === "open") {
      next.tabs[action.tab][action.project] = state.db[action.project]?.rev ?? null;
      return { next, info: { accepted: true, effect: "opened" } };
    }
    const current = state.db[action.project];
    const actualRevision = current?.rev ?? null;
    const expectedRevision = state.tabs[action.tab][action.project];
    if (expectedRevision !== actualRevision) {
      return { next: state, info: { accepted: false, effect: "conflict" } };
    }
    if ((current?.rev ?? 0) >= MAX_REV) {
      return { next: state, info: { accepted: false, effect: "bounded_model_done" } };
    }
    const revision = (current?.rev ?? 0) + 1;
    next.db[action.project] = { rev: revision, value: `${action.tab}:${action.value}` };
    next.tabs[action.tab][action.project] = revision;
    return { next, info: { accepted: true, effect: "saved", revision } };
  };
  const check = (before, action, after, info) => {
    if (!info.accepted) {
      assert.deepEqual(after, before, "rejected/bounded save leaves database and tabs untouched");
      return;
    }
    if (action.type === "open") {
      assert.equal(after.db[action.project]?.rev ?? null, after.tabs[action.tab][action.project]);
      assert.deepEqual(after.db, before.db, "opening is read-only");
      return;
    }
    assert.equal(after.db[action.project].rev, info.revision);
    assert.equal(after.db[action.project].value, `${action.tab}:${action.value}`, "successful write is immediately visible");
    assert.equal(after.tabs[action.tab][action.project], info.revision, "writer advances to committed revision");
    const other = action.project === "p1" ? "p2" : "p1";
    assert.deepEqual(after.db[other], before.db[other], "other project rows are untouched");
    for (const [tab, projects] of Object.entries(after.tabs)) {
      if (tab === action.tab) continue;
      assert.deepEqual(projects, before.tabs[tab], "another tab's expectation cannot be forged by writer");
      if (projects[action.project] === before.db[action.project]?.rev) {
        assert.notEqual(projects[action.project], info.revision,
          "a previously loaded other tab becomes detectably stale after this write");
      }
    }
  };
  return explore([initial], candidates, transition, check);
}

/* ---------- 2. Chapter isolation, partial fills and explicit replacement ---------- */

function verifyChapterIntegrity() {
  const initial = {
    fingerprint: "F1",
    slots: ["pending", "pending", "pending"],
    translations: [false, false, false],
    active: "reader",
    readerWritesVisible: 1,
    manualPages: 0,
  };
  const candidates = () => [
    ...[0, 1, 2].map((index) => ({ type: "fill", index })),
    { type: "fillAllPending" },
    { type: "changedWithoutConfirm" },
    { type: "confirmReplacement", fingerprint: "F2" },
    { type: "manualAdd" },
    { type: "switchReader" },
  ];
  const transition = (state, action) => {
    const next = clone(state);
    if (action.type === "fill") {
      if (state.slots[action.index] !== "pending") return { next: state, info: { effect: "already_filled" } };
      next.slots[action.index] = "filled";
      return { next, info: { effect: "filled", index: action.index } };
    }
    if (action.type === "fillAllPending") {
      for (let i = 0; i < next.slots.length; i++) {
        if (next.slots[i] === "pending") next.slots[i] = "filled";
      }
      return { next, info: { effect: "filled_pending" } };
    }
    if (action.type === "changedWithoutConfirm") return { next: state, info: { effect: "kept" } };
    if (action.type === "confirmReplacement") {
      if (state.fingerprint === "F2") return { next: state, info: { effect: "already_current" } };
      next.fingerprint = action.fingerprint;
      next.slots = ["pending", "pending", "pending"];
      next.translations = [false, false, false];
      return { next, info: { effect: "replaced" } };
    }
    if (action.type === "manualAdd") {
      next.active = "manual";
      next.manualPages++;
      return { next, info: { effect: "manual_added" } };
    }
    return { next: { ...next, active: "reader" }, info: { effect: "switched" } };
  };
  const check = (before, action, after, info) => {
    if (["fill", "fillAllPending", "changedWithoutConfirm"].includes(action.type)) {
      for (let i = 0; i < before.slots.length; i++) {
        if (info.effect === "changed_without_confirm" || info.effect === "kept") continue;
        if (before.slots[i] === "filled" && info.effect !== "replaced") {
          assert.equal(after.slots[i], "filled", "existing page slots are never overwritten by fill");
          assert.equal(after.translations[i], before.translations[i], "existing translation state is preserved");
        }
        if (info.effect === "filled" && i !== info.index) {
          assert.equal(after.slots[i], before.slots[i], "filling one index cannot reorder or fill another");
        }
      }
    }
    if (info.effect === "filled") {
      assert.equal(before.slots[info.index], "pending", "only a pending slot is eligible");
      assert.equal(after.slots[info.index], "filled", "page fills its own stable index");
      assert.equal(after.fingerprint, before.fingerprint);
    }
    if (info.effect === "filled_pending") {
      for (let i = 0; i < before.slots.length; i++) {
        assert.equal(after.slots[i], "filled");
        if (before.slots[i] === "filled") assert.equal(after.translations[i], before.translations[i]);
      }
    }
    if (info.effect === "kept") assert.deepEqual(after, before, "changed snapshot without consent is a no-op");
    if (info.effect === "manual_added") {
      assert.equal(after.active, "manual", "manual input switches away from reader chapter");
      for (let i = 0; i < before.slots.length; i++) {
        assert.equal(after.slots[i], before.slots[i], "manual input cannot mutate reader pages");
        assert.equal(after.translations[i], before.translations[i], "manual input cannot mutate reader translations");
      }
      assert.equal(after.fingerprint, before.fingerprint);
    }
    if (info.effect === "replaced") {
      assert.equal(before.fingerprint !== "F2", true, "explicit replacement required a real fingerprint change");
      assert.deepEqual(after.slots, ["pending", "pending", "pending"], "replacement invalidates old slots");
      assert.deepEqual(after.translations, [false, false, false], "replacement clears old translations");
    }
    assert.ok(after.slots.every((slot) => ["pending", "filled"].includes(slot)), "slot domain invariant");
  };
  // Bound manual pages to 3 to keep the finite model small; property is local.
  return explore(
    [initial],
    (state) => candidates().filter((action) => action.type !== "manualAdd" || state.manualPages < 3),
    transition,
    check,
  );
}

/* ---------- 3. Reader import stops on fatal error and never overwrites ---------- */

function verifyImportLoop() {
  const initial = { index: 0, slots: ["pending", "pending", "pending"], stopped: false, fatalAt: null };
  const candidates = (state) => state.stopped || state.index >= 3 ? []
    : ["ok", "nonfatal", "fatal"].map((outcome) => ({ type: "page", outcome }));
  const transition = (state, action) => {
    const next = clone(state);
    const index = state.index;
    if (action.outcome === "ok") next.slots[index] = "filled";
    if (action.outcome === "fatal") {
      next.stopped = true;
      next.fatalAt = index;
    }
    next.index++;
    return { next, info: { index, outcome: action.outcome } };
  };
  const check = (before, action, after, info) => {
    assert.equal(before.stopped, false, "stopped import accepts no later page transition");
    assert.equal(after.index, before.index + 1);
    for (let i = 0; i < before.slots.length; i++) {
      if (before.slots[i] === "filled") assert.equal(after.slots[i], "filled", "a retry never overwrites a saved page");
    }
    if (info.outcome === "ok") assert.equal(after.slots[info.index], "filled");
    if (info.outcome !== "ok") assert.equal(after.slots[info.index], "pending", "failed page stays a visible gap");
    if (info.outcome === "fatal") assert.equal(after.stopped, true, "fatal transfer error stops the batch");
    if (before.fatalAt !== null) assert.equal(after.index, before.index, "no transition may run after a fatal stop");
  };
  return explore([initial], candidates, transition, check);
}

/* ---------- 4. Multi-strategy image fetch: retries and never implicit external proxy ---------- */

function verifyImageRetryPolicy() {
  const strategies = (proxyEnabled) => [
    { id: "local", external: false },
    { id: "direct", external: false },
    ...(proxyEnabled ? [{ id: "weserv-fetch", external: true }, { id: "weserv-img", external: true }] : []),
    { id: "direct-img", external: false },
  ];
  const initialStates = [false, true].map((proxyEnabled) => ({
    proxyEnabled, strategy: 0, attempt: 0, calls: [], done: false, result: null,
  }));
  const candidates = (state) => state.done ? [] : ["success", "retryable", "terminal"].map((outcome) => ({ type: "response", outcome }));
  const transition = (state, action) => {
    const next = clone(state);
    const list = strategies(state.proxyEnabled);
    const current = list[state.strategy];
    next.calls.push({ id: current.id, external: current.external });
    if (action.outcome === "success") {
      next.done = true;
      next.result = "success";
      return { next, info: { current, outcome: action.outcome } };
    }
    if (action.outcome === "retryable" && state.attempt === 0) {
      next.attempt = 1;
      return { next, info: { current, outcome: action.outcome } };
    }
    next.strategy++;
    next.attempt = 0;
    if (next.strategy >= list.length) {
      next.done = true;
      next.result = "failed";
    }
    return { next, info: { current, outcome: action.outcome } };
  };
  const check = (before, action, after, info) => {
    const list = strategies(before.proxyEnabled);
    if (action.outcome !== "success" && action.outcome === "retryable" && before.attempt === 0) {
      assert.equal(after.attempt, 1, "retryable error gets at most one additional attempt");
      assert.equal(after.strategy, before.strategy, "retryable first attempt stays on same strategy");
    }
    if (action.outcome === "terminal" || (action.outcome === "retryable" && before.attempt === 1)) {
      assert.equal(after.strategy, before.strategy + 1, "second retryable or terminal error moves to next strategy");
      assert.equal(after.attempt, 0);
    }
    if (action.outcome === "success") {
      assert.equal(after.done, true, "success stops all further network calls");
      assert.deepEqual(after.calls, before.calls.concat(after.calls.slice(-1)), "exactly the one successful call is added");
    }
    assert.ok(after.calls.length === before.calls.length + 1, "one response corresponds to one call");
    assert.equal(after.calls.at(-1).id, info.current.id);
    if (!before.proxyEnabled) {
      assert.equal(after.calls.at(-1).external, false, "public proxy is never called when disabled");
      assert.equal(after.calls.some((call) => call.external), false, "no prior external proxy call when disabled");
      assert.equal(list.some((item) => item.external), false, "disabled proxy is absent from strategy list");
    }
    if (before.proxyEnabled) {
      assert.equal(after.calls.at(-1).external, info.current.external);
    }
    // Each strategy can receive at most two outcomes before moving on.
    const currentCount = after.calls.filter((call) => call.id === info.current.id).length;
    assert.ok(currentCount <= 2, "a strategy is never attempted more than twice");
    if (after.done) assert.equal(after.result, action.outcome === "success" ? "success" : "failed");
  };
  return explore(initialStates, candidates, transition, check);
}

const results = {
  workspaceRevisions: verifyWorkspaceRevisions(),
  chapterIntegrity: verifyChapterIntegrity(),
  importLoop: verifyImportLoop(),
  imageRetryPolicy: verifyImageRetryPolicy(),
};
console.log(JSON.stringify({
  model: "translator-workspace",
  method: "exhaustive finite-state transition exploration",
  results,
  verdict: "PASS",
}, null, 2));
