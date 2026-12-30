// Fixed GitHub Releases REST adapter for the single reviewed repository.
// No caller-controlled host, path, method, verb or release tag pattern beyond
// the exact validated SemVer tag. Responses are bounded and non-redirecting.
// No application code is executed and no Cloudflare/provider API is used.
import { createHash } from 'node:crypto';
import {
  PolicyError,
  MAX_ARTIFACT_BYTES,
  validateUploadInput,
} from './policy.mjs';

const API_ORIGIN = 'https://api.github.com';
const UPLOADS_ORIGIN = 'https://uploads.github.com';
const REPOSITORY_PATH = '/repos/altsun/manga-translator';
const RELEASE_PATH = REPOSITORY_PATH + '/releases';
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_RELEASE_PAGES = 10;
const PAGE_SIZE = 100;
const ASSET_HOSTS = Object.freeze(new Set([
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]));
const TAG = /^v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?![\s\S])/u;
const POSITIVE = /^[1-9][0-9]{0,15}$/u;
const DIGEST = /^sha256:([a-f0-9]{64})(?![\s\S])/u;
const defaultUserAgent = 'MangaTranslator-ReleaseVerifier/1.0';
const APPROVED_API = Object.freeze([
  /^https:\/\/api\.github\.com\/repos\/altsun\/manga-translator\/releases$/u,
  /^https:\/\/api\.github\.com\/repos\/altsun\/manga-translator\/releases\/[1-9][0-9]{0,15}$/u,
  /^https:\/\/api\.github\.com\/repos\/altsun\/manga-translator\/releases\/[1-9][0-9]{0,15}\/assets\?per_page=100$/u,
  /^https:\/\/api\.github\.com\/repos\/altsun\/manga-translator\/releases\?per_page=100&page=[1-9][0-9]*$/u,
  /^https:\/\/api\.github\.com\/repos\/altsun\/manga-translator\/releases\/tags\/v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/u,
  /^https:\/\/api\.github\.com\/repos\/altsun\/manga-translator\/git\/ref\/tags\/v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/u,
]);
const APPROVED_UPLOAD = /^https:\/\/uploads\.github\.com\/repos\/altsun\/manga-translator\/releases\/[1-9][0-9]{0,15}\/assets\?name=manga-static\.tar$/u;
const APPROVED_RELEASE_RECORD = /^https:\/\/api\.github\.com\/repos\/altsun\/manga-translator\/releases\/[1-9][0-9]{0,15}$/u;
const APPROVED_RELEASE_CREATE = /^https:\/\/api\.github\.com\/repos\/altsun\/manga-translator\/releases$/u;

const fail = (code, message) => { throw new PolicyError(code, message); };
const plain = x => !!x && typeof x === 'object' && !Array.isArray(x);
const bytesSha = bytes => createHash('sha256').update(bytes).digest('hex');

function tokenValue(token) {
  if (typeof token !== 'string' || token.length < 16 || token.length > 4096 ||
      /[\s\x00-\x1f\x7f]/u.test(token)) {
    fail('GITHUB_TOKEN_IDENTITY', 'Missing approved fixed GitHub credential');
  }
  return token;
}

function cancel(response) {
  try { void response?.body?.cancel?.().catch?.(() => {}); } catch { /* response is untrusted */ }
}

function exactId(value) {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !POSITIVE.test(text) ||
      !Number.isSafeInteger(Number(text)) || Number(text) <= 0) {
    fail('GITHUB_RESPONSE_MALFORMED', 'Malformed numeric GitHub identity');
  }
  return Number(text);
}

function normalizeAsset(asset) {
  if (!plain(asset)) return null;
  return {
    id: asset.id,
    name: asset.name,
    size: asset.size,
    digest: asset.digest,
    state: asset.state,
    bytesVerified: false,
    bytesSha256: null,
    bytesSize: null,
  };
}

function normalizeRelease(release, assets) {
  if (!plain(release)) fail('GITHUB_RESPONSE_MALFORMED', 'Malformed release record');
  const embedded = release.assets;
  if (!Array.isArray(embedded)) fail('GITHUB_RESPONSE_MALFORMED', 'Missing embedded release assets');
  if (assets !== undefined) {
    if (!Array.isArray(assets)) fail('GITHUB_RESPONSE_MALFORMED', 'Malformed asset listing');
    const embeddedIds = embedded.map(asset => asset?.id);
    const listedIds = assets.map(asset => asset?.id);
    if (embeddedIds.length !== listedIds.length ||
        embeddedIds.some((id, index) => id !== listedIds[index])) {
      fail('GITHUB_RESPONSE_INCONSISTENT', 'Release and asset listing disagree');
    }
  }
  const source = assets ?? embedded;
  return {
    id: release.id,
    tagName: release.tag_name,
    targetCommitish: release.target_commitish,
    name: release.name,
    body: release.body,
    draft: release.draft,
    prerelease: release.prerelease,
    assets: source.map(normalizeAsset),
  };
}

