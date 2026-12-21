import assert from "node:assert/strict";
import test from "node:test";
import { exportWorkspaceProject, importWorkspaceProject } from "../src/workspace.js";
import { makeRegion } from "../src/regions.js";
import {
  activeChapter,
  addManualChapter,
  createOrAppendReaderChapter,
  createReaderProject,
  fillReaderPage,
  makeProject,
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
    project.translationProfile = {
      version: 1,
      style: { preset: "natural", formality: "neutral", fidelity: "balanced", localization: "medium",
        honorifics: "keep", notes: "Giọng học đường", textTypes: {} },
      characters: [
        { id: "hung", name: "Hùng", aliases: ["H"], ageGroup: "học sinh", gender: "",
          role: "học sinh", socialGroup: "peer", politeness: "casual", dialect: "", notes: "" },
        { id: "lan", name: "Lan", aliases: [], ageGroup: "học sinh", gender: "",
          role: "học sinh", socialGroup: "peer", politeness: "casual", dialect: "", notes: "" },
      ],
      addressRules: [
        { id: "hung-lan", label: "Bạn cùng lớp", speakerId: "hung", listenerId: "lan",
          listenerGroup: "", selfTerm: "tớ", addressTerm: "cậu", enforcement: "locked",
          startChapter: 1, endChapter: 20 },
      ],
      chapters: {
        [reader.id]: { summary: "Hai người gặp nhau", castNotes: "Hùng, Lan", manualNotes: "Lan giận Hùng" },
      },
    };
    project.profileHistory = [{
      id: "rev-1", at: "2026-01-01T00:00:00.000Z", reason: "Khởi tạo",
      profile: { style: { preset: "formal" }, characters: [], addressRules: [], chapters: {} },
    }];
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
    assert.equal(restored.translationProfile.characters.length, 2);
    assert.equal(restored.translationProfile.characters[0].aliases[0], "H");
    assert.equal(restored.translationProfile.addressRules[0].selfTerm, "tớ");
    assert.equal(restored.translationProfile.addressRules[0].enforcement, "locked");
    assert.equal(restored.translationProfile.chapters[reader.id].manualNotes, "Lan giận Hùng");
    assert.equal(restored.translationProfile.style.notes, "Giọng học đường");
    assert.equal(restored.profileHistory.length, 1);
    assert.equal(restored.profileHistory[0].reason, "Khởi tạo");
  } finally {
    globalThis.JSZip = prior;
  }
});

test("pending cleanup review raster is withheld from legacy chapter and restored via v3 recovery entry", async () => {
  const prior = globalThis.JSZip;
  globalThis.JSZip = FakeZip;
  try {
    const project = makeProject({ name: "review backup" });
    addManualChapter(project, "Chương");
    const chapter = project.chapters.at(-1);
    const pendingRegion = {
      ...makeRegion({ cls: "text_free", box: { x: 1, y: 1, w: 2, h: 2 }, id: "r1" }),
      cleanupReview: { status: "pending", applied: true, shape: { kind: "rect", x: 0, y: 0, w: 2, h: 2 } },
    };
    pendingRegion.style = { ...pendingRegion.style, eraseMode: "legacy-weird" };
    chapter.pages = [{ id: "waiting", pending: true, imageBlob: null }, {
      id: "p1", name: "p1.png", width: 10, height: 10, pending: false,
      imageBlob: new Blob(["original"], { type: "image/png" }),
      cleanBlob: new Blob(["clean"], { type: "image/png" }),
      regions: [pendingRegion],
    }];
    chapter.activePageId = "p1";
    const archive = await exportWorkspaceProject(project);
    const outer = JSON.parse(archive.__fakeZip["project.json"]);
    const outerChapter = outer.chapters.find((item) => item.pages.some((page) => page.id === "p1"));
    const outerPage = outerChapter.pages.find((page) => page.id === "p1");
    const recovery = outerPage.reviewCleanFile;
    assert.match(recovery, /^review-clean\/\d{4}-0001\.png$/);
    assert.ok(archive.__fakeZip[recovery]);
    assert.equal(outerPage.regions[0].style.eraseMode, "text",
      "protected outer regions normalize unsupported legacy erase modes");
    assert.equal(pendingRegion.style.eraseMode, "legacy-weird", "export must not mutate live regions");
    const inner = await FakeZip.loadAsync(archive.__fakeZip[outerChapter.chapterFile]);
    const chapterMeta = JSON.parse(inner.files["project.json"]);
    assert.ok(!chapterMeta.pages.find((page) => page.id === "p1").cleanFile,
      "old standalone chapter reader must not receive the pending raster");
    assert.equal(chapterMeta.pages.find((page) => page.id === "p1").regions[0].style.eraseMode, "none",
      "standalone chapter suppresses erasure");
    const restored = await importWorkspaceProject(archive, async () => ({ width: 10, height: 10 }));
    const restoredPage = restored.chapters.flatMap((item) => item.pages).find((page) => page.id === "p1");
    assert.equal(await restoredPage.cleanBlob.text(), "clean");
    assert.equal(restoredPage.regions[0].cleanupReview.status, "pending");
    assert.equal(restoredPage.regions[0].cleanupReview.applied, false);
    assert.equal(restoredPage.regions[0].style.eraseMode, "text");
  } finally {
    globalThis.JSZip = prior;
  }
});

test("legacy ID-less pending rows can be backed up without rewriting source metadata", async () => {
  const prior = globalThis.JSZip;
  globalThis.JSZip = FakeZip;
  try {
    const project = createReaderProject({
      readerUrl: "https://reader.example", mangaSlug: "synthetic", language: "vi",
    });
    const first = createOrAppendReaderChapter(project, {
      chapter: { id: "chapter-1" },
      readerPages: [{ id: "r1" }, { id: "r2" }, { id: "r3" }],
    });
    fillReaderPage(first, 0, {
      name: "001.png", imageBlob: new Blob(["original"], { type: "image/png" }),
      width: 10, height: 20, regions: [],
    });
    delete first.pages[1].id;
    first.pages[2].id = null;
    const second = addManualChapter(project, "Synthetic second chapter");
    second.pages = [{
      id: "legacy-pending:1:2", imageBlob: new Blob(["second"], { type: "image/png" }),
      width: 10, height: 20, regions: [],
    }, { id: "legacy-pending:1:2:1", pending: true }];
    const before = structuredClone(project.chapters);
    const archive = await exportWorkspaceProject(project);
    const meta = JSON.parse(archive.__fakeZip["project.json"]);
    assert.deepEqual(meta.chapters.map(c => c.pages.map(p => p.id)), [
      [before[0].pages[0].id, "legacy-pending:1:2:2", "legacy-pending:1:3"],
      ["legacy-pending:1:2", "legacy-pending:1:2:1"],
    ]);
    const restored = await importWorkspaceProject(archive, async () => ({ width: 10, height: 20 }));
    assert.deepEqual(restored.chapters.map(c => c.pages.map(p => p.id)),
      meta.chapters.map(c => c.pages.map(p => p.id)));
    assert.equal(await restored.chapters[0].pages[0].imageBlob.text(), "original");
    assert.equal(await restored.chapters[1].pages[0].imageBlob.text(), "second");
    assert.deepEqual(restored.chapters[0].pages.map(p => p.readerPageId), ["r1", "r2", "r3"]);
    assert.deepEqual(project.chapters, before);
  } finally {
    globalThis.JSZip = prior;
  }
});
