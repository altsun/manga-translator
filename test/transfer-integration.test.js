import assert from "node:assert/strict";
import test from "node:test";
import {
  TransferHttpError,
  fetchTransferChapter,
  parseTransferLaunchHash,
  redeemTransfer,
} from "../src/transfer-client.js";
import {
  importReaderChapter,
  importReaderChapters,
} from "../src/transfer-import.js";
import {
  activeChapter,
  chapterIsComplete,
  chapterMissingCount,
  createReaderProject,
} from "../src/workspace-model.js";

const TOKEN = "A".repeat(43);
const FINGERPRINT = "a".repeat(64);

test("launch fragment carries a one-time code and safe reader origin only", () => {
  assert.deepEqual(parseTransferLaunchHash(
    `#readerTransfer=${TOKEN}&reader=${encodeURIComponent("https://reader.example")}`,
  ), { code: TOKEN, readerOrigin: "https://reader.example" });
  assert.equal(parseTransferLaunchHash(`#readerTransfer=short&reader=https%3A%2F%2Freader.example`), null);
  assert.equal(parseTransferLaunchHash(`#readerTransfer=${TOKEN}&reader=http%3A%2F%2Freader.example`), null);
  assert.deepEqual(parseTransferLaunchHash(`#readerTransfer=${TOKEN}&reader=http%3A%2F%2Flocalhost%3A3000`),
    { code: TOKEN, readerOrigin: "http://localhost:3000" });
});

test("redeem sends no cookies, never follows a mismatched manifest origin, and validates token", async () => {
  let request;
  const good = (overrides = {}) => Response.json({
    token: TOKEN,
    readerUrl: "https://reader.example",
    manga: { slug: "one-piece", title: "One Piece" },
    language: "vi",
    focusChapter: "c1",
    chapters: [{ id: "c1", number: 1, title: "Một", pageCount: 2 }],
    expiresAt: 2000,
    idleExpiresAt: 1000,
    ...overrides,
  });
  const manifest = await redeemTransfer("https://reader.example", TOKEN, {
    fetch: async (url, init) => {
      request = { url, init };
      return good();
    },
  });
  assert.equal(request.url, "https://reader.example/api/transfer/redeem");
  assert.equal(request.init.credentials, "omit");
  assert.equal(request.init.mode, "cors");
  assert.equal(manifest.focusChapter, "c1");
  assert.deepEqual(manifest.chapters, [{ id: "c1", number: 1, title: "Một", pageCount: 2 }]);
  await assert.rejects(redeemTransfer("https://reader.example", TOKEN, {
    fetch: async () => good({ readerUrl: "https://evil.example" }),
  }), /origin không khớp/i);
  await assert.rejects(redeemTransfer("https://reader.example", TOKEN, {
    fetch: async () => good({ token: "short" }),
  }), /không hợp lệ/i);
  await assert.rejects(redeemTransfer("http://reader.example", TOKEN, {
    fetch: async () => assert.fail("must reject before fetch"),
  }), /không hợp lệ/i);
});

