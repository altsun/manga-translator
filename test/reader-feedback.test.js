import assert from "node:assert/strict";
import test from "node:test";
import {
  buildReaderFeedbackLayer,
  createReaderFeedbackLink,
  parseReaderFeedbackHash,
  resolveReaderFeedbackTarget,
} from "../src/reader-feedback.js";

function fixture() {
  const project = {
    id: "project-1",
    chapters: [{
      id: "reader-chapter:project-1:chapter-1",
      kind: "reader",
      sourceId: "chapter-1",
      title: "Chương 1",
      number: 1,
      fingerprint: "a".repeat(64),
      readerPageIds: ["reader-page-1"],
      pages: [{
        id: "page-1", readerPageId: "reader-page-1", pending: false,
        regions: [{ id: "region-1", x: 1, y: 2, w: 30, h: 40, source: "source", text: "dịch" }],
      }],
    }],
  };
  return project;
}

test("reader feedback link resolves stable chapter/page/region ids", () => {
  const layer = buildReaderFeedbackLayer(fixture());
  assert.equal(layer.version, 1);
  assert.equal(layer.chapters[0].sourceChapterId, "chapter-1");
  assert.equal(layer.chapters[0].pages[0].sourcePageId, "reader-page-1");
  assert.equal(layer.chapters[0].pages[0].regions[0].regionId, "region-1");
  const link = createReaderFeedbackLink(layer, {
    chapterId: "reader-chapter:project-1:chapter-1", pageId: "page-1",
    regionId: "region-1", now: 1_000, expiresInMs: 60_000,
  });
  const payload = parseReaderFeedbackHash(link.hash, { now: 1_100 });
  assert.equal(payload.imageRevision, "a".repeat(64));
  assert.deepEqual(resolveReaderFeedbackTarget(layer, payload, { now: 1_100 }), {
    projectId: "project-1", chapterId: "reader-chapter:project-1:chapter-1",
    pageId: "page-1", regionId: "region-1",
  });
  const clone = buildReaderFeedbackLayer(JSON.parse(JSON.stringify(fixture())));
  assert.deepEqual(resolveReaderFeedbackTarget(clone, payload, { now: 1_100 }),
    resolveReaderFeedbackTarget(layer, payload, { now: 1_100 }),
    "stable identifiers survive a project round trip");
});

test("reader feedback rejects expired links and stale image revisions", () => {
  const layer = buildReaderFeedbackLayer(fixture());
  const link = createReaderFeedbackLink(layer, {
    chapterId: layer.chapters[0].chapterId, pageId: "page-1", regionId: "region-1",
    now: 1_000, expiresInMs: 60_000,
  });
  const payload = parseReaderFeedbackHash(link.hash, { now: 1_100 });
  assert.throws(() => parseReaderFeedbackHash(link.hash, { now: 61_000 }),
    { code: "expired-link" });
  const changed = fixture();
  changed.chapters[0].fingerprint = "b".repeat(64);
  assert.throws(() => resolveReaderFeedbackTarget(buildReaderFeedbackLayer(changed), payload, { now: 1_100 }),
    { code: "stale-image-revision" });
  const missing = fixture();
  missing.chapters[0].pages[0].regions = [];
  assert.throws(() => resolveReaderFeedbackTarget(buildReaderFeedbackLayer(missing), payload, { now: 1_100 }),
    { code: "missing-region" });
  assert.throws(() => parseReaderFeedbackHash("#readerFeedback=not-json"), {
    code: "invalid-link",
  });
  assert.throws(() => parseReaderFeedbackHash("#readerFeedback="), { code: "invalid-link" });
  assert.throws(() => parseReaderFeedbackHash("#readerFeedback=%"), { code: "invalid-link" });
  assert.equal(parseReaderFeedbackHash("#other=value"), null);
});
