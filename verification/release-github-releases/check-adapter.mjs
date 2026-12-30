// Offline fixed GitHub Releases adapter controls: literal request/method/header
// oracle, bounded response negatives, credential separation, full transaction
// with synthetic transport, idempotency and actual adapter source mutations.
// No live GitHub, real tag, credential or network access is used.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createGithubReleaseAdapter } from './github-release-adapter.mjs';
import { executeGithubRelease, validateReleaseInput } from './policy.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const TOKEN = 'synthetic-token-0123456789abcdef';
const REPO = 1469579118;
const WORKFLOW = '.github/workflows/release-attestation.yml';
const VERSION = '9.8.7';
const TAG = `v${VERSION}`;
const SOURCE_SHA = 'a'.repeat(40);
const SOURCE_TREE = 'b'.repeat(40);
const BASELINE_SHA = 'c'.repeat(40);
const SUBJECT = 'manga-static.tar';
const SUBJECT_BYTES = Buffer.from('synthetic exact inner attested TAR bytes');
const SUBJECT_SHA = sha(SUBJECT_BYTES);
const ASSET_NAME = SUBJECT;

function makeInput() {
  const transportBytes = Buffer.from('synthetic transport zip bytes');
  const transportSha = sha(transportBytes);
  return {
    repository: { id: REPO, fullName: 'altsun/manga-translator', private: false },
    source: {
      ref: 'refs/heads/fork-main', branch: 'fork-main', event: 'push',
      protected: true, attempt: 1, sha: SOURCE_SHA, tree: SOURCE_TREE,
      subject: `chore(release): bump version to ${VERSION}`, version: VERSION,
      workflowPath: WORKFLOW,
    },
    baseline: { sha: BASELINE_SHA, version: '9.8.6' },
    qualification: {
      result: 'qualified-version-and-ci-observation-only',
      sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, version: VERSION,
      baselineSha: BASELINE_SHA, baselineVersion: '9.8.6',
      signingApproved: false, publicationApproved: false,
      ubuntu: { runId: 11, attempt: 1, jobId: 21 },
      windows: { runId: 12, attempt: 1, jobId: 22 },
    },
    ciRecheck: {
      result: 'signer-ci-observation-only',
      signingApproved: false, publicationApproved: false,
    },
    originalRun: {
      id: 31, attempt: 1, workflowId: 41, workflowPath: WORKFLOW,
      event: 'push', headBranch: 'fork-main', headSha: SOURCE_SHA,
      repositoryId: REPO, headRepositoryId: REPO,
      status: 'completed', conclusion: 'success',
      buildJobId: 51, signerJobId: 52, publishJobId: 53,
      artifactId: 61, artifactName: 'release-attestation-subject',
      transportSha, artifactSize: transportBytes.length,
    },
    artifact: {
      sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, version: VERSION,
      runId: 31, attempt: 1, artifactId: 61,
      transportSha, subjectSha: SUBJECT_SHA,
      subjectSize: SUBJECT_BYTES.length, subjectBytes: Buffer.from(SUBJECT_BYTES),
      memberCount: 5, canonicalTarVerified: true, sourceInventoryVerified: true,
      observedSignerJobId: 52,
      attestation: {
        verified: true, verifier: 'gh-attestation-verify-v1',
        runId: 31, attempt: 1, repositoryId: REPO,
        sourceSha: SOURCE_SHA, sourceTree: SOURCE_TREE, subjectSha: SUBJECT_SHA,
        signerWorkflow: WORKFLOW, signerDigest: SOURCE_SHA,
        sourceRef: 'refs/heads/fork-main', githubHosted: true,
        issuer: 'https://token.actions.githubusercontent.com',
        predicateType: 'https://slsa.dev/provenance/v1',
        subjectName: SUBJECT,
      },
    },
  };
}

function fakeResponse({ status, url, body, headers = {} }) {
  let bytes = null;
  if (body !== undefined && body !== null) {
    bytes = body instanceof Uint8Array ? Buffer.from(body)
      : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  }
  return {
    status,
    url,
    redirected: false,
    headers: new Headers(headers),
    body: bytes === null ? null : new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(bytes));
        controller.close();
      },
    }),
  };
}

