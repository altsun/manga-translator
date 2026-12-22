import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  READER_FEEDBACK_VERSION,
  buildReaderFeedbackLayer,
  createReaderFeedbackLink,
  parseReaderFeedbackHash,
  resolveReaderFeedbackTarget,
} from "../../src/reader-feedback.js";

const here = dirname(fileURLToPath(import.meta.url));
const project = {
  id: "project-feedback",
  chapters: [{
    id: "reader-chapter:project-feedback:ch-7",
    kind: "reader", sourceId: "ch-7", title: "Chương 7", number: 7,
    fingerprint: "c".repeat(64), readerPageIds: ["reader-p7"],
    pages: [{ id: "page-p7", readerPageId: "reader-p7", pending: false,
      regions: [
        { id: "region-a", x: 1, y: 2, w: 10, h: 20, source: "一", text: "Một" },
        { id: "region-b", x: 30, y: 40, w: 10, h: 20, source: "二", text: "Hai" },
      ] }],
  }],
};
const layer = buildReaderFeedbackLayer(project);
assert.equal(layer.version, READER_FEEDBACK_VERSION);
assert.equal(layer.chapters[0].sourceChapterId, "ch-7");
assert.equal(layer.chapters[0].pages[0].sourcePageId, "reader-p7");
assert.deepEqual(layer.chapters[0].pages[0].regions.map((region) => region.regionId),
  ["region-a", "region-b"]);
const now = 10_000;
const link = createReaderFeedbackLink(layer, {
  chapterId: layer.chapters[0].chapterId, pageId: "page-p7", regionId: "region-b",
  now, expiresInMs: 5_000,
});
const payload = parseReaderFeedbackHash(link.hash, { now: now + 100 });
assert.deepEqual(resolveReaderFeedbackTarget(layer, payload, { now: now + 100 }), {
  projectId: "project-feedback", chapterId: layer.chapters[0].chapterId,
  pageId: "page-p7", regionId: "region-b",
});
assert.throws(() => parseReaderFeedbackHash(link.hash, { now: now + 6_000 }), { code: "expired-link" });

const stale = structuredClone(project);
stale.chapters[0].fingerprint = "d".repeat(64);
assert.throws(() => resolveReaderFeedbackTarget(buildReaderFeedbackLayer(stale), payload, { now: now + 100 }),
  { code: "stale-image-revision" });
const otherProject = structuredClone(project);
otherProject.id = "project-other";
assert.throws(() => resolveReaderFeedbackTarget(buildReaderFeedbackLayer(otherProject), payload, { now: now + 100 }),
  { code: "wrong-project" });
const noRegion = structuredClone(project);
noRegion.chapters[0].pages[0].regions = [];
assert.throws(() => resolveReaderFeedbackTarget(buildReaderFeedbackLayer(noRegion), payload, { now: now + 100 }),
  { code: "missing-region" });
const wrongVersion = { ...payload, version: 99 };
assert.throws(() => resolveReaderFeedbackTarget(layer, wrongVersion, { now: now + 100 }),
  { code: "unsupported-version" });
assert.throws(() => parseReaderFeedbackHash("#readerFeedback="), { code: "invalid-link" });
assert.equal(parseReaderFeedbackHash("#reader=Nope"), null);

// The feedback layer is one-way input to the editor; PNG/ZIP export modules
// must not depend on the reader protocol.
for (const file of ["src/render.js", "src/workspace.js", "src/project.js"]) {
  const source = readFileSync(join(here, "..", "..", file), "utf8");
  assert.equal(source.includes("reader-feedback"), false, `${file} stays independent of reader feedback`);
}
const main = readFileSync(join(here, "..", "..", "src", "main.js"), "utf8");
assert.ok(main.includes("handleReaderFeedbackHash"));
assert.ok(main.includes("history.replaceState") && main.includes("readerFeedback="));
console.log("PASS: feedback layer v1 stable ids, link round trip, expired-link/stale-revision/wrong-project/missing-region/unsupported-version controls, export independence.");
