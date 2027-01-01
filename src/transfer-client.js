import { uiTextIn, uiTemplate } from "./ui-locale.js";
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const FINGERPRINT = /^[0-9a-f]{64}$/;

export class TransferHttpError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "TransferHttpError";
    this.status = status;
  }
}

export function safeReaderOrigin(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === "https:") return url.origin;
    if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return url.origin;
  } catch {
    /* invalid */
  }
  return null;
}

/** Đọc mã và reader origin từ fragment; fragment không được gửi lên web server tĩnh. */
export function parseTransferLaunchHash(hash) {
  const params = new URLSearchParams(String(hash || "").replace(/^#/, ""));
  const code = params.get("readerTransfer") || "";
  const readerOrigin = safeReaderOrigin(params.get("reader") || "");
  if (!TOKEN.test(code) || !readerOrigin) return null;
  return { code, readerOrigin };
}

async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err?.name === "AbortError" || controller.signal.aborted) {
      throw new TransferHttpError(uiTextIn(null, "ket-noi-manga-reader-qua-thoi-gian-cho"), 0);
    }
    throw new TransferHttpError(uiTextIn(null, "khong-ket-noi-duoc-manga-reader-kiem-tra-mang-ro"), 0);
  } finally {
    clearTimeout(timer);
  }
}

async function errorFromResponse(res) {
  const data = await res.json().catch(() => ({}));
  return new TransferHttpError(data.error || uiTemplate("manga-reader-tra-ve-loi-0", undefined, res.status), res.status);
}

function validateManifest(data, expectedOrigin) {
  if (!data || typeof data !== "object" || !TOKEN.test(data.token || "")) {
    throw new TransferHttpError(uiTextIn(null, "phan-hoi-phien-chuyen-khong-hop-le"), 502);
  }
  if (safeReaderOrigin(data.readerUrl) !== expectedOrigin) {
    throw new TransferHttpError(uiTextIn(null, "manga-reader-tra-ve-origin-khong-khop-lien-ket"), 502);
  }
  if (!data.manga || typeof data.manga.slug !== "string" || !data.manga.slug ||
      !["vi", "en", "und"].includes(data.language) || !Array.isArray(data.chapters)) {
    throw new TransferHttpError(uiTextIn(null, "manifest-truyen-tu-manga-reader-khong-hop-le"), 502);
  }
  const seen = new Set();
  const chapters = data.chapters.map((chapter) => {
    const id = String(chapter?.id || "");
    if (!id || seen.has(id)) throw new TransferHttpError(uiTextIn(null, "manifest-co-chuong-thieu-hoac-trung-ma"), 502);
    seen.add(id);
    return {
      id,
      number: Number.isFinite(Number(chapter.number)) ? Number(chapter.number) : null,
      title: typeof chapter.title === "string" ? chapter.title : "",
      pageCount: Math.max(0, Number(chapter.pageCount) || 0),
    };
  });
  return {
    token: data.token,
    readerUrl: expectedOrigin,
    manga: { slug: data.manga.slug, title: typeof data.manga.title === "string" ? data.manga.title : "" },
    language: data.language,
    focusChapter: typeof data.focusChapter === "string" && data.focusChapter ? data.focusChapter : null,
    chapters,
    expiresAt: Number(data.expiresAt) || 0,
    idleExpiresAt: Number(data.idleExpiresAt) || 0,
  };
}

/** Đổi mã một lần thành phiên trong bộ nhớ. Không tự thử lại vì mã đã có thể bị tiêu thụ. */
export async function redeemTransfer(readerOrigin, code, { fetch: fetchImpl = fetch } = {}) {
  const origin = safeReaderOrigin(readerOrigin);
  if (!origin || !TOKEN.test(code)) throw new TransferHttpError(uiTextIn(null, "lien-ket-chuyen-khong-hop-le-2"), 400);
  const res = await fetchWithTimeout(fetchImpl, `${origin}/api/transfer/redeem`, {
    method: "POST",
    mode: "cors",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  }, 15_000);
  if (!res.ok) throw await errorFromResponse(res);
  return validateManifest(await res.json(), origin);
}

function authHeaders(token, extra = {}) {
  if (!TOKEN.test(token || "")) throw new TransferHttpError(uiTextIn(null, "thieu-phien-chuyen"), 401);
  return { ...extra, Authorization: `Bearer ${token}` };
}

export async function fetchTransferChapter(
  readerOrigin,
  token,
  chapterId,
  { fetch: fetchImpl = fetch } = {},
) {
  const origin = safeReaderOrigin(readerOrigin);
  if (!origin) throw new TransferHttpError(uiTextIn(null, "origin-manga-reader-khong-hop-le"), 400);
  const url = new URL("/api/transfer/chapter", origin);
  url.searchParams.set("slug", chapterId);
  const res = await fetchWithTimeout(fetchImpl, url.href, {
    method: "GET",
    mode: "cors",
    credentials: "omit",
    headers: authHeaders(token),
  }, 30_000);
  if (!res.ok) throw await errorFromResponse(res);
  const data = await res.json();
  if (!data || !data.chapter || !Array.isArray(data.pages) || !FINGERPRINT.test(data.fingerprint || "")) {
    throw new TransferHttpError(uiTextIn(null, "danh-sach-trang-tu-manga-reader-khong-hop-le"), 502);
  }
  const seen = new Set();
  const pages = data.pages.map((page) => {
    const id = String(page?.id || "");
    const width = Number(page.width);
    const height = Number(page.height);
    if (!id || seen.has(id) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new TransferHttpError(uiTextIn(null, "danh-sach-trang-tu-manga-reader-bi-trung-hoac-th"), 502);
    }
    seen.add(id);
    return { id, width, height, mime: typeof page.mime === "string" ? page.mime : "image/webp" };
  });
  if (Number(data.chapter.pageCount) !== pages.length) {
    throw new TransferHttpError(uiTextIn(null, "so-trang-manifest-khong-khop-danh-sach-trang-thu"), 502);
  }
  return {
    chapter: {
      id: chapterId,
      number: Number(data.chapter.number),
      title: typeof data.chapter.title === "string" ? data.chapter.title : "",
      pageCount: pages.length,
    },
    pages,
    fingerprint: data.fingerprint,
  };
}

export async function fetchTransferImageBlob(
  readerOrigin,
  token,
  chapterId,
  pageId,
  { fetch: fetchImpl = fetch } = {},
) {
  const origin = safeReaderOrigin(readerOrigin);
  if (!origin) throw new TransferHttpError(uiTextIn(null, "origin-manga-reader-khong-hop-le-2"), 400);
  const url = new URL("/api/transfer/image", origin);
  url.searchParams.set("chapter", chapterId);
  url.searchParams.set("page", pageId);
  const res = await fetchWithTimeout(fetchImpl, url.href, {
    method: "GET",
    mode: "cors",
    credentials: "omit",
    headers: authHeaders(token),
  }, 30_000);
  if (!res.ok) throw await errorFromResponse(res);
  const type = (res.headers.get("content-type") || "").toLowerCase();
  if (!type.startsWith("image/")) throw new TransferHttpError(uiTextIn(null, "manga-reader-khong-tra-ve-tep-anh"), 502);
  const blob = await res.blob();
  if (blob.size <= 32) throw new TransferHttpError(uiTextIn(null, "anh-tu-manga-reader-rong"), 502);
  return blob;
}
