import assert from "node:assert/strict";
import test from "node:test";
import { persist } from "../src/project.js";

test("a bubbled quota error survives a null transaction error and waits for abort", async () => {
  const prior = globalThis.indexedDB;
  const quota = new DOMException("full", "QuotaExceededError");
  let nextError = quota;
  let beforeAbort;
  const db = {
    transaction() {
      const keys = { result: [] };
      const tx = { error: null, objectStore: () => ({ getAllKeys: () => keys, put() {} }) };
      queueMicrotask(() => {
        keys.onsuccess();
        tx.onerror({ target: { error: nextError } });
        setImmediate(() => {
          beforeAbort();
          tx.onabort();
        });
      });
      return tx;
    },
  };
  globalThis.indexedDB = { open() {
    const req = { result: db };
    queueMicrotask(() => req.onsuccess());
    return req;
  } };
  try {
    for (const cause of [quota, null]) {
      nextError = cause;
      let settled = false;
      beforeAbort = () => assert.equal(settled, false);
      await assert.rejects(persist({ pages: [] }).finally(() => { settled = true; }),
        (error) => cause ? error === cause : error instanceof Error);
    }
  } finally { globalThis.indexedDB = prior; }
});
