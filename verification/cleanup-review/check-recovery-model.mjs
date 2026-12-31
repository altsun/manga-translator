// Exhaust the reachable graph to a fixed point. Each tuple describes
// [current PNG admitted, omission warning, deferred]. Durable state is atomic.
import assert from 'node:assert/strict';
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';
// new Function bodies see the global scope; expose the locale helpers there.
globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;

function explore(mutant = '') {
  const seen = new Set(), edges = new Set(), faults = new Set();
  const queue = [];
  for (const prior of [false, true]) {
    const pending = [false, true, true];
    queue.push({ prior, ram: pending, disk: pending, handle: true });
  }
  for (const state of queue) {
    const key = JSON.stringify(state);
    if (seen.has(key)) continue;
    seen.add(key);
    const { prior, ram, disk, handle } = state;
    for (const [present, warning, deferred] of [ram, disk]) {
      if (warning !== (prior || !present)) faults.add('warning');
      if (present === deferred) faults.add('admission');
    }
    function step(event, next) {
      edges.add(event);
      queue.push({ ...state, ...next });
    }
    step('reload', { ram: disk, handle: false });
    step('archive round trip', { handle: false });
    step('checkpoint', { disk: ram });
    step('reopen intact original', { ram: [true, prior, false], handle: false });
    if (handle && ram[2]) {
      step('cancel', {});
      const admitted = [...ram];
      admitted[0] = true;
      admitted[2] = false;
      if (mutant === 'clear' || (!prior && mutant !== 'keep')) admitted[1] = false;
      step('retry saved', { ram: admitted, disk: admitted, handle: false });
      const afterAbort = mutant === 'partial' ? admitted : disk;
      if (afterAbort !== disk) faults.add('atomicity');
      step('retry aborted', { ram: admitted, disk: afterAbort, handle: false });
    }
  }
  return { states: seen.size, events: edges.size, faults: [...faults] };
}
const result = explore();
assert.deepEqual(result, { states: 8, events: 7, faults: [] });
for (const [mutation, violation] of [['clear', 'warning'], ['keep', 'warning'], ['partial', 'atomicity']]) {
  assert.deepEqual(explore(mutation).faults, [violation]);
}
console.log('PASS recovery model', result, '3 mutants rejected');
