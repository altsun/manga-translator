import assert from "node:assert/strict";
import test from "node:test";
import { createProjectOpenGate, prepareSavedProject } from "../src/project-open.js";

test("failed archive preparation or save never publishes the candidate", async () => {
  for (const fail of ["prepare", "save"]) {
    let saved = "old", editor = "old", history = ["old"];
    const gate = createProjectOpenGate();
    assert.equal(gate.begin(), true);
    assert.equal(gate.begin(), false);
    await assert.rejects(prepareSavedProject("new", async (file) => {
      if (fail === "prepare") throw Error(fail);
      return file;
    }, async (project) => {
      assert.equal(project, "new");
      assert.equal(editor, "old");
      assert.equal(gate.defer("save"), true);
      throw Error(fail);
    }, () => gate.seal()).then((project) => {
      saved = editor = project;
      history = [project];
    }), { message: fail });
    assert.equal(saved, "old");
    assert.equal(editor, "old");
    assert.deepEqual(history, ["old"]);
    assert.deepEqual(gate.finish(), fail === "save" ? ["save"] : []);
  }
});

test("old autosaves may run during preparation; only new timers survive publication", async () => {
  const gate = createProjectOpenGate();
  gate.begin();
  let completeSave, signalSaveStarted;
  const pending = new Promise((resolve) => { completeSave = resolve; });
  const saveStarted = new Promise((resolve) => { signalSaveStarted = resolve; });
  let editor = "old";
  const result = prepareSavedProject("new", async (file) => {
    assert.equal(gate.defer("save"), false);
    return file;
  }, () => {
    signalSaveStarted();
    return pending;
  }, () => {
    gate.seal();
    assert.equal(gate.defer("history"), true);
  }).then((next) => { gate.publish(); editor = next; });
  await saveStarted;
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(editor, "old");
  } finally {
    completeSave();
  }
  await result;
  assert.equal(editor, "new");
  assert.equal(gate.defer("metadata"), true);
  assert.deepEqual(gate.finish(), ["metadata"]);
  assert.equal(gate.defer("save"), false);
});

test("checkpoint failure leaves the previous project live and does not save candidate", async () => {
  let saves = 0;
  await assert.rejects(prepareSavedProject("new", async (f) => f,
    async () => { saves++; }, async () => { throw new DOMException("old save failed", "QuotaExceededError"); }), { name: "QuotaExceededError" });
  assert.equal(saves, 0);
});