test("chapter download uses bearer auth in memory and rejects a truncated page list", async () => {
  let seen;
  const payload = {
    chapter: { number: 1, title: "Một", pageCount: 2 },
    pages: [
      { id: "p1", width: 100, height: 200, mime: "image/webp" },
      { id: "p2", width: 100, height: 200, mime: "image/webp" },
    ],
    fingerprint: FINGERPRINT,
  };
  const detail = await fetchTransferChapter("https://reader.example", TOKEN, "c1", {
    fetch: async (url, init) => {
      seen = { url, init };
      return Response.json(payload);
    },
  });
  assert.equal(new URL(seen.url).searchParams.get("slug"), "c1");
  assert.equal(seen.init.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(seen.init.credentials, "omit");
  assert.equal(detail.pages.length, 2);
  await assert.rejects(fetchTransferChapter("https://reader.example", TOKEN, "c1", {
    fetch: async () => Response.json({ ...payload, pages: payload.pages.slice(0, 1) }),
  }), /không khớp/i);
});

function fixtureChapter(slug, count, fingerprint = FINGERPRINT) {
  return {
    chapter: { id: slug, number: 1, title: slug, pageCount: count },
    pages: Array.from({ length: count }, (_, index) => ({
      id: `${slug}-p${index + 1}`, width: 100, height: 200, mime: "image/webp",
    })),
    fingerprint,
  };
}

function makeProjectAndHarness({ failures = new Map(), detail } = {}) {
  const project = createReaderProject({ readerUrl: "https://reader.example", mangaSlug: "manga", language: "vi" });
  const fetched = [];
  const persisted = [];
  const h = {
    project,
    fetched,
    persisted,
    loadChapter: async () => detail || fixtureChapter("c1", 3),
    loadImage: async (_origin, _token, _chapterId, pageId) => {
      fetched.push(pageId);
      const failure = failures.get(pageId);
      if (failure) {
        failures.delete(pageId);
        throw failure;
      }
      return new Blob([`bytes:${pageId}`], { type: "image/webp" });
    },
    makePage: async (blob, name) => ({ id: "temporary", name, imageBlob: blob, width: 100, height: 200, regions: [] }),
    persist: async (model) => { persisted.push(model.activeId || model.id); },
  };
  return h;
}

test("reader import fills missing pages in order, saves progress and retries only gaps", async () => {
  const failures = new Map([["c1-p2", new TransferHttpError("missing", 404)]]);
  const h = makeProjectAndHarness({ failures });
  const first = await importReaderChapter({
    ...h,
    chapterMeta: { id: "c1" },
    readerOrigin: "https://reader.example",
    token: TOKEN,
  });
  assert.equal(first.status, "partial");
  assert.deepEqual(h.fetched, ["c1-p1", "c1-p2", "c1-p3"]);
  const chapter = activeChapter(h.project);
  assert.deepEqual(chapter.pages.map((page) => page.pending), [false, true, false]);
  assert.equal(chapterMissingCount(chapter), 1);
  assert.ok(h.persisted.length >= 2, "each successful page is persisted");

  h.fetched.length = 0;
  const second = await importReaderChapter({
    ...h,
    chapterMeta: { id: "c1" },
    readerOrigin: "https://reader.example",
    token: TOKEN,
  });
  assert.equal(second.status, "complete");
  assert.deepEqual(h.fetched, ["c1-p2"]);
  assert.equal(chapterIsComplete(chapter), true);
  assert.deepEqual(
    await Promise.all(chapter.pages.map((page) => page.imageBlob.text())),
    ["bytes:c1-p1", "bytes:c1-p2", "bytes:c1-p3"],
  );
});

test("changed reader snapshots require explicit replacement and otherwise keep old pages", async () => {
  const h = makeProjectAndHarness();
  await importReaderChapter({
    ...h, chapterMeta: { id: "c1" }, readerOrigin: "https://reader.example", token: TOKEN,
  });
  const oldChapter = activeChapter(h.project);
  const oldFirst = oldChapter.pages[0];
  h.loadChapter = async () => fixtureChapter("c1", 2, "b".repeat(64));
  h.fetched.length = 0;
  const changed = await importReaderChapter({
    ...h, chapterMeta: { id: "c1" }, readerOrigin: "https://reader.example", token: TOKEN,
  });
  assert.equal(changed.status, "changed");
  assert.equal(h.fetched.length, 0);
  assert.equal(oldChapter.pages[0], oldFirst);

  let dropped = 0;
  const replaced = await importReaderChapter({
    ...h,
    chapterMeta: { id: "c1" },
    readerOrigin: "https://reader.example",
    token: TOKEN,
    confirmReplace: async () => true,
    onReplace: () => { dropped++; },
  });
  assert.equal(dropped, 1);
  assert.equal(replaced.status, "complete");
  assert.equal(oldChapter.pages.length, 2);
  assert.equal(oldChapter.fingerprint, "b".repeat(64));
});

test("batch import stops on an expired/quota error while keeping completed chapters", async () => {
  const h = makeProjectAndHarness({ failures: new Map([["c1-p2", new TransferHttpError("quota", 429)]]) });
  let chaptersRequested = 0;
  const results = await importReaderChapters({
    ...h,
    manifest: {
      readerOrigin: "https://reader.example",
      readerUrl: "https://reader.example",
      token: TOKEN,
      chapters: [{ id: "c1" }, { id: "c2" }],
    },
    selectedChapterIds: ["c1", "c2"],
    readerOrigin: "https://reader.example",
    token: TOKEN,
    loadChapter: async (_origin, _token, id) => {
      chaptersRequested++;
      return fixtureChapter(id, 3);
    },
  });
  assert.equal(results.length, 1);
  assert.equal(chaptersRequested, 1);
  assert.equal(results[0].status, "partial");
  assert.equal(results[0].error.status, 429);
  assert.deepEqual(activeChapter(h.project).pages.map((page) => page.pending), [false, true, true]);
});