function makeFakeGithub({
  badRedirectHost = false, apiRedirect = false, wrongCreateStatus = false,
  wrongUploadDigest = false, wrongAssetStatus = false,
  signedWrongBytes = false, assetOversize = false,
  apiNonJson = false, apiOversize = false, apiFailure = false,
  networkThrow = false, assetContentType = 'application/octet-stream',
  redirectAsset200 = false,
} = {}) {
  const state = { releases: [], tags: new Map(), assets: new Map(), nextReleaseId: 1001, nextAssetId: 2001 };
  const calls = [];
  const json = (url, body, status = 200) => fakeResponse({
    status, url, body, headers: { 'content-type': 'application/json; charset=utf-8' },
  });
  const releaseJson = release => ({
    id: release.id,
    tag_name: release.tagName,
    target_commitish: release.targetCommitish,
    name: release.name,
    body: release.body,
    draft: release.draft,
    prerelease: release.prerelease,
    assets: release.assets.map(assetJson),
  });
  const assetJson = asset => ({
    id: asset.id, name: asset.name, size: asset.size,
    digest: asset.digest, state: asset.state,
  });
  async function fetchImpl(url, init) {
    calls.push({ url, init, headers: init.headers, method: init.method });
    if (networkThrow) throw new Error('network failure with token ' + TOKEN);
    const parsed = new URL(url);
    if (parsed.hostname === 'objects.githubusercontent.com' ||
        parsed.hostname === 'release-assets.githubusercontent.com' ||
        parsed.hostname === 'evil.example') {
      const id = Number(parsed.pathname.split('/').pop());
      const asset = state.assets.get(id);
      if (redirectAsset200) {
        return fakeResponse({ status: 200, url, body: Buffer.alloc(0),
          headers: { 'content-type': 'text/plain' } });
      }
      if (wrongAssetStatus) {
        return fakeResponse({ status: 500, url, body: 'synthetic error',
          headers: { 'content-type': 'text/plain' } });
      }
      const bytes = signedWrongBytes ? Buffer.from('corrupted asset bytes') : asset.bytes;
      return fakeResponse({
        status: 200, url,
        body: bytes,
        headers: { 'content-type': assetContentType },
      });
    }
    if (parsed.hostname === 'uploads.github.com') {
      const match = /\/releases\/([1-9][0-9]*)\/assets\?name=manga-static\.tar$/u.exec(parsed.pathname + parsed.search);
      assert.ok(match, 'unexpected upload URL ' + url);
      const release = state.releases.find(item => item.id === Number(match[1]));
      assert.ok(release, 'upload to missing release');
      const bytes = Buffer.from(init.body);
      const digestValue = wrongUploadDigest ? 'e'.repeat(64) : sha(bytes);
      const asset = {
        id: state.nextAssetId++, name: 'manga-static.tar',
        size: bytes.length, digest: 'sha256:' + digestValue,
        state: 'uploaded', bytes,
      };
      state.assets.set(asset.id, asset);
      release.assets.push(asset);
      return json(url, assetJson(asset), 201);
    }
    assert.equal(parsed.hostname, 'api.github.com');
    if (apiFailure) {
      return fakeResponse({ status: 500, url, body: 'synthetic provider failure',
        headers: { 'content-type': 'text/plain' } });
    }
    if (apiRedirect) {
      return fakeResponse({ status: 302, url,
        headers: { location: 'https://api.github.com/repos/altsun/manga-translator/releases?per_page=100&page=1' } });
    }
    if (apiNonJson) {
      return fakeResponse({ status: 200, url, body: 'not json',
        headers: { 'content-type': 'text/plain' } });
    }
    if (apiOversize) {
      return fakeResponse({ status: 200, url, body: '{}',
        headers: { 'content-type': 'application/json', 'content-length': String(3 * 1024 * 1024) } });
    }
    let path = parsed.pathname;
    if (init.method === 'GET' && path === `/repos/altsun/manga-translator/git/ref/tags/${TAG}`) {
      if (!state.tags.has(TAG)) {
        return fakeResponse({ status: 404, url, body: '', headers: { 'content-type': 'application/json' } });
      }
      return json(url, { ref: `refs/tags/${TAG}`, object: { type: 'commit', sha: state.tags.get(TAG) } });
    }
    if (init.method === 'GET' && path === `/repos/altsun/manga-translator/releases/tags/${TAG}`) {
      const release = state.releases.find(item => item.tagName === TAG && !item.draft);
      if (!release) {
        return fakeResponse({ status: 404, url, body: '', headers: { 'content-type': 'application/json' } });
      }
      return json(url, releaseJson(release));
    }
    if (init.method === 'GET' && path === '/repos/altsun/manga-translator/releases') {
      const page = Number(parsed.searchParams.get('page'));
      assert.equal(parsed.searchParams.get('per_page'), '100');
      if (page !== 1) return json(url, []);
      return json(url, state.releases.map(releaseJson));
    }
    const assetsMatch = /^\/repos\/altsun\/manga-translator\/releases\/([1-9][0-9]*)\/assets$/u.exec(path);
    if (init.method === 'GET' && assetsMatch) {
      const release = state.releases.find(item => item.id === Number(assetsMatch[1]));
      assert.ok(release, 'missing release for asset listing');
      return json(url, release.assets.map(assetJson));
    }
    const releaseMatch = /^\/repos\/altsun\/manga-translator\/releases\/([1-9][0-9]*)$/u.exec(path);
    if (init.method === 'GET' && releaseMatch) {
      const release = state.releases.find(item => item.id === Number(releaseMatch[1]));
      if (!release) return fakeResponse({ status: 404, url, body: '' });
      return json(url, releaseJson(release));
    }
    if (init.method === 'POST' && path === '/repos/altsun/manga-translator/releases') {
      const body = JSON.parse(init.body);
      const release = {
        id: state.nextReleaseId++,
        tagName: body.tag_name,
        targetCommitish: body.target_commitish,
        name: body.name,
        body: body.body,
        draft: body.draft,
        prerelease: body.prerelease,
        assets: [],
      };
      state.releases.push(release);
      return json(url, releaseJson(release), wrongCreateStatus ? 200 : 201);
    }
    if (init.method === 'PATCH' && releaseMatch) {
      const release = state.releases.find(item => item.id === Number(releaseMatch[1]));
      assert.ok(release, 'missing release for publish');
      const body = JSON.parse(init.body);
      release.draft = body.draft;
      release.prerelease = body.prerelease;
      if (release.draft === false) state.tags.set(release.tagName, release.targetCommitish);
      return json(url, releaseJson(release));
    }
    const assetMatch = /^\/repos\/altsun\/manga-translator\/releases\/assets\/([1-9][0-9]*)$/u.exec(path);
    if (init.method === 'GET' && assetMatch) {
      const asset = state.assets.get(Number(assetMatch[1]));
      assert.ok(asset, 'missing asset download');
      if (redirectAsset200) {
        return fakeResponse({ status: 200, url, body: 'not a redirect',
          headers: { 'content-type': 'text/plain' } });
      }
      const location = badRedirectHost
        ? 'https://evil.example/release-asset'
        : `https://objects.githubusercontent.com/release-asset/${asset.id}`;
      return fakeResponse({ status: 302, url, headers: { location } });
    }
    throw new Error('unexpected fake GitHub request ' + init.method + ' ' + url);
  }
  return { fetchImpl, state, calls };
}

