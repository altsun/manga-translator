import assert from "node:assert/strict";
import { snapshotOcrRegions, admitProjectOcrEvidence } from "../src/ocr-evidence.js";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { normalizeKeepOriginal } from "../src/page-policy.js";
import {
  migrateRegionTypographyPolicy,
  normalizeTypographyMetadata,
} from "../src/typography-policy.js";
import {
  defaultTranslationProfile,
  normalizeTranslationProfile,
} from "../src/translation-profile.js";
import { uiText, uiTemplate, uiTextIn, uiTextCanonical, uiTemplateCanonical } from "../src/ui-locale.js";

const source = readFileSync(new URL("../src/project.js", import.meta.url), "utf8");
const storage = source.slice(source.indexOf("const DB_NAME"), source.indexOf("export async function createPageFromBlob"))
  .replaceAll("export ", "");

function database(initial) {
  let saved = structuredClone(initial);
  let serial = Promise.resolve(), rejectWrite = undefined, beforeAbort = () => {};
  const db = {
    transaction(stores, mode) {
      assert.equal(stores.join(","), "pages,meta");
      let stage;
      let aborted = false;
      const requests = [];
      const request = (op) => {
        const req = {};
        requests.push(() => { req.result = op(); req.onsuccess?.(); });
        return req;
      };
      const tx = {
        error: null,
        abort() { aborted = true; },
        objectStore(store) {
          return store === "meta" ? {
            get: () => request(() => structuredClone(stage.meta)),
            put: (meta) => request(() => { stage.meta = structuredClone(meta); }),
          } : {
            getAll: () => request(() => Object.values(structuredClone(stage.pages))),
            getAllKeys: () => request(() => Object.keys(stage.pages)),
            delete: (id) => request(() => { delete stage.pages[id]; }),
            put: (page) => request(() => { stage.pages[page.id] = structuredClone(page); }),
          };
        },
      };
      serial = serial.then(async () => {
        stage = structuredClone(saved);
        while (requests.length && !aborted) requests.shift()();
        if (!aborted && mode === "readwrite" && rejectWrite !== undefined) {
          tx.onerror({ target: { error: rejectWrite } });
          rejectWrite = undefined;
          aborted = true;
        }
        if (aborted) {
          await new Promise((resolve) => setImmediate(resolve));
          beforeAbort();
          tx.onabort?.();
          return;
        }
        if (mode === "readwrite") saved = stage;
        tx.oncomplete?.();
      });
      return tx;
    },
  };
  let token = 0;
  return {
    indexedDB: { open() {
      const request = { result: db };
      queueMicrotask(() => request.onsuccess());
      return request;
    } },
    crypto: { getRandomValues: (bytes) => {
      new DataView(bytes.buffer).setUint32(12, ++token);
      return bytes;
    } },
    current: () => structuredClone(saved),
    abortNext(error, before = () => {}) { rejectWrite = error; beforeAbort = before; },
  };
}

function tab(db, script = storage) {
  return runInNewContext(script + "\n({persist, restore})", {
    uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical, indexedDB: db.indexedDB, crypto: db.crypto, DOMException, defaultStyle: () => ({}),
    normalizeKeepOriginal, defaultTranslationProfile, normalizeTranslationProfile,
    normalizeTypographyMetadata, migrateRegionTypographyPolicy, snapshotOcrRegions, admitProjectOcrEvidence,
  });
}
const fixture = { meta: { name: "initial", order: ["a"] }, pages: { a: { id: "a" } } };
const project = (name) => ({ name, pages: [{ id: name }] });

test("a bubbled quota error survives a null transaction error and waits for abort", async () => {
  const quota = new DOMException("full", "QuotaExceededError");
  const db = database(fixture);
  const a = tab(db);
  await a.restore();
  for (const cause of [quota, null]) {
    let settled = false;
    db.abortNext(cause, () => assert.equal(settled, false));
    await assert.rejects(a.persist(project("candidate")).finally(() => { settled = true; }),
      (error) => cause ? error === cause : error?.message === "Không lưu được project.");
    assert.equal(db.current().meta.name, "initial");
    assert.deepEqual(Object.keys(db.current().pages), ["a"]);
  }
});

