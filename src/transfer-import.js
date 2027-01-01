import {
  TransferHttpError,
  fetchTransferChapter,
  fetchTransferImageBlob,
} from "./transfer-client.js";
import {
  assertUniqueWorkspacePageIds,
  chapterIsComplete,
  chapterMissingCount,
  createOrAppendReaderChapter,
  fillReaderPage,
  manifestPlaceholders,
  switchChapter,
} from "./workspace-model.js";
import { uiTextIn } from "./ui-locale.js";

function fatalTransferError(err) {
  return err instanceof TransferHttpError
    && (err.status === 0 || err.status === 401 || err.status === 403 || err.status === 410
      || err.status === 429 || err.status >= 500);
}

/**
 * Nhập/tải bù một chương reader. Chỉ thay snapshot cũ khi caller truyền replaceExisting=true
 * sau khi người dùng đã xác nhận rõ rằng bản dịch của chương đó sẽ bị thay.
 */
export async function importReaderChapter({
  project,
  chapterMeta,
  readerOrigin,
  token,
  replaceExisting = false,
  loadChapter = fetchTransferChapter,
  loadImage = fetchTransferImageBlob,
  makePage,
  persist,
  onReplace,
  confirmReplace,
  onProgress,
}) {
  const detail = await loadChapter(readerOrigin, token, chapterMeta.id);
  let chapter = project.chapters.find((item) => item.kind === "reader" && item.sourceId === chapterMeta.id);

  if (chapter && chapter.fingerprint !== detail.fingerprint) {
    const accepted = replaceExisting || (confirmReplace ? await confirmReplace(chapter, detail) : false);
    if (!accepted) {
      return { status: "changed", chapter, detail };
    }
    const before = {
      fingerprint: chapter.fingerprint, readerPageIds: chapter.readerPageIds,
      readerComplete: chapter.readerComplete, importedAt: chapter.importedAt,
      pages: chapter.pages, activePageId: chapter.activePageId,
    };
    const staged = {
      fingerprint: detail.fingerprint,
      readerPageIds: detail.pages.map((page) => page.id),
      readerComplete: false,
      importedAt: null,
      pages: manifestPlaceholders(detail.pages, chapter.id),
      activePageId: null,
    };
    assertUniqueWorkspacePageIds(project.chapters.map((row) => row === chapter ? { ...row, ...staged } : row));
    Object.assign(chapter, staged);
    try { await persist(project); }
    catch (err) { Object.assign(chapter, before); throw err; }
    // Invalidate cached old images only after the replacement was committed.
    onReplace?.({ ...chapter, ...before });
  }

  if (!chapter) {
    chapter = createOrAppendReaderChapter({ id: project.id, chapters: [] }, {
      chapter: detail.chapter,
      readerPages: detail.pages,
      fingerprint: detail.fingerprint,
    });
    const before = project.chapters;
    const staged = [...before, chapter];
    assertUniqueWorkspacePageIds(staged);
    project.chapters = staged;
    try { await persist(project); }
    catch (err) { project.chapters = before; throw err; }
  }

  switchChapter(project, chapter.id);
  if (chapterIsComplete(chapter)) {
    return { status: "complete", chapter, detail, skippedExisting: true, failed: [], error: null };
  }

  const failed = [];
  let fatalError = null;
  const total = detail.pages.length;
  for (let index = 0; index < total; index++) {
    const expected = chapter.pages[index];
    if (!expected?.pending) continue;
    try {
      const blob = await loadImage(readerOrigin, token, chapterMeta.id, expected.readerPageId);
      const page = await makePage(
        blob,
        expected.name || `${String(index + 1).padStart(3, "0")}.webp`,
        null,
      );
      const wasComplete = chapter.readerComplete;
      fillReaderPage(chapter, index, page);
      try { await persist(project); }
      catch (err) {
        chapter.pages[index] = expected;
        chapter.readerComplete = wasComplete;
        throw err;
      }
      onProgress?.({ index, completed: index + 1, total, remaining: chapterMissingCount(chapter) });
    } catch (err) {
      failed.push({ index, pageId: expected.readerPageId, message: err?.message || uiTextIn(null, "khong-tai-duoc-trang") });
      onProgress?.({ index, completed: index + 1, total, remaining: chapterMissingCount(chapter), failed: err });
      if (fatalTransferError(err)) {
        fatalError = err;
        break;
      }
    }
  }
  const previousImportedAt = chapter.importedAt;
  chapter.importedAt = chapterIsComplete(chapter) ? new Date().toISOString() : chapter.importedAt;
  try { await persist(project); }
  catch (err) { chapter.importedAt = previousImportedAt; throw err; }
  return {
    status: chapterIsComplete(chapter) ? "complete" : "partial",
    chapter,
    detail,
    failed,
    error: fatalError,
  };
}

/** Nhập lần lượt các chương đã chọn; lỗi/quota của một chương không xoá phần đã lưu. */
export async function importReaderChapters({
  project,
  manifest,
  selectedChapterIds,
  replaceExistingIds = new Set(),
  ...deps
}) {
  const byId = new Map(manifest.chapters.map((chapter) => [chapter.id, chapter]));
  const results = [];
  for (const chapterId of selectedChapterIds) {
    const meta = byId.get(chapterId);
    if (!meta) continue;
    deps.onChapterStart?.(meta, results.length, selectedChapterIds.length);
    try {
      const result = await importReaderChapter({
        ...deps,
        project,
        chapterMeta: meta,
        replaceExisting: replaceExistingIds.has(chapterId),
      });
      results.push({ chapterId, ...result });
      deps.onChapterDone?.(meta, result, results.length, selectedChapterIds.length);
      if (result.error) break;
    } catch (err) {
      const failure = {
        chapterId,
        status: "failed",
        error: err,
        failed: [],
        fatal: err?.name === "QuotaExceededError",
      };
      results.push(failure);
      deps.onChapterDone?.(meta, failure, results.length, selectedChapterIds.length);
      if (failure.fatal || fatalTransferError(err)) break;
    }
  }
  return results;
}
