import assert from "node:assert/strict";
import { makeChapter, makeProject, switchChapter, projectMetadata, projectAssets, hydrateProject } from "../../src/workspace-model.js";

// Exhaust all 4^3 edits in the bounded two-chapter model, through the actual
// storage codecs. The oracle is a last-write-wins table keyed by chapter,
// independent of the editor's active-page alias and metadata representation.
function verify(mutate = () => {}) {
  const choices = [[0, ""], [0, "MM"], [1, ""], [1, "MM"]];
  let traces = 0;
  for (const a of choices) for (const b of choices) for (const c of choices) {
    const expected = ["A", "B"];
    const chapters = expected.map((text, i) => {
      const chapter = makeChapter({ id: "c" + i });
      chapter.pages = [{ id: "p" + i, regions: [{ id: "r", source: "OCR" + i, text }] }];
      chapter.activePageId = "p" + i;
      return chapter;
    });
    let project = makeProject({ id: "fixture", chapters });
    for (const [i, text] of [a, b, c]) {
      switchChapter(project, "c" + i);
      project.pages[0].regions[0].text = text;
      expected[i] = text;
      const snapshot = structuredClone(projectMetadata(project));
      mutate(snapshot, i);
      project = hydrateProject(snapshot, structuredClone(projectAssets(project)));
      assert.equal(project.pages[0].id, "p" + i, "active page restored");
      for (const j of [0, 1]) {
        const region = project.chapters[j].pages[0].regions[0];
        assert.equal(region.text, expected[j], "last edit survives per chapter");
        assert.equal(region.source, "OCR" + j, "OCR stays unchanged");
      }
    }
    traces++;
  }
  return traces;
}

assert.equal(verify(), 64);
assert.throws(() => verify((snapshot, i) => {
  snapshot.chapters[i].pages[0].regions[0].text = "stale";
}), /last edit survives per chapter/);
assert.throws(() => verify((snapshot, i) => {
  snapshot.chapters[i].pages[0].regions[0].source = "MM";
}), /OCR stays unchanged/);
console.log("Workspace reload: 64 edit traces, 192 storage transitions, 2 rejected controls.");
