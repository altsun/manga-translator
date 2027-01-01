import { uiTextIn, uiTemplate } from "./ui-locale.js";
const RETRYABLE_HTTP = new Set([408, 425, 429, 500, 502, 503, 504]);

export function imageFetchError(code, message, extra = {}) {
  const error = new Error(message);
  error.name = "ImageFetchError";
  error.code = code;
  Object.assign(error, extra);
  return error;
}

export function imageHttpError(status, contentType = "") {
  const type = String(contentType).toLowerCase().split(";")[0].trim();
  if (status === 401 || status === 403) {
    return imageFetchError("HTTP_ACCESS", uiTemplate("may-chu-anh-tu-choi-truy-cap-http-0", undefined, status), {
      status, retryable: false,
    });
  }
  if (status === 404 || status === 410) {
    return imageFetchError("HTTP_MISSING", uiTemplate("khong-tim-thay-anh-http-0", undefined, status), {
      status, retryable: false,
    });
  }
  if (status === 429) {
    return imageFetchError("HTTP_RATE", uiTextIn(null, "may-chu-anh-dang-gioi-han-tan-suat-http-429"), {
      status, retryable: true,
    });
  }
  return imageFetchError(
    RETRYABLE_HTTP.has(status) ? "HTTP_TRANSIENT" : "HTTP_ERROR",
    uiTemplate(type && !type.startsWith("image/") ? "may-chu-anh-tra-ve-http-0-1-khong-phai-anh" : "may-chu-anh-tra-ve-http-0", undefined, status),
    { status, retryable: RETRYABLE_HTTP.has(status) },
  );
}

export function isRetryableImageError(error) {
  return error?.retryable === true;
}

export function retryDelayMs(error, attempt, retryAfter = null) {
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(5000, seconds * 1000);
    const at = Date.parse(retryAfter);
    if (Number.isFinite(at)) return Math.min(5000, Math.max(0, at - Date.now()));
  }
  return Math.min(4000, 350 * 2 ** Math.max(0, attempt));
}

export function imageFailureMessage(errors, { proxyEnabled = false } = {}) {
  const last = errors.at(-1);
  const direct = errors.find((error) => error?.service !== "weserv");
  const primary = direct || last;
  let message = primary?.message || uiTextIn(null, "khong-tai-duoc-anh-2");
  if (primary?.code === "CORS") {
    message = uiTextIn(null, "host-anh-khong-cho-trinh-duyet-doc-du-lieu-anh-t");
  } else if (primary?.code === "IMAGE_LOAD") {
    message = uiTextIn(null, "khong-tai-duoc-anh-sai-url-mang-loi-hoac-host-da");
  } else if (primary?.code === "NOT_IMAGE") {
    message = uiTextIn(null, "url-tra-ve-noi-dung-khong-phai-anh-co-the-la-tra");
  }
  if (proxyEnabled) {
    return uiTemplate("0-ca-proxy-anh-tuy-chon-cung-khong-tai-duoc-hay-", undefined, message);
  }
  return uiTemplate("0-neu-chap-nhan-gui-url-anh-cho-images-weserv-nl", undefined, message);
}