function seedExisting(server) {
  const metadata = validateReleaseInput(makeInput());
  const asset = {
    id: 2001, name: ASSET_NAME, size: SUBJECT_BYTES.length,
    digest: 'sha256:' + SUBJECT_SHA, state: 'uploaded',
    bytes: Buffer.from(SUBJECT_BYTES),
  };
  server.state.assets.set(asset.id, asset);
  server.state.releases.push({
    id: 1001, tagName: TAG, targetCommitish: SOURCE_SHA,
    name: metadata.name, body: metadata.body,
    draft: false, prerelease: false, assets: [asset],
  });
  server.state.tags.set(TAG, SOURCE_SHA);
  return server;
}

// Complete real adapter + synthetic transport transaction, literal request and
// credential-isolation checks.
const server = makeFakeGithub();
const adapter = createGithubReleaseAdapter({ token: TOKEN, fetchImpl: server.fetchImpl });
const result = await executeGithubRelease(makeInput(), adapter);
assert.equal(result.result, 'published-verified');
assert.deepEqual(result.writeSequence, ['createDraft', 'uploadAsset', 'publish']);
assert.equal(server.state.tags.get(TAG), SOURCE_SHA);
const published = server.state.releases.find(release => release.tagName === TAG);
assert.equal(published.draft, false);
assert.equal(published.assets.length, 1);
assert.equal(published.assets[0].digest, 'sha256:' + SUBJECT_SHA);
assert.equal(published.assets[0].size, SUBJECT_BYTES.length);
assert.equal(sha(published.assets[0].bytes), SUBJECT_SHA);
assert.ok(server.calls.some(call => call.url ===
  'https://uploads.github.com/repos/altsun/manga-translator/releases/1001/assets?name=manga-static.tar'));
