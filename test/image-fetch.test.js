import assert from "node:assert/strict";
import test from "node:test";
import {
  imageFailureMessage,
  imageHttpError,
  isRetryableImageError,
  retryDelayMs,
} from "../src/image-fetch.js";

test("only transient HTTP/image errors are retryable", () => {
  for (const status of [408, 425, 429, 500, 502, 503, 504]) {
    assert.equal(isRetryableImageError(imageHttpError(status, "image/jpeg")), true, `HTTP ${status}`);
  }
  for (const status of [400, 401, 403, 404, 410, 415, 422]) {
    assert.equal(isRetryableImageError(imageHttpError(status, "image/jpeg")), false, `HTTP ${status}`);
  }
  const html = imageHttpError(403, "text/html");
  assert.match(html.message, /từ chối truy cập/i);
});

test("backoff is bounded and honors Retry-After without trusting invalid values", () => {
  assert.equal(retryDelayMs({}, 0), 350);
  assert.equal(retryDelayMs({}, 1), 700);
  assert.equal(retryDelayMs({}, 50), 4000);
  assert.equal(retryDelayMs({}, 0, "2"), 2000);
  assert.equal(retryDelayMs({}, 0, "999"), 5000);
  assert.equal(retryDelayMs({}, 1, "not-a-date"), 700);
});

test("failure guidance distinguishes CORS, non-image responses and opt-in proxy", () => {
  const cors = imageFailureMessage([{ code: "CORS" }], { proxyEnabled: false });
  assert.match(cors, /thiếu CORS/i);
  assert.match(cors, /images\.weserv\.nl/);
  assert.match(cors, /bật/i);
  const notImage = imageFailureMessage([{ code: "NOT_IMAGE" }], { proxyEnabled: true });
  assert.match(notImage, /không phải ảnh/i);
  assert.match(notImage, /proxy.*cũng không/i);
});