export function createGithubReleaseAdapter({
  token,
  fetchImpl = fetch,
  userAgent = defaultUserAgent,
  timeoutMs = 15000,
  uploadTimeoutMs = 60000,
} = {}) {
  const credential = tokenValue(token);
  if (typeof fetchImpl !== 'function' || typeof userAgent !== 'string' ||
      !/^[A-Za-z0-9._/-]{1,120}$/u.test(userAgent) ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000 ||
      !Number.isSafeInteger(uploadTimeoutMs) || uploadTimeoutMs < 100 || uploadTimeoutMs > 120000) {
    fail('ADAPTER_CONFIGURATION', 'Invalid fixed release adapter configuration');
  }

  async function safeFetch(url, init) {
    try {
      return await fetchImpl(url, init);
    } catch {
      fail('GITHUB_REQUEST_UNAVAILABLE', 'GitHub request unavailable');
    }
  }

  function baseHeaders(extra) {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + credential,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': userAgent,
      ...extra,
    };
  }

  function contentLengthWithin(response, limit) {
    const raw = response?.headers?.get?.('content-length');
    if (raw === null || raw === undefined) return;
    if (!/^(?:0|[1-9][0-9]{0,8})$/u.test(raw) || Number(raw) > limit) {
      fail('GITHUB_RESPONSE_OVERSIZE', 'GitHub response exceeds bound');
    }
  }

  async function readBounded(response, limit, contentType) {
    if (response?.redirected !== false && response?.redirected !== undefined) {
      fail('GITHUB_RESPONSE_REDIRECTED', 'Redirected GitHub response refused');
    }
    contentLengthWithin(response, limit);
    const ct = response?.headers?.get?.('content-type') ?? '';
    if (contentType && !contentType.test(ct)) {
      fail('GITHUB_RESPONSE_MALFORMED', 'Unexpected GitHub response type');
    }
    if (!response?.body || typeof response.body.getReader !== 'function') {
      fail('GITHUB_RESPONSE_MALFORMED', 'Missing bounded GitHub response body');
    }
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!(value instanceof Uint8Array) || value.length > limit - total ||
            chunks.length >= 4096) {
          fail('GITHUB_RESPONSE_OVERSIZE', 'GitHub response exceeds bound');
        }
        chunks.push(value);
        total += value.length;
      }
    } catch (error) {
      if (error instanceof PolicyError) throw error;
      fail('GITHUB_RESPONSE_UNAVAILABLE', 'GitHub response could not be read');
    } finally {
      try { reader.releaseLock(); } catch { /* reader already released */ }
    }
    if (total <= 0) fail('GITHUB_RESPONSE_EMPTY', 'Empty GitHub response');
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
  }

  async function readJson(response, limit = MAX_JSON_BYTES) {
    const bytes = await readBounded(response, limit, /^application\/json(?:;.*)?$/iu);
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      fail('GITHUB_RESPONSE_MALFORMED', 'Malformed GitHub JSON response');
    }
  }

  async function requestJson(method, url, {
    body, expectStatus, allow404 = false, headers = {}, timeout = timeoutMs,
  }) {
    if (typeof url !== 'string' ||
        !(APPROVED_API.some(pattern => pattern.test(url)) ||
          APPROVED_UPLOAD.test(url))) {
      fail('GITHUB_DESTINATION', 'Unapproved GitHub destination');
    }
    const allowedMethod =
      (method === 'GET' && !APPROVED_UPLOAD.test(url)) ||
      (method === 'POST' && (APPROVED_RELEASE_CREATE.test(url) || APPROVED_UPLOAD.test(url))) ||
      (method === 'PATCH' && APPROVED_RELEASE_RECORD.test(url));
    if (!allowedMethod) fail('GITHUB_METHOD', 'Unapproved GitHub operation method');
    const response = await safeFetch(url, {
      method,
      redirect: 'manual',
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(timeout),
      headers: baseHeaders(headers),
      ...(body === undefined ? {} : { body }),
    });
    if (allow404 && response?.status === 404) {
      cancel(response);
      return { absent: true };
    }
    if (response?.status !== expectStatus || response?.redirected === true ||
        response?.url !== url) {
      cancel(response);
      fail('GITHUB_RESPONSE_STATUS', 'Unexpected GitHub response status or identity');
    }
    return readJson(response);
  }

  async function getJsonAllow404(path) {
    const url = API_ORIGIN + REPOSITORY_PATH + path;
    if (!(path.startsWith('/git/ref/tags/') || path.startsWith('/releases/tags/'))) {
      fail('GITHUB_DESTINATION', 'Unapproved optional GitHub read');
    }
    return requestJson('GET', url, { expectStatus: 200, allow404: true });
  }

  async function getJson(path, expectStatus = 200) {
    const url = API_ORIGIN + REPOSITORY_PATH + path;
    return requestJson('GET', url, { expectStatus });
  }

  async function readAssets(releaseId) {
    const list = await getJson(`/releases/${releaseId}/assets?per_page=100`);
    if (!Array.isArray(list) || list.length > 100) {
      fail('GITHUB_RESPONSE_MALFORMED', 'Malformed asset listing');
    }
    if (list.length === 100) {
      fail('ASSET_LIST_INCOMPLETE', 'Asset listing is not bounded-complete');
    }
    return list;
  }

  async function readReleaseById(releaseId) {
    const release = await getJson(`/releases/${releaseId}`);
    const assets = await readAssets(releaseId);
    return normalizeRelease(release, assets);
  }

  async function readTagRef(tag) {
    if (!TAG.test(tag)) fail('RELEASE_TAG_IDENTITY', 'Invalid exact release tag');
    const result = await getJsonAllow404(`/git/ref/tags/${tag}`);
    if (result.absent) return { exists: false };
    if (!plain(result) || result.ref !== `refs/tags/${tag}` ||
        !plain(result.object)) {
      return { exists: true, ref: result?.ref, objectType: result?.object?.type,
        objectSha: result?.object?.sha };
    }
    return {
      exists: true,
      ref: result.ref,
      objectType: result.object.type,
      objectSha: result.object.sha,
    };
  }

  async function readReleaseByTag(tag) {
    if (!TAG.test(tag)) fail('RELEASE_TAG_IDENTITY', 'Invalid exact release tag');
    const result = await getJsonAllow404(`/releases/tags/${tag}`);
    if (result.absent) return null;
    if (!plain(result) || !Number.isSafeInteger(result.id) || result.id <= 0) {
      fail('GITHUB_RESPONSE_MALFORMED', 'Malformed release response');
    }
    const assets = await readAssets(exactId(result.id));
    return normalizeRelease(result, assets);
  }

  async function readReleaseCensus(tag) {
    const all = [];
    const ids = new Set();
    for (let page = 1; page <= MAX_RELEASE_PAGES; page++) {
      const rows = await getJson(`/releases?per_page=${PAGE_SIZE}&page=${page}`);
      if (!Array.isArray(rows) || rows.length > PAGE_SIZE) {
        fail('GITHUB_RESPONSE_MALFORMED', 'Malformed release census page');
      }
      for (const row of rows) {
        if (!plain(row) || !Number.isSafeInteger(row.id) || row.id <= 0 ||
            typeof row.tag_name !== 'string' || typeof row.draft !== 'boolean' ||
            ids.has(row.id)) {
          fail('RELEASE_CENSUS_IDENTITY', 'Malformed or duplicate release census row');
        }
        ids.add(row.id);
        all.push(row);
      }
      if (rows.length < PAGE_SIZE) {
        return all.filter(row => row.tag_name === tag)
          .map(row => ({ id: row.id, tagName: row.tag_name, draft: row.draft }));
      }
    }
    fail('RELEASE_CENSUS_LIMIT', 'Release census exceeds bounded complete window');
  }

  function validateDownloadTarget(location) {
    let parsed;
    try { parsed = new URL(location); } catch {
      fail('ASSET_DOWNLOAD_DESTINATION', 'Malformed signed asset destination');
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password ||
        parsed.port || parsed.hash || !ASSET_HOSTS.has(parsed.hostname) ||
        !parsed.pathname.startsWith('/') || parsed.pathname.includes('..')) {
      fail('ASSET_DOWNLOAD_DESTINATION', 'Unapproved signed asset destination');
    }
    return parsed.href;
  }

  async function downloadAsset(asset) {
    const id = exactId(asset?.id);
    if (!Number.isSafeInteger(asset?.size) || asset.size <= 0 ||
        asset.size > MAX_ARTIFACT_BYTES ||
        typeof asset?.digest !== 'string' || !DIGEST.test(asset.digest)) {
      fail('ASSET_DOWNLOAD_IDENTITY', 'Release asset is not eligible for exact download');
    }
    const apiUrl = API_ORIGIN + REPOSITORY_PATH + `/releases/assets/${id}`;
    const first = await safeFetch(apiUrl, {
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(timeoutMs),
      headers: baseHeaders({ Accept: 'application/octet-stream' }),
    });
    if (first?.status !== 302) {
      cancel(first);
      fail('ASSET_DOWNLOAD_RESPONSE', 'Release asset did not return fixed redirect');
    }
    const location = first?.headers?.get?.('location');
    cancel(first);
    const signed = validateDownloadTarget(location);
    const second = await safeFetch(signed, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(uploadTimeoutMs),
      headers: {
        'User-Agent': userAgent,
        'Accept-Encoding': 'identity',
      },
    });
    if (second?.status !== 200 || second?.redirected === true ||
        second?.url !== signed) {
      cancel(second);
      fail('ASSET_DOWNLOAD_RESPONSE', 'Signed asset download was not exact');
    }
    const bytes = await readBounded(second, MAX_ARTIFACT_BYTES,
      /^(?:application\/octet-stream|binary\/octet-stream)(?:;.*)?$/iu);
    return {
      bytes: Buffer.from(bytes),
      sha256: bytesSha(bytes),
      size: bytes.length,
    };
  }

  async function observe(expected) {
    if (!plain(expected) || typeof expected.tag !== 'string' || !TAG.test(expected.tag) ||
        typeof expected.sourceSha !== 'string' ||
        !/^(?!0{40}$)[a-f0-9]{40}$/u.test(expected.sourceSha)) {
      fail('RELEASE_OBSERVATION_INPUT', 'Invalid expected release observation input');
    }
    const tag = await readTagRef(expected.tag);
    const release = await readReleaseByTag(expected.tag);
    const matchingReleases = await readReleaseCensus(expected.tag);
    if (release && Array.isArray(release.assets) && release.assets.length === 1) {
      const asset = release.assets[0];
      const downloaded = await downloadAsset(asset);
      asset.bytesVerified = true;
      asset.bytesSha256 = downloaded.sha256;
      asset.bytesSize = downloaded.size;
    }
    return { complete: true, tag, release, matchingReleases };
  }

  async function createDraft(expected) {
    if (!plain(expected) || typeof expected.tag !== 'string' || !TAG.test(expected.tag) ||
        typeof expected.sourceSha !== 'string' ||
        !/^(?!0{40}$)[a-f0-9]{40}$/u.test(expected.sourceSha) ||
        typeof expected.name !== 'string' || typeof expected.body !== 'string') {
      fail('RELEASE_CREATE_INPUT', 'Invalid deterministic release create input');
    }
    const url = API_ORIGIN + RELEASE_PATH;
    const body = JSON.stringify({
      tag_name: expected.tag,
      target_commitish: expected.sourceSha,
      name: expected.name,
      body: expected.body,
      draft: true,
      prerelease: false,
      generate_release_notes: false,
    });
    const response = await requestJson('POST', url, {
      body,
      expectStatus: 201,
      headers: { 'Content-Type': 'application/json' },
      timeout: timeoutMs,
    });
    return normalizeRelease(response);
  }

  async function uploadAsset(releaseId, expected) {
    const id = exactId(releaseId);
    validateUploadInput(id, expected, expected?.subjectBytes);
    if (!plain(expected) || typeof expected.assetDigest !== 'string' ||
        expected.assetDigest !== `sha256:${bytesSha(expected.subjectBytes)}` ||
        expected.assetName !== 'manga-static.tar') {
      fail('UPLOAD_INPUT_IDENTITY', 'Exact upload bytes do not match expected digest');
    }
    const url = UPLOADS_ORIGIN + RELEASE_PATH + `/${id}/assets?name=${expected.assetName}`;
    const response = await requestJson('POST', url, {
      body: expected.subjectBytes,
      expectStatus: 201,
      headers: { 'Content-Type': 'application/octet-stream' },
      timeout: uploadTimeoutMs,
    });
    return normalizeAsset(response);
  }

  async function observeDraft(releaseId, expected) {
    const id = exactId(releaseId);
    if (!plain(expected) || typeof expected.tag !== 'string' || !TAG.test(expected.tag)) {
      fail('RELEASE_OBSERVATION_INPUT', 'Invalid draft observation input');
    }
    const tag = await readTagRef(expected.tag);
    const release = await readReleaseById(id);
    return { tagExists: tag.exists, release };
  }

  async function publish(releaseId) {
    const id = exactId(releaseId);
    const url = API_ORIGIN + RELEASE_PATH + `/${id}`;
    const response = await requestJson('PATCH', url, {
      body: JSON.stringify({ draft: false, prerelease: false }),
      expectStatus: 200,
      headers: { 'Content-Type': 'application/json' },
      timeout: timeoutMs,
    });
    if (!plain(response) || response.id !== id || response.draft !== false) {
      fail('RELEASE_PUBLISHED_RESPONSE', 'Publish response was not the exact release');
    }
    // Re-read the complete release and asset listing before returning success.
    return readReleaseById(id);
  }

  return Object.freeze({
    kind: 'fixed-github-releases-rest-adapter',
    observe,
    createDraft,
    uploadAsset,
    observeDraft,
    publish,
  });
}

export const adapterConstants = Object.freeze({
  API_ORIGIN,
  UPLOADS_ORIGIN,
  REPOSITORY_PATH,
  MAX_JSON_BYTES,
  MAX_RELEASE_PAGES,
  ASSET_HOSTS,
});
