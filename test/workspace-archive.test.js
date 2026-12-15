import assert from "node:assert/strict";
import test from "node:test";
import { exportWorkspaceProject, importWorkspaceProject } from "../src/workspace.js";
import {
  activeChapter,
  addManualChapter,
  createOrAppendReaderChapter,
  createReaderProject,
  fillReaderPage,
} from "../src/workspace-model.js";

class FakeZip {
  constructor(files = {}) {
    this.files = files;
  }
  static async loadAsync(archive) {
    if (!archive?.__fakeZip) throw new Error("not a fixture archive");
    return new FakeZip(archive.__fakeZip);
  }
  file(path, content) {
    if (content !== undefined) {
      this.files[path] = content;
      return this;
    }
    if (!(path in this.files)) return null;
    const value = this.files[path];
    return {
      async: async (type) => type === "string" ? String(value) : value,
    };
  }
  async generateAsync() {
    return { __fakeZip: { ...this.files } };
  }
}

test("v2 project backup preserves every chapter, snapshot metadata and pending gaps", async () => {
  const prior = globalThis.JSZip;
  globalThis.JSZip = FakeZip;
  try {
    const project = createReaderProject({
      readerUrl: "https://reader.example", mangaSlug: "one-piece", language: "vi", name: "One Piece",
    });
    const reader = createOrAppendReaderChapter(project, {
      chapter: { slug: "chapter-1", number: 1, title: "Một" },
      readerPages: [{ id: "r1", width: 10, height: 20 }, { id: "r2", width: 10, height: 20 }],
      fingerprint: "f".repeat(64),
    });
    fillReaderPage(reader, 0, {
      id: "temporary", name: "001.webp", imageBlob: new Blob(["page-one"], { type: "image/webp" }),
      cleanBlob: null, width: 10, height: 20, regions: [], thumb: "thumb", keepOriginal: true,
    });
    addManualChapter(project, "Ngoại truyện");
    activeChapter(project).pages.push({
      id: "m1", name: "manual.png", imageBlob: new Blob(["manual"], { type: "image/png" }),
      cleanBlob: null, width: 5, height: 7, regions: [], thumb: "manual-thumb", keepOriginal: true,
    });
    const archive = await exportWorkspaceProject(project);
    assert.equal(archive.__fakeZip["project.json"] !== undefined, true);
    const restored = await importWorkspaceProject(archive, async (blob) => ({
      width: blob.size === 5 ? 5 : 10,
      height: blob.size === 5 ? 7 : 20,
    }));
    assert.notEqual(restored.id, project.id, "opening a backup is a new local library entry");
    assert.equal(restored.chapters.length, 2);
    const [readerChapter, manualChapter] = restored.chapters;
    assert.equal(readerChapter.kind, "reader");
    assert.equal(readerChapter.fingerprint, "f".repeat(64));
    assert.deepEqual(readerChapter.pages.map((page) => Boolean(page.pending)), [false, true]);
    assert.equal(await readerChapter.pages[0].imageBlob.text(), "page-one");
    assert.equal(readerChapter.pages[0].keepOriginal, true);
    assert.equal(manualChapter.kind, "manual");
    assert.equal(await manualChapter.pages[0].imageBlob.text(), "manual");
    assert.equal(manualChapter.pages[0].keepOriginal, true);
  } finally {
    globalThis.JSZip = prior;
  }
});