let signedDownloadSeen = false;
for (const call of server.calls) {
  const url = new URL(call.url);
  assert.equal(call.init.credentials, 'omit');
  assert.equal(call.init.cache, 'no-store');
  if (url.hostname === 'objects.githubusercontent.com') {
    signedDownloadSeen = true;
    assert.equal(call.init.redirect, 'error');
    assert.equal(call.headers.Authorization, undefined);
    assert.equal(call.headers['User-Agent'], 'MangaTranslator-ReleaseVerifier/1.0');
    assert.equal(call.headers['Accept-Encoding'], 'identity');
  } else {
    assert.equal(call.init.redirect, 'manual');
    assert.equal(call.headers.Authorization, 'Bearer ' + TOKEN);
    assert.equal(call.headers['X-GitHub-Api-Version'], '2022-11-28');
    assert.equal(call.headers['User-Agent'], 'MangaTranslator-ReleaseVerifier/1.0');
  }
  if (url.hostname === 'uploads.github.com') {
    assert.equal(call.method, 'POST');
    assert.equal(call.headers['Content-Type'], 'application/octet-stream');
    assert.deepEqual(Buffer.from(call.init.body), SUBJECT_BYTES);
  }
}
assert.ok(signedDownloadSeen, 'downloaded asset bytes were not re-observed');

// Idempotent re-run on the same complete remote state: no mutation.
const mutationsBefore = server.calls.filter(call => call.method !== 'GET').length;
const idempotentServer = { ...server };
const secondAdapter = createGithubReleaseAdapter({ token: TOKEN, fetchImpl: server.fetchImpl });
const second = await executeGithubRelease(makeInput(), secondAdapter);
assert.equal(second.result, 'already-published-verified');
assert.equal(second.writes, 0);
assert.equal(server.calls.filter(call => call.method !== 'GET').length, mutationsBefore);

let transportControls = 0;
function rejected(promise, code) {
  return assert.rejects(promise, error => {
    assert.equal(error?.code, code);
    assert.ok(!String(error?.message).includes(TOKEN), 'credential leaked in error');
    return true;
  }).then(() => { transportControls++; });
}

await rejected(Promise.resolve().then(() => createGithubReleaseAdapter({ token: 'short', fetchImpl: fetch })),
  'GITHUB_TOKEN_IDENTITY');
await rejected(Promise.resolve().then(() => createGithubReleaseAdapter({ token: TOKEN, fetchImpl: fetch, timeoutMs: 0 })),
  'ADAPTER_CONFIGURATION');
const invalid = createGithubReleaseAdapter({
  token: TOKEN, fetchImpl: async () => { throw Error('must not fetch'); },
});
await rejected(invalid.createDraft({ tag: 'latest', sourceSha: SOURCE_SHA, name: 'x', body: 'y' }),
  'RELEASE_CREATE_INPUT');
await rejected(invalid.uploadAsset(1001, { ...makeInput().artifact, subjectBytes: Buffer.from('short') }),
  'UPLOAD_INPUT_IDENTITY');
await rejected(invalid.observe({ tag: 'main', sourceSha: SOURCE_SHA }),
  'RELEASE_OBSERVATION_INPUT');

for (const [name, options, action, code] of [
  ['signed redirect foreign host', { badRedirectHost: true }, 'observeExisting', 'ASSET_DOWNLOAD_DESTINATION'],
  ['api redirect refused', { apiRedirect: true }, 'observeAbsent', 'GITHUB_RESPONSE_STATUS'],
  ['wrong create status', { wrongCreateStatus: true }, 'create', 'GITHUB_RESPONSE_STATUS'],
  ['non-json response', { apiNonJson: true }, 'observeAbsent', 'GITHUB_RESPONSE_MALFORMED'],
  ['content-length oversize', { apiOversize: true }, 'observeAbsent', 'GITHUB_RESPONSE_OVERSIZE'],
  ['api failure', { apiFailure: true }, 'observeAbsent', 'GITHUB_RESPONSE_STATUS'],
  ['asset redirect not 302', { redirectAsset200: true }, 'observeExisting', 'ASSET_DOWNLOAD_RESPONSE'],
  ['signed download failure', { wrongAssetStatus: true }, 'observeExisting', 'ASSET_DOWNLOAD_RESPONSE'],
  ['asset content type wrong', { assetContentType: 'text/html' }, 'observeExisting', 'GITHUB_RESPONSE_MALFORMED'],
  ['network credential leak check', { networkThrow: true }, 'observeAbsent', 'GITHUB_REQUEST_UNAVAILABLE'],
  ['wrong upload digest response', { wrongUploadDigest: true }, 'transaction', 'hold'],
]) {
  const fake = makeFakeGithub(options);
  if (action === 'observeExisting') seedExisting(fake);
  const candidate = createGithubReleaseAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
  if (action === 'observeExisting') {
    await rejected(candidate.observe({ tag: TAG, sourceSha: SOURCE_SHA }), code);
  } else if (action === 'observeAbsent') {
    await rejected(candidate.observe({ tag: TAG, sourceSha: SOURCE_SHA }), code);
  } else if (action === 'create') {
    await rejected(candidate.createDraft({
      tag: TAG, sourceSha: SOURCE_SHA, name: 'Manga Translator 9.8.7', body: 'x',
    }), code);
  } else {
    const outcome = await executeGithubRelease(makeInput(), candidate);
    assert.equal(outcome.result, 'hold', name);
    assert.equal(outcome.phase, 'UPLOAD_ASSET', name);
    transportControls++;
  }
}

