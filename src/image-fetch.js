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
    return imageFetchError("HTTP_ACCESS", `Máy chủ ảnh từ chối truy cập (HTTP ${status}).`, {
      status, retryable: false,
    });
  }
  if (status === 404 || status === 410) {
    return imageFetchError("HTTP_MISSING", `Không tìm thấy ảnh (HTTP ${status}).`, {
      status, retryable: false,
    });
  }
  if (status === 429) {
    return imageFetchError("HTTP_RATE", "Máy chủ ảnh đang giới hạn tần suất (HTTP 429).", {
      status, retryable: true,
    });
  }
  return imageFetchError(
    RETRYABLE_HTTP.has(status) ? "HTTP_TRANSIENT" : "HTTP_ERROR",
    `Máy chủ ảnh trả về HTTP ${status}${type && !type.startsWith("image/") ? " (không phải ảnh)" : ""}.`,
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
  let message = primary?.message || "Không tải được ảnh.";
  if (primary?.code === "CORS") {
    message = "Host ảnh không cho trình duyệt đọc dữ liệu ảnh (thiếu CORS).";
  } else if (primary?.code === "IMAGE_LOAD") {
    message = "Không tải được ảnh: sai URL, mạng lỗi hoặc host đang chặn hotlink/CORS.";
  } else if (primary?.code === "NOT_IMAGE") {
    message = "URL trả về nội dung không phải ảnh (có thể là trang HTML hoặc link tải xuống).";
  }
  if (proxyEnabled) {
    return `${message} Cả proxy ảnh tùy chọn cũng không tải được; hãy thử URL ảnh khác.`;
  }
  return `${message} Nếu chấp nhận gửi URL ảnh cho images.weserv.nl, hãy bật “Dùng proxy ảnh” rồi thử lại.`;
}
