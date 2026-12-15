import assert from "node:assert/strict";
import test from "node:test";
import {
  activeChapter,
  addManualChapter,
  chapterIsComplete,
  chapterMissingCount,
  createOrAppendReaderChapter,
  createReaderProject,
  ensureManualChapter,
  fillReaderPage,
  makeProject,
  migrateLegacyProject,
  projectSummary,
  readerProjectKey,
  switchChapter,
} from "../src/workspace-model.js";

test("reader project identity is exactly manga-reader + manga + language", () => {
  const key = readerProjectKey({
    readerUrl: "https://reader.example/some/path",
    mangaSlug: "one-piece",
    language: "vi",
  });
  assert.equal(key, "manga-reader:https://reader.example:one-piece:vi");
  assert.notEqual(key, readerProjectKey({
    readerUrl: "https://reader.example", mangaSlug: "one-piece", language: "en",
  }));
  const project = createReaderProject({
    readerUrl: "https://reader.example", mangaSlug: "one-piece", language: "vi", name: "One Piece",
  });
  assert.equal(project.id, key);
  assert.equal(project.sourceKey, key);
  assert.deepEqual(project.chapters, []);
});

test("manual input switches to a local chapter and never joins a reader chapter", () => {
  const project = createReaderProject({
    readerUrl: "https://reader.example", mangaSlug: "one-piece", language: "vi",
  });
  const readerChapter = createOrAppendReaderChapter(project, {
    chapter: { slug: "chapter-1", number: 1, title: "Khởi đầu" },
    readerPages: [{ id: "p1" }, { id: "p2" }],
    fingerprint: "f1",
  });
  fillReaderPage(readerChapter, 0, { id: "local-a", name: "p1", imageBlob: "A", regions: [] });
  fillReaderPage(readerChapter, 1, { id: "local-b", name: "p2", imageBlob: "B", regions: [] });
  switchChapter(project, readerChapter.id);
  assert.equal(project.pages.length, 2);

  const manual = ensureManualChapter(project);
  assert.equal(manual.kind, "manual");
  manual.pages.push({ id: "manual-a", name: "manual", regions: [], imageBlob: "M" });
  assert.notEqual(project.activeChapterId, readerChapter.id);
  assert.equal(readerChapter.pages.length, 2);
  assert.equal(project.pages.length, 1);
  switchChapter(project, readerChapter.id);
  assert.equal(project.pages[0].imageBlob, "A");
});

test("multiple chapters keep independent page lists and active pages", () => {
  const project = makeProject({ name: "Local" });
  const first = activeChapter(project);
  first.pages.push({ id: "a", regions: [], imageBlob: "A" });
  project.activeId = "a";
  const second = addManualChapter(project, "Ngoại truyện");
  second.pages.push({ id: "b", regions: [], imageBlob: "B" });
  project.activeId = "b";
  switchChapter(project, first.id);
  assert.equal(project.pages[0].id, "a");
  switchChapter(project, second.id);
  assert.equal(project.pages[0].id, "b");
});

test("partial reader chapters preserve missing page slots and fill gaps in order", () => {
  const project = createReaderProject({
    readerUrl: "https://reader.example", mangaSlug: "test", language: "vi",
  });
  const chapter = createOrAppendReaderChapter(project, {
    chapter: { slug: "c1", number: 1, title: "Một" },
    readerPages: [{ id: "page-a", w: 10, h: 20 }, { id: "page-b", w: 10, h: 20 }, { id: "page-c", w: 10, h: 20 }],
    fingerprint: "abc",
  });
  assert.equal(chapter.pages.length, 3);
  assert.deepEqual(chapter.pages.map((page) => page.keepOriginal), [false, false, false]);
  assert.equal(chapterMissingCount(chapter), 3);
  fillReaderPage(chapter, 0, { id: "temp-a", name: "page-a", imageBlob: "A", regions: [] });
  fillReaderPage(chapter, 2, { id: "temp-c", name: "page-c", imageBlob: "C", regions: [] });
  assert.deepEqual(chapter.pages.map((page) => Boolean(page.pending)), [false, true, false]);
  assert.equal(chapter.pages[0].id, chapter.pages[2].id.replace(/:page-c$/, ":page-a"));
  assert.equal(chapterMissingCount(chapter), 1);
  assert.equal(chapterIsComplete(chapter), false);
  fillReaderPage(chapter, 1, { id: "temp-b", name: "page-b", imageBlob: "B", regions: [] });
  assert.equal(chapterMissingCount(chapter), 0);
  assert.equal(chapterIsComplete(chapter), true);
  assert.deepEqual(chapter.pages.map((page) => page.imageBlob), ["A", "B", "C"]);
  assert.equal(createOrAppendReaderChapter(project, {
    chapter: { slug: "c1", number: 1 },
    readerPages: [{ id: "different" }],
    fingerprint: "changed",
  }), chapter, "re-import must resolve the same stable chapter and not overwrite it");
  assert.equal(chapter.fingerprint, "abc");
});

test("legacy flat projects migrate to a local project with one legacy chapter", () => {
  const project = migrateLegacyProject({
    name: "Cũ",
    activeId: "p1",
    pages: [{ id: "p1", regions: [], imageBlob: "A" }],
    glossary: [{ src: "a", dst: "b" }],
    tm: [], styles: [], palette: [],
  });
  assert.equal(project.name, "Cũ");
  assert.equal(project.source.kind, "local");
  assert.equal(project.chapters.length, 1);
  assert.equal(project.chapters[0].kind, "manual");
  assert.equal(project.pages[0].imageBlob, "A");
  assert.equal(project.pages[0].keepOriginal, false);
  assert.equal(projectSummary(project).pageCount, 1);
});