// Actual source mutation controls on the adapter with its real policy sibling.
const adapterSource = readFileSync(new URL('./github-release-adapter.mjs', import.meta.url), 'utf8');
const policySource = readFileSync(new URL('./policy.mjs', import.meta.url), 'utf8');
const mutationDirectory = mkdtempSync(join(tmpdir(), 'manga-github-release-adapter-mutants-'));
writeFileSync(join(mutationDirectory, 'policy.mjs'), policySource);
writeFileSync(join(mutationDirectory, 'adapter-original.mjs'), adapterSource);
const originalAdapterModule = await import(pathToFileURL(
  join(mutationDirectory, 'adapter-original.mjs')).href);
const adapterMutants = [
  ['signed asset host allowlist omitted',
    '!ASSET_HOSTS.has(parsed.hostname) ||', 'false ||',
    async module => {
      const fake = seedExisting(makeFakeGithub({ badRedirectHost: true }));
      const candidate = module.createGithubReleaseAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
      try {
        const state = await candidate.observe({ tag: TAG, sourceSha: SOURCE_SHA });
        return 'accept:' + Boolean(state.release?.assets?.[0]?.bytesVerified);
      } catch (error) { return 'reject:' + error.code; }
    }],
  ['token minimum length omitted',
    'token.length < 16 ||', 'false ||',
    async module => {
      try {
        module.createGithubReleaseAdapter({ token: 'short', fetchImpl: fetch });
        return 'accept';
      } catch (error) { return 'reject:' + error.code; }
    }],
  ['upload digest binding omitted',
    'expected.assetDigest !== `sha256:${bytesSha(expected.subjectBytes)}` ||',
    'false ||',
    async module => {
      const fake = makeFakeGithub();
      const expected = validateReleaseInput(makeInput());
      const altered = Buffer.from(expected.subjectBytes);
      altered[0] ^= 1;
      const wrongDigest = module.createGithubReleaseAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
      try {
        const created = await wrongDigest.createDraft(expected);
        await wrongDigest.uploadAsset(created.id, { ...expected, subjectBytes: altered });
        return 'accept';
      } catch (error) { return 'reject:' + error.code; }
    }],
  ['expected response status omitted',
    'if (response?.status !== expectStatus || response?.redirected === true ||',
    'if (false ||',
    async module => {
      const fake = makeFakeGithub({ wrongCreateStatus: true });
      const candidate = module.createGithubReleaseAdapter({ token: TOKEN, fetchImpl: fake.fetchImpl });
      try {
        await candidate.createDraft({
          tag: TAG, sourceSha: SOURCE_SHA, name: 'Manga Translator 9.8.7', body: 'x',
        });
        return 'accept';
      } catch (error) { return 'reject:' + error.code; }
    }],
];
let adapterMutantsKilled = 0;
const adapterSurvivors = [];
for (let index = 0; index < adapterMutants.length; index++) {
  const [name, from, to, probe] = adapterMutants[index];
  assert.equal(adapterSource.split(from).length, 2, 'adapter mutation anchor: ' + name);
  const mutated = adapterSource.replace(from, () => to);
  const file = join(mutationDirectory, `adapter-mutant-${index}.mjs`);
  writeFileSync(file, mutated);
  const mutatedModule = await import(pathToFileURL(file).href);
  const originalOutcome = await probe(originalAdapterModule);
  const mutatedOutcome = await probe(mutatedModule);
  if (originalOutcome !== mutatedOutcome) adapterMutantsKilled++;
  else adapterSurvivors.push(`${name} (${originalOutcome})`);
  assert.ok(mutatedModule);
}
rmSync(mutationDirectory, { recursive: true, force: true });
assert.deepEqual(adapterSurvivors, [], 'adapter surviving mutants: ' + adapterSurvivors.join('; '));

assert.ok(server.calls.length > 0);
console.log(JSON.stringify({
  scope: 'synthetic fixed GitHub Releases REST adapter; no live GitHub, real credential, tag or release',
  positiveTransactions: 2,
  transportControls,
  adapterMutantsTotal: adapterMutants.length,
  adapterMutantsKilled,
  adapterSurvivingMutants: adapterSurvivors.length,
  secretLeakControls: 1,
}, null, 2));
