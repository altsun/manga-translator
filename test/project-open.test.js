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
    }).then((project) => {
      saved = editor = project;
      history = [project];
    }), { message: fail });
    assert.equal(saved, "old");
    assert.equal(editor, "old");
    assert.deepEqual(history, ["old"]);
    assert.deepEqual(gate.finish(false), fail === "save" ? ["save"] : []);
  }
});

test("save must finish before publication; old timers are discarded on success", async () => {
  const gate = createProjectOpenGate();
  gate.begin();
  const deferred = Promise.withResolvers();
  let editor = "old";
  const result = prepareSavedProject("new", async (file) => file, () => deferred.promise)
    .then((next) => { editor = next; });
  await Promise.resolve();
  assert.equal(editor, "old");
  assert.equal(gate.defer("history"), true);
  assert.equal(gate.defer("metadata"), true);
  deferred.resolve();
  await result;
  assert.equal(editor, "new");
  assert.deepEqual(gate.finish(true), []);
  assert.equal(gate.defer("save"), false);
});
