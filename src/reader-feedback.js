import { uiTextIn } from "./ui-locale.js";
export const READER_FEEDBACK_VERSION = 1;

export class ReaderFeedbackError extends Error {
  constructor(message, code = "invalid-feedback") {
    super(message);
    this.name = "ReaderFeedbackError";
    this.code = code;
  }
}

function encodeBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

function decodeBase64Url(value) {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") +
    "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

// Versioned text layer: project/chapter/page/region ids are copied from the
// workspace, and each page names the reader image revision it describes.
export function buildReaderFeedbackLayer(project) {
  if (!project || typeof project.id !== "string" || !project.id) {
    throw new ReaderFeedbackError(uiTextIn(null, "project-thieu-ma-on-dinh"), "invalid-project");
  }
  const chapters = [];
  for (const chapter of project.chapters || []) {
    if (chapter.kind !== "reader" || !chapter.sourceId) continue;
    const pages = [];
    for (const [index, page] of (chapter.pages || []).entries()) {
      if (page.pending) continue;
      const imageRevision = chapter.fingerprint || page.imageRevision || null;
      pages.push({
        pageId: page.id,
        sourcePageId: page.readerPageId ?? chapter.readerPageIds?.[index] ?? null,
        index,
        imageRevision,
        regions: (page.regions || []).map((region, regionIndex) => ({
          regionId: region.id,
          index: regionIndex,
          source: region.source || "",
          text: region.text || "",
          bounds: { x: region.x ?? null, y: region.y ?? null, w: region.w ?? null, h: region.h ?? null },
        })),
      });
    }
    chapters.push({
      chapterId: chapter.id,
      sourceChapterId: chapter.sourceId,
      title: chapter.title || "",
      number: chapter.number ?? null,
      imageRevision: chapter.fingerprint || null,
      pages,
    });
  }
  return {
    version: READER_FEEDBACK_VERSION,
    projectId: project.id,
    chapters,
  };
}

export function createReaderFeedbackLink(layer, {
  chapterId, pageId, regionId, now = Date.now(), expiresInMs = 60 * 60 * 1000,
} = {}) {
  if (!layer || layer.version !== READER_FEEDBACK_VERSION) {
    throw new ReaderFeedbackError(uiTextIn(null, "lop-van-ban-reader-khong-dung-phien-ban"), "unsupported-layer");
  }
  if (!Number.isFinite(expiresInMs) || expiresInMs <= 0 || expiresInMs > 7 * 24 * 60 * 60 * 1000) {
    throw new ReaderFeedbackError(uiTextIn(null, "thoi-han-lien-ket-phan-hoi-khong-hop-le"), "invalid-expiry");
  }
  const chapter = layer.chapters.find((item) => item.chapterId === chapterId);
  const page = chapter?.pages.find((item) => item.pageId === pageId);
  const region = page?.regions.find((item) => item.regionId === regionId);
  if (!chapter || !page || !region || !page.imageRevision) {
    throw new ReaderFeedbackError(uiTextIn(null, "khong-tim-thay-vi-tri-phan-hoi-trong-lop-van-ban"), "unknown-target");
  }
  const payload = {
    version: READER_FEEDBACK_VERSION,
    projectId: layer.projectId,
    chapterId: chapter.chapterId,
    sourceChapterId: chapter.sourceChapterId,
    pageId: page.pageId,
    sourcePageId: page.sourcePageId,
    regionId: region.regionId,
    imageRevision: page.imageRevision,
    expiresAt: Math.round(now + expiresInMs),
  };
  return { payload, hash: `#readerFeedback=${encodeBase64Url(JSON.stringify(payload))}` };
}

export function validateReaderFeedbackPayload(payload, { now = Date.now() } = {}) {
  if (!payload || payload.version !== READER_FEEDBACK_VERSION) {
    throw new ReaderFeedbackError(uiTextIn(null, "phien-ban-phan-hoi-reader-khong-duoc-ho-tro"), "unsupported-version");
  }
  if (typeof payload.projectId !== "string" || !payload.projectId ||
      typeof payload.chapterId !== "string" || !payload.chapterId ||
      typeof payload.pageId !== "string" || !payload.pageId ||
      typeof payload.regionId !== "string" || !payload.regionId ||
      typeof payload.imageRevision !== "string" || !payload.imageRevision) {
    throw new ReaderFeedbackError(uiTextIn(null, "lien-ket-phan-hoi-reader-thieu-dinh-danh-on-dinh"), "invalid-payload");
  }
  if (!Number.isFinite(payload.expiresAt) || payload.expiresAt <= now) {
    throw new ReaderFeedbackError(uiTextIn(null, "lien-ket-phan-hoi-reader-da-het-han"), "expired-link");
  }
  return payload;
}

export function parseReaderFeedbackHash(hash, { now = Date.now() } = {}) {
  const text = String(hash || "");
  const match = text.match(/(?:^|[#&])readerFeedback=([A-Za-z0-9_-]+)/);
  if (!match) {
    if (/(?:^|[#&])readerFeedback=/.test(text)) {
      throw new ReaderFeedbackError(uiTextIn(null, "lien-ket-phan-hoi-reader-khong-hop-le"), "invalid-link");
    }
    return null;
  }
  let payload;
  try {
    payload = JSON.parse(decodeBase64Url(match[1]));
  } catch {
    throw new ReaderFeedbackError(uiTextIn(null, "lien-ket-phan-hoi-reader-khong-hop-le-2"), "invalid-link");
  }
  return validateReaderFeedbackPayload(payload, { now });
}

export function resolveReaderFeedbackTarget(layer, payload, { now = Date.now() } = {}) {
  if (!layer || layer.version !== READER_FEEDBACK_VERSION) {
    throw new ReaderFeedbackError(uiTextIn(null, "lop-van-ban-reader-khong-dung-phien-ban-2"), "unsupported-layer");
  }
  validateReaderFeedbackPayload(payload, { now });
  if (payload.projectId !== layer.projectId) {
    throw new ReaderFeedbackError(uiTextIn(null, "phan-hoi-thuoc-project-khac"), "wrong-project");
  }
  const chapter = layer.chapters.find((item) => item.chapterId === payload.chapterId);
  if (!chapter) throw new ReaderFeedbackError(uiTextIn(null, "khong-con-chuong-tuong-ung-2"), "missing-chapter");
  if (chapter.imageRevision !== payload.imageRevision) {
    throw new ReaderFeedbackError(uiTextIn(null, "anh-chuong-da-thay-doi-phan-hoi-da-cu"), "stale-image-revision");
  }
  const page = chapter.pages.find((item) => item.pageId === payload.pageId);
  if (!page) throw new ReaderFeedbackError(uiTextIn(null, "khong-con-trang-tuong-ung"), "missing-page");
  if (page.imageRevision !== payload.imageRevision) {
    throw new ReaderFeedbackError(uiTextIn(null, "anh-trang-da-thay-doi-phan-hoi-da-cu"), "stale-image-revision");
  }
  const region = page.regions.find((item) => item.regionId === payload.regionId);
  if (!region) throw new ReaderFeedbackError(uiTextIn(null, "khong-con-vung-chu-tuong-ung"), "missing-region");
  return {
    projectId: layer.projectId,
    chapterId: chapter.chapterId,
    pageId: page.pageId,
    regionId: region.regionId,
  };
}