async function verifySchedules(script) {
  let cases = 0;
  // Every ordering of one competing save relative to checkpoint/replacement,
  // with or without a quota abort and with the competing tab stale or reloaded.
  for (const timing of ["before", "between", "after"]) {
    for (const abort of [false, true]) for (const reload of [false, true]) for (const legacy of [false, true]) {
      const initial = structuredClone(fixture);
      if (!legacy) initial.meta.revision = "existing";
      const db = database(initial);
      const a = tab(db, script), b = tab(db, script);
      await Promise.all([a.restore(), b.restore()]);
      let last = "initial";
      async function save(writer, name, ok, error = "ProjectRevisionConflict") {
        if (ok) {
          await writer.persist(project(name));
          last = name;
        } else {
          await assert.rejects(writer.persist(project(name)), { name: error });
        }
        const current = db.current();
        assert.equal(current.meta.name, last);
        assert.deepEqual(Object.keys(current.pages), last === "initial" ? ["a"] : [last]);
      }
      async function competing() {
        if (reload) await b.restore();
        await save(b, "other", timing === "before" || reload);
      }
      if (timing === "before") await competing();
      await save(a, "checkpoint", timing !== "before");
      if (timing === "between") await competing();
      const allowed = timing !== "before" && !(timing === "between" && reload);
      if (allowed && abort) db.abortNext(new DOMException("full", "QuotaExceededError"));
      await save(a, "replacement", allowed && !abort, allowed ? "QuotaExceededError" : "ProjectRevisionConflict");
      if (timing === "after") await competing();
      cases++;
    }
  }
  return cases;
}

test("24 bounded two-tab schedules preserve the last valid workspace", async () => {
  assert.equal(await verifySchedules(storage), 24);
});

test("negative control rejects an unconditional stale write", async () => {
  await assert.rejects(verifySchedules(storage.replace("actualRevision !== savedRevision", "false")));
});

test("queued same-tab writes advance the revision without a false conflict", async () => {
  const db = database(fixture);
  const a = tab(db);
  await a.restore();
  await Promise.all([a.persist(project("first")), a.persist(project("second"))]);
  assert.equal(db.current().meta.name, "second");
  assert.match(db.current().meta.revision, /^[0-9a-f]{32}$/);
  assert.deepEqual(Object.keys(db.current().pages), ["second"]);
});

test("restore migrates legacy text transforms without overriding explicit manual choices", async () => {
  const db = database({
    meta: {
      name: "legacy",
      order: ["p"],
      settings: { style: { textTransform: "uppercase" } },
    },
    pages: {
      p: {
        id: "p",
        regions: [
          { id: "old-default", style: { textTransform: "none" } },
          { id: "old-manual", style: { textTransform: "lowercase" } },
          { id: "explicit", style: { textTransform: "lowercase", autoUppercase: true } },
        ],
      },
    },
  });
  const restored = await tab(db).restore();
  assert.equal(restored.settings.style.autoUppercase, false);
  assert.deepEqual(restored.pages[0].regions.map(region => region.style.autoUppercase),
    [true, false, true]);
});

test("restore normalizes legacy page keep flags and persistence writes strict booleans", async () => {
  const legacy = database({
    meta: { name: "legacy", order: ["a", "b"] },
    pages: {
      a: { id: "a" },
      b: { id: "b", keepOriginal: true },
    },
  });
  const restoredLegacy = await tab(legacy).restore();
  assert.deepEqual(restoredLegacy.pages.map((page) => page.keepOriginal), [false, true]);

  const current = database(fixture);
  const writer = tab(current);
  await writer.restore();
  await writer.persist({
    name: "current",
    pages: [{ id: "m", keepOriginal: true }, { id: "n", keepOriginal: "legacy" }],
  });
  assert.equal(current.current().pages.m.keepOriginal, true);
  assert.equal(current.current().pages.n.keepOriginal, false);
});
