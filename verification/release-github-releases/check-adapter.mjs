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
import { executeMaintenanceWindow } from './maintenance-window.mjs';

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
    immutable: release.immutable ?? !release.draft,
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
      const bytes = Buffer.from(asset.bytes);
      if (signedWrongBytes) bytes[0] ^= 1; // Same length; digest oracle is nonvacuous.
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
writeFileSync(join(mutationDirectory, 'maintenance-approval.mjs'),readFileSync(new URL('./maintenance-approval.mjs',import.meta.url)));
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

// Separate inactive maintenance-window gate, actual adapter and synthetic
// REST lifecycle. Fictional protected-environment approval history and
// in-memory claim are test infrastructure, not hosted authority/durability.
const issued=1_800_000_000_000;
const served={receiptSha:'d'.repeat(64)};
const publisher={writerId:9001,workflow:'.github/workflows/release-github-release.yml',runId:901,attempt:1,workflowId:902,jobId:903};
const receiptFields={
  schema:1,riskDecision:'owner-window-not-exclusive-lock',ownerId:9000,writerId:9001,
  repositoryId:1469579118,repository:'altsun/manga-translator',sourceSha:SOURCE_SHA,sourceTree:SOURCE_TREE,
  version:VERSION,tag:TAG,originalWorkflowId:41,originalRunId:31,originalAttempt:1,artifactId:61,
  transportSha:sha(Buffer.from('synthetic transport zip bytes')),subjectSha:SUBJECT_SHA,servedReceiptSha:'d'.repeat(64),
  publisherWorkflow:'.github/workflows/release-github-release.yml',publisherWorkflowId:902,publisherRunId:901,publisherAttempt:1,publisherJobId:903,environmentId:904,
  issuedAt:issued,expiresAt:issued+60_000,operations:['createDraft','uploadAsset','publish'],nonce:'e'.repeat(64),
};
function windowReceipt(change={}) {
  return {raw:Buffer.from(JSON.stringify({...receiptFields,...change})+'\n')};
}
const approvedDigest=sha(windowReceipt().raw);
function approvalFetch(t){
  const path='/repos/altsun/manga-translator/actions/runs/901';
  const run={id:901,workflow_id:902,path:'.github/workflows/release-github-release.yml',run_attempt:1,
    event:'workflow_run',status:'in_progress',head_sha:SOURCE_SHA,head_branch:'fork-main',
    repository:{id:1469579118},head_repository:{id:1469579118}};
  const common={run_id:901,run_attempt:1,head_sha:SOURCE_SHA};
  const jobs={total_count:2,jobs:[{...common,id:905,name:'prepare',status:'completed',conclusion:'success'},
    {...common,id:903,name:'publish',status:'in_progress',conclusion:null}]};
  const rows=[{user:{id:9000},state:'approved',comment:'manga-release-window-v1 sha256:'+t.approvedDigest,
    environments:[{id:904,name:'manga-release-github-releases'}]}];
  return async(url,init)=>{
    const u=new URL(url);
    assert.equal(u.origin,'https://api.github.com');assert.equal(init.method,'GET');
    assert.equal(init.headers.Authorization,'Bearer '+TOKEN);
    t.approvalCalls.push(u.pathname+u.search);
    const data=u.pathname===path?run:u.pathname===path+'/approvals'?rows:
      u.pathname+u.search===path+'/attempts/1/jobs?per_page=100'?jobs:null;
    assert.ok(data,'unexpected approval endpoint');
    const changed=t.approvalMutate(data,u.pathname+u.search,t.approvalCalls.length)??data;
    return fakeResponse({status:200,url,body:changed,headers:{'content-type':'application/json'}});
  };
}
function makeWindowTrust({map=new Map(),clock={now:issued+1},overrides={},lostReserve=false,claimMismatch=false,approvalDigest=approvedDigest,approvalMutate=()=>undefined}={}) {
  const trace=[];
  const state={repositoryId:1469579118,defaultRef:'refs/heads/fork-main',defaultSha:SOURCE_SHA,
    protectedSource:true,immutableReleases:true,draftVisibility:true,writerInventoryComplete:true,noObservedCompetitor:true,
    approvalCurrent:true,writerId:9001,sourceTree:SOURCE_TREE,version:VERSION,tag:TAG,originalWorkflowId:41,
    originalRunId:31,originalAttempt:1,artifactId:61,transportSha:receiptFields.transportSha,subjectSha:SUBJECT_SHA,
    publisherWorkflow:publisher.workflow,publisherWorkflowId:902,publisherJobId:903,environmentId:904,publisherRunId:901,publisherAttempt:1,servedReceiptSha:'d'.repeat(64),...overrides};
  const trust={ownerId:9000,environmentId:904,now:()=>clock.now,
    observeAuthority:async()=>{trace.push('authority');return {...state};},
    reserve:async ({scope,receiptSha,expiresAt})=>{
      trace.push('reserve');
      if(map.has(scope))return {status:'refused'};
      const claim={status:'reserved',scope,receiptSha,expiresAt,claimId:'f'.repeat(64)};
      map.set(scope,claim);
      if(lostReserve)throw Error('synthetic unknown reserve acknowledgement');
      return {...claim};
    },
    readClaim:async scope=>{trace.push('readClaim');const c=map.get(scope);return claimMismatch?{...c,claimId:'a'.repeat(64)}:c&&{...c};},
  };
  return {trust,trace,map,state,clock,approvedDigest:approvalDigest,approvalMutate,approvalCalls:[]};
}
const writeMethods = fake=>fake.calls.filter(c=>c.method!=='GET').map(c=>c.method);
const runWindow=(fake,t,authorization=windowReceipt(),execute=executeMaintenanceWindow,patchIo=x=>x,modifyFetch=fn=>fn)=>{
  const reader=createGithubReleaseAdapter({token:TOKEN,fetchImpl:approvalFetch(t)});
  const trust={...t.trust,observeApproval:reader.observeWindowApproval};
  return execute(makeInput(),authorization,served,publisher,
    patchIo(createGithubReleaseAdapter({token:TOKEN,fetchImpl:modifyFetch(fake.fetchImpl)})),trust);
};
const wanted=['POST','POST','PATCH'];
const wpos=makeFakeGithub(); const tpos=makeWindowTrust();
const wp=await runWindow(wpos,tpos);
assert.equal(wp.status,'published-verified');
assert.equal(wp.hardExclusive,false);
assert.deepEqual(writeMethods(wpos),wanted);
assert.equal(sha(wpos.state.releases[0].assets[0].bytes),SUBJECT_SHA);
// Literal chronological oracle: downloaded original draft before irreversible PATCH.
const publishIndex=wpos.calls.findIndex(c=>c.method==='PATCH');
const draftReadIndex=wpos.calls.findIndex(c=>new URL(c.url).hostname==='objects.githubusercontent.com');
assert.ok(draftReadIndex>0 && draftReadIndex<publishIndex);
const censusBefore=wpos.calls.slice(0,publishIndex).filter(c=>new URL(c.url).pathname==='/repos/altsun/manga-translator/releases'&&c.method==='GET');
assert.equal(censusBefore.length,4);
assert.equal(tpos.approvalCalls.length,60); // 10 guards x 6 bounded GETs
const firstPilotReadCount=wpos.calls.filter(c=>c.method==='GET').length;
const replay=await runWindow(wpos,tpos);
assert.equal(replay.status,'already-published-verified');
assert.deepEqual(replay.writes,[]);assert.deepEqual(writeMethods(wpos),wanted);
assert.equal(tpos.trace.filter(x=>x==='reserve').length,1);
assert.deepEqual(tpos.approvalCalls.slice(0,6),[
 '/repos/altsun/manga-translator/actions/runs/901',
 '/repos/altsun/manga-translator/actions/runs/901/attempts/1/jobs?per_page=100',
 '/repos/altsun/manga-translator/actions/runs/901/approvals',
 '/repos/altsun/manga-translator/actions/runs/901/approvals',
 '/repos/altsun/manga-translator/actions/runs/901/attempts/1/jobs?per_page=100',
 '/repos/altsun/manga-translator/actions/runs/901']);

let windowNegatives=0;
async function refuseWindow(label, fake, t, writes=[], authorization=windowReceipt(), execute=executeMaintenanceWindow, patchIo=x=>x, modifyFetch=fn=>fn) {
  const outcome=await runWindow(fake,t,authorization,execute,patchIo,modifyFetch);
  assert.equal(outcome.status,'hold',label);
  assert.deepEqual(writeMethods(fake),writes,label);
  windowNegatives++;
  return outcome;
}
for(const [field,value] of [
 ['ownerId',8],['writerId',8],['repositoryId',8],['repository','other/repo'],['sourceSha','9'.repeat(40)],
 ['sourceTree','9'.repeat(40)],['version','7.7.7'],['tag','v7.7.7'],['originalWorkflowId',8],
 ['originalRunId',8],['originalAttempt',2],['artifactId',8],['transportSha','9'.repeat(64)],
 ['subjectSha','9'.repeat(64)],['servedReceiptSha','9'.repeat(64)],['publisherWorkflow','other.yml'],
 ['publisherRunId',8],['publisherAttempt',2],['publisherWorkflowId',8],['publisherJobId',8],['environmentId',8],['issuedAt',issued+2],['expiresAt',issued+1],
 ['operations',['publish']],['riskDecision','exclusive-lock'],['nonce','bad']]){
  const f=makeFakeGithub(),t=makeWindowTrust();
  await refuseWindow(field,f,t,[],windowReceipt({[field]:value}));
  assert.equal(f.calls.length,0,field);assert.equal(t.trace.length,0,field);
}
await refuseWindow('unapproved canonical digest',makeFakeGithub(),makeWindowTrust(),[],windowReceipt({nonce:'7'.repeat(64)}));
for(const [field,value] of [['defaultSha','9'.repeat(40)],['defaultRef','refs/heads/main'],['protectedSource',false],
 ['immutableReleases',false],['draftVisibility',false],['writerInventoryComplete',false],
 ['noObservedCompetitor',false],['approvalCurrent',false],['writerId',8],['sourceTree','9'.repeat(40)],
 ['version','7.7.7'],['tag','v7.7.7'],['originalWorkflowId',8],['originalRunId',8],['originalAttempt',2],
 ['artifactId',8],['transportSha','9'.repeat(64)],['subjectSha','9'.repeat(64)],['publisherWorkflow','other.yml'],
 ['publisherAttempt',2],['publisherWorkflowId',8],['publisherJobId',8],['environmentId',8],['servedReceiptSha','9'.repeat(64)]]){
  const f=makeFakeGithub();await refuseWindow(field,f,makeWindowTrust({overrides:{[field]:value}}));
  assert.equal(f.calls.length,0);
}
for(const [label,mutate] of [
 ['missing approval',(v,p)=>p.endsWith('/approvals')?[]:v],
 ['duplicate approvals',(v,p)=>p.endsWith('/approvals')?[v[0],v[0]]:v],
 ['foreign owner',(v,p)=>p.endsWith('/approvals')?[{...v[0],user:{id:8}}]:v],
 ['rejected approval',(v,p)=>p.endsWith('/approvals')?[{...v[0],state:'rejected'}]:v],
 ['wrong digest',(v,p)=>p.endsWith('/approvals')?[{...v[0],comment:'manga-release-window-v1 sha256:'+'9'.repeat(64)}]:v],
 ['wrong environment',(v,p)=>p.endsWith('/approvals')?[{...v[0],environments:[{id:8,name:'manga-release-github-releases'}]}]:v],
 ['unexpected retry',(v,p)=>p.endsWith('/901')?{...v,run_attempt:2}:v],
 ['run changed during read',(v,p,n)=>p.endsWith('/901')&&n===6?{...v,head_sha:'9'.repeat(40)}:v],
 ['approval changed during read',(v,p,n)=>p.endsWith('/approvals')&&n===4?[{...v[0],state:'rejected'}]:v],
 ['job mismatch',(v,p)=>p.includes('/jobs?')?{...v,total_count:1}:v],
]){
 const f=makeFakeGithub(),t=makeWindowTrust({approvalMutate:mutate});
 await refuseWindow(label,f,t);assert.equal(f.calls.length,0);assert.ok(!t.trace.includes('reserve'));
}
await refuseWindow('claim mismatch',makeFakeGithub(),makeWindowTrust({claimMismatch:true}));
const lost=makeFakeGithub(), tlost=makeWindowTrust({lostReserve:true});
await refuseWindow('lost reservation ACK',lost,tlost);
await refuseWindow('same scope signed new nonce cannot re-reserve',lost,makeWindowTrust({map:tlost.map,approvalDigest:sha(windowReceipt({nonce:'9'.repeat(64)}).raw)}),[],windowReceipt({nonce:'9'.repeat(64)}));
assert.equal(tlost.map.size,1);
const concurrent=makeFakeGithub(),tc=makeWindowTrust();
const claims=await Promise.all([runWindow(concurrent,tc),runWindow(concurrent,makeWindowTrust({map:tc.map}))]);
assert.deepEqual(claims.map(x=>x.status).sort(),['hold','published-verified']);assert.deepEqual(writeMethods(concurrent),wanted);
await refuseWindow('malicious bytes before publish',makeFakeGithub({signedWrongBytes:true}),makeWindowTrust(),['POST','POST']);
const duplicate=makeFakeGithub();
await refuseWindow('duplicate draft during upload',duplicate,makeWindowTrust(),['POST','POST'],windowReceipt(),executeMaintenanceWindow,x=>x,inner=>async(url,init)=>{
 const r=await inner(url,init);
 if(new URL(url).hostname==='uploads.github.com')duplicate.state.releases.push({...duplicate.state.releases[0],id:55555});
 return r;
});
const expired=makeFakeGithub(),texp=makeWindowTrust();
await refuseWindow('expiry equality after create',expired,texp,['POST'],windowReceipt(),executeMaintenanceWindow,x=>x,inner=>async(url,init)=>{
 const r=await inner(url,init);if(init.method==='POST')texp.clock.now=receiptFields.expiresAt;return r;
});
const late=makeFakeGithub(),tlate=makeWindowTrust();
await refuseWindow('competitor after exact draft read',late,tlate,['POST','POST'],windowReceipt(),executeMaintenanceWindow,x=>({
 ...x,observeDraftExact:async(...args)=>{const s=await x.observeDraftExact(...args);if(s.release.assets.length===1)tlate.state.noObservedCompetitor=false;return s;}
}));
const stale=makeFakeGithub(),tstale=makeWindowTrust();
await refuseWindow('source changes after exact draft read',stale,tstale,['POST','POST'],windowReceipt(),executeMaintenanceWindow,x=>({
 ...x,observeDraftExact:async(...args)=>{const s=await x.observeDraftExact(...args);if(s.release.assets.length===1)tstale.state.defaultSha='9'.repeat(40);return s;}
}));
const lateExpiry=makeFakeGithub(),tlateExpiry=makeWindowTrust();
await refuseWindow('expiry after exact draft download',lateExpiry,tlateExpiry,['POST','POST'],windowReceipt(),executeMaintenanceWindow,x=>({
 ...x,observeDraftExact:async(...args)=>{const s=await x.observeDraftExact(...args);if(s.release.assets.length===1)tlateExpiry.clock.now=receiptFields.expiresAt;return s;}
}));
for(const [index,methods] of [[1,['POST']],[2,['POST','POST']],[3,wanted]]){
 const f=makeFakeGithub(),t=makeWindowTrust();let seen=0;
 await refuseWindow('uncertain write ACK '+index,f,t,methods,windowReceipt(),executeMaintenanceWindow,x=>x,inner=>async(url,init)=>{
  const r=await inner(url,init);
  if(init.method!=='GET'&&++seen===index)throw Error('synthetic acknowledged server mutation then lost response');
  return r;
 });
 if(index<3){
   const outcome=await runWindow(f,t);assert.equal(outcome.status,'hold');assert.deepEqual(writeMethods(f),methods);
 }else{
   assert.equal((await runWindow(f,t)).status,'already-published-verified');assert.deepEqual(writeMethods(f),methods);
 }
}
const finalBad=makeFakeGithub();
await refuseWindow('published immutable evidence missing',finalBad,makeWindowTrust(),wanted,windowReceipt(),executeMaintenanceWindow,x=>x,inner=>async(url,init)=>{
 const r=await inner(url,init);if(init.method==='PATCH')finalBad.state.releases[0].immutable=false;return r;
});
// Actual source mutation controls. Source normalizes CRLF only for anchor text.
const windowSource=readFileSync(new URL('./maintenance-window.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
const mwDir=mkdtempSync(join(tmpdir(),'manga-release-window-mutants-'));
writeFileSync(join(mwDir,'policy.mjs'),policySource);
const mutations=[
 ['writer scope','row.writerId === publisher.writerId','true',()=>[makeFakeGithub(),makeWindowTrust({overrides:{writerId:8},approvalDigest:sha(windowReceipt({writerId:8}).raw)}),windowReceipt({writerId:8})]],
 ['expiry','n < row.expiresAt','true',()=>[makeFakeGithub(),makeWindowTrust({clock:{now:receiptFields.expiresAt}}),windowReceipt()]],
 ['competitor','o.noObservedCompetitor === true','true',()=>[makeFakeGithub(),makeWindowTrust({overrides:{noObservedCompetitor:false}}),windowReceipt()]],
 ['claim identity','c.claimId === claimId','true',()=>[makeFakeGithub(),makeWindowTrust({claimMismatch:true}),windowReceipt()]],
 ['draft bytes','observed.bytesSha256===e.subjectSha','true',()=>[makeFakeGithub({signedWrongBytes:true}),makeWindowTrust(),windowReceipt()]],
];
let mwKilled=0;
try{
 for(const [label,from,to,setup] of mutations){
   assert.equal(windowSource.split(from).length,2,label);
   const file=join(mwDir,'mutant-'+mwKilled+'.mjs');writeFileSync(file,windowSource.replace(from,to));
   const mod=await import(pathToFileURL(file).href);
   const [f,t,a]=setup(),original=await runWindow(f,t,a);
   const [mf,mt,ma]=setup(),mutated=await runWindow(mf,mt,ma,mod.executeMaintenanceWindow);
   assert.equal(original.status,'hold',label);
   // Corrupt draft bytes mutant publishes but final digest still refuses;
   // literal independent safety property is no PATCH, not merely HOLD.
   if(label==='draft bytes')assert.deepEqual(writeMethods(mf),wanted,label);
   else assert.equal(mutated.status,'published-verified',label);
   mwKilled++;
 }
}finally{rmSync(mwDir,{recursive:true,force:true});}
const approvalSource=readFileSync(new URL('./maintenance-approval.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
const apDir=mkdtempSync(join(tmpdir(),'manga-approval-mutants-'));
let approvalKilled=0;
try{
  for(const [from,to,change] of [
   ["a.comment==='manga-release-window-v1 sha256:'+x.receiptSha","true",v=>[{...v[0],comment:'wrong digest'}]],
   ['a?.user?.id===x.ownerId','true',v=>[{...v[0],user:{id:8}}]],
   ['rows.length===1','rows.length>=1',v=>[v[0],v[0]]],
  ]){
   assert.equal(approvalSource.split(from).length,2);
   const file=join(apDir,'approval-'+approvalKilled+'.mjs');writeFileSync(file,approvalSource.replace(from,to));
   const mod=await import(pathToFileURL(file).href);
   const t=makeWindowTrust({approvalMutate:(v,p)=>p.endsWith('/approvals')?change(v):v});
   const x={repositoryId:1469579118,ownerId:9000,environmentId:904,sourceSha:SOURCE_SHA,workflowId:902,runId:901,attempt:1,jobId:903,receiptSha:approvedDigest};
   const real=createGithubReleaseAdapter({token:TOKEN,fetchImpl:approvalFetch(t)});
   await assert.rejects(real.observeWindowApproval(x));
   const f=approvalFetch(t), get=async p=>{const r=await f('https://api.github.com/repos/altsun/manga-translator'+p,{method:'GET',headers:{Authorization:'Bearer '+TOKEN}});const reader=r.body.getReader();const b=await reader.read();return JSON.parse(Buffer.from(b.value).toString());};
   assert.equal((await mod.observeMaintenanceApproval(x,get)).result,'observed-exact-owner-approval');
   approvalKilled++;
  }
}finally{rmSync(apDir,{recursive:true,force:true});}
console.log(JSON.stringify({maintenanceWindowPositive:1,readOnlyIdempotence:1,negative:windowNegatives,
  concurrentOneReservation:true,lostWriteAckCases:3,mutantsKilled:mwKilled,approvalMutantsKilled:approvalKilled,
  firstPilotSyntheticReleaseReads:firstPilotReadCount,firstPilotApprovalReads:60,hardExclusive:false,
  actualProviderCalls:0,actualReleaseWrites:0},null,2));

// Pagination completion is a safety property, not a page-size heuristic.
// Literal wire sequence and zero-write oracle on the actual fixed adapter.
const releasePage=(page,alias=false,reverse=false)=>`https://api.github.com/${alias?'repositories/1469579118':'repos/altsun/manga-translator'}/releases?${reverse?'page='+page+'&per_page=100':'per_page=100&page='+page}`;
const relation=(page,rel,alias=false,reverse=false)=>`<${releasePage(page,alias,reverse)}>; rel="${rel}"`;
const unrelated=(id=42)=>({id,tag_name:'v0.1.0',draft:false});
const hidden={id:77,tag_name:TAG,draft:true};
const pageWire=(fake,pages,assetLink=null)=>{
  const seen=[];
  const fetchImpl=async(url,init)=>{
    const u=new URL(url);
    if(init.method==='GET'&&u.pathname==='/repos/altsun/manga-translator/releases'){
      const page=Number(u.searchParams.get('page'));
      const expectedUrl=releasePage(page);
      assert.equal(url,expectedUrl,'constructed canonical URL only');
      seen.push(page);
      fake.calls.push({url,init,headers:init.headers,method:init.method});
      const entry=pages(page);
      assert.ok(entry,'unexpected page reached');
      return fakeResponse({status:200,url,body:entry.rows,headers:{'content-type':'application/json',...(entry.link===null?{}:{link:entry.link})}});
    }
    if(assetLink!==null&&init.method==='GET'&&/^\/repos\/altsun\/manga-translator\/releases\/[1-9][0-9]*\/assets$/u.test(u.pathname)){
      fake.calls.push({url,init,headers:init.headers,method:init.method});
      const id=Number(u.pathname.split('/')[5]);
      const actual=fake.state.releases.find(r=>r.id===id)?.assets??[];
      return fakeResponse({status:200,url,body:actual.map(a=>({id:a.id,name:a.name,size:a.size,digest:a.digest,state:a.state})),
        headers:{'content-type':'application/json',link:assetLink}});
    }
    return fake.fetchImpl(url,init);
  };
  return {fetchImpl,seen};
};
const hiddenPages=n=>n===1?{rows:[unrelated()],link:relation(2,'next',true,true)+', '+relation(2,'last')}:
 n===2?{rows:[hidden],link:relation(1,'prev',true)+', '+relation(1,'first',true)}:null;
const hiddenFake=makeFakeGithub(),hiddenTransport=pageWire(hiddenFake,hiddenPages);
const hiddenAdapter=createGithubReleaseAdapter({token:TOKEN,fetchImpl:hiddenTransport.fetchImpl});
const hiddenObservation=await hiddenAdapter.observe(validateReleaseInput(makeInput()));
assert.deepEqual(hiddenObservation.matchingReleases,[{id:77,tagName:TAG,draft:true}]);
assert.deepEqual(hiddenTransport.seen,[1,2]);
assert.equal((await executeGithubRelease(makeInput(),hiddenAdapter)).result,'hold');
assert.deepEqual(writeMethods(hiddenFake),[]);
const hiddenWindowFake=makeFakeGithub(),hiddenWindowWire=pageWire(hiddenWindowFake,hiddenPages);
const hiddenWindow=await runWindow(hiddenWindowFake,makeWindowTrust(),windowReceipt(),executeMaintenanceWindow,x=>x,()=>hiddenWindowWire.fetchImpl);
assert.equal(hiddenWindow.status,'hold');assert.deepEqual(hiddenWindowWire.seen,[1,2]);
assert.deepEqual(writeMethods(hiddenWindowFake),[]);
const pgood=makeFakeGithub();
const pgoodWire=pageWire(pgood,n=>n===1?{rows:[unrelated()],link:relation(2,'next')}:
 n===2?{rows:[unrelated(43)],link:relation(1,'prev')}:null);
const pgoodAdapter=createGithubReleaseAdapter({token:TOKEN,fetchImpl:pgoodWire.fetchImpl});
assert.equal((await pgoodAdapter.observe(validateReleaseInput(makeInput()))).complete,true);
assert.deepEqual(pgoodWire.seen,[1,2]);assert.deepEqual(writeMethods(pgood),[]);
const pfull=makeFakeGithub(),pfullWire=pageWire(pfull,n=>n===1?{rows:Array.from({length:100},(_,i)=>unrelated(300+i)),link:relation(2,'next')+', '+relation(2,'last')}:
 n===2?{rows:[unrelated(450)],link:relation(1,'prev')+', '+relation(2,'last')}:null);
assert.equal((await createGithubReleaseAdapter({token:TOKEN,fetchImpl:pfullWire.fetchImpl}).observe(validateReleaseInput(makeInput()))).complete,true);
assert.deepEqual(pfullWire.seen,[1,2]);assert.deepEqual(writeMethods(pfull),[]);

let pageNegatives=0;
async function rejectPages(label,pages,expectedPages){
  const f=makeFakeGithub(),w=pageWire(f,pages),a=createGithubReleaseAdapter({token:TOKEN,fetchImpl:w.fetchImpl});
  const outcome=await executeGithubRelease(makeInput(),a);
  assert.equal(outcome.result,'hold',label);assert.deepEqual(w.seen,expectedPages,label);
  assert.deepEqual(writeMethods(f),[],label);pageNegatives++;
}
for(const [label,link] of [
 ['foreign host',relation(2,'next').replace('api.github.com','example.invalid')],
 ['foreign path',relation(2,'next').replace('/releases?','/issues?')],
 ['foreign numeric repo',relation(2,'next',true).replace('1469579118','1469579119')],
 ['duplicate query',relation(2,'next').replace('page=2','page=2&page=2')],
 ['changed page size',relation(2,'next').replace('per_page=100','per_page=99')],
 ['missing page size',relation(2,'next').replace('per_page=100&','')],
 ['unapproved query',relation(2,'next').replace('page=2','page=2&foo=bar')],
 ['encoded path',relation(2,'next').replace('/releases?','/%72eleases?')],
 ['port',relation(2,'next').replace('api.github.com','api.github.com:443')],
 ['userinfo',relation(2,'next').replace('api.github.com','ignored@api.github.com')],
 ['fragment',relation(2,'next').replace('page=2>','page=2#x>')],
 ['missing relation','<'+releasePage(2)+'>'],
 ['mixed relation',relation(2,'next prev')],
 ['duplicate relation',relation(2,'next')+', '+relation(2,'next')],
 ['loop',relation(1,'next')],
 ['skipped page',relation(3,'next')],
 ['contradictory last',relation(2,'next')+', '+relation(1,'last')],
 ['last without next',relation(2,'last')],
 ['wrong prev at first',relation(1,'prev')+', '+relation(2,'next')],
 ['unexpected first',relation(2,'first')+', '+relation(2,'next')],
 ['unrecognized rel',relation(2,'alternate')],
 ['empty link',''],
]) await rejectPages(label,n=>n===1?{rows:[unrelated()],link}:null,[1]);
await rejectPages('empty first continuation',n=>n===1?{rows:[],link:relation(2,'next')}:null,[1]);
await rejectPages('empty later continuation',n=>n===1?{rows:[unrelated()],link:relation(2,'next')}:n===2?{rows:[],link:null}:null,[1,2]);
await rejectPages('duplicate ID across pages',n=>n===1?{rows:[unrelated()],link:relation(2,'next')}:n===2?{rows:[unrelated()],link:null}:null,[1,2]);
await rejectPages('last drifts',n=>n===1?{rows:[unrelated()],link:relation(2,'next')+', '+relation(3,'last')}:n===2?{rows:[unrelated(43)],link:relation(3,'next')+', '+relation(4,'last')}:null,[1,2]);
await rejectPages('last disappears before terminal',n=>n===1?{rows:[unrelated()],link:relation(2,'next')+', '+relation(3,'last')}:n===2?{rows:[unrelated(43)],link:null}:null,[1,2]);
await rejectPages('full terminal missing proof',n=>n===1?{rows:Array.from({length:100},(_,i)=>unrelated(200+i)),link:null}:null,[1]);
await rejectPages('bounded maximum and no page11',n=>n<=10?{rows:[unrelated(100+n)],link:relation(n+1,'next')}:null,[1,2,3,4,5,6,7,8,9,10]);

const assetContinuation='<https://api.github.com/repos/altsun/manga-translator/releases/1001/assets?per_page=100&page=2>; rel="next"';
const assetFake=seedExisting(makeFakeGithub()),assetWire=pageWire(assetFake,n=>({rows:[{id:1001,tag_name:TAG,draft:false}],link:null}),assetContinuation);
const assetAdapter=createGithubReleaseAdapter({token:TOKEN,fetchImpl:assetWire.fetchImpl});
await assert.rejects(assetAdapter.observe(validateReleaseInput(makeInput())),e=>e.code==='ASSET_LIST_INCOMPLETE');
assert.deepEqual(writeMethods(assetFake),[]);
assert.equal(assetFake.calls.some(c=>new URL(c.url).hostname==='objects.githubusercontent.com'),false);
const assetDraftFake=makeFakeGithub(),assetDraftWire=pageWire(assetDraftFake,n=>({rows:assetDraftFake.state.releases.map(r=>({id:r.id,tag_name:r.tagName,draft:r.draft})),link:null}),assetContinuation);
assert.equal((await runWindow(assetDraftFake,makeWindowTrust(),windowReceipt(),executeMaintenanceWindow,x=>x,()=>assetDraftWire.fetchImpl)).status,'hold');
assert.deepEqual(writeMethods(assetDraftFake),['POST']); // only acknowledged draft; no upload
// Approval-history and exact publisher job list cannot hide extra rows with Link.
for(const suffix of ['/approvals','/attempts/1/jobs?per_page=100']){
 const t=makeWindowTrust(),fetchImpl=approvalFetch(t);
 const read=createGithubReleaseAdapter({token:TOKEN,fetchImpl:async(url,init)=>{
   const r=await fetchImpl(url,init);
   if(url.endsWith(suffix))r.headers.set('link',relation(2,'next'));
   return r;
 }});
 await assert.rejects(read.observeWindowApproval({repositoryId:1469579118,ownerId:9000,environmentId:904,
  sourceSha:SOURCE_SHA,workflowId:902,runId:901,attempt:1,jobId:903,receiptSha:approvedDigest}));
 pageNegatives++;
}
// Source mutants reproduce the false absent and asset incomplete success.
const paginationSource=readFileSync(new URL('./github-release-adapter.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
const pgDir=mkdtempSync(join(tmpdir(),'manga-release-pagination-mutants-'));
writeFileSync(join(pgDir,'policy.mjs'),policySource);
writeFileSync(join(pgDir,'maintenance-approval.mjs'),readFileSync(new URL('./maintenance-approval.mjs',import.meta.url)));
let paginationKilled=0;
try{
 for(const [from,to] of [
  ['const continuation=releaseLinks(link,page,expectedLast);','const continuation=releaseLinks(null,page,expectedLast);'],
  ['if (link !== null || list.length === 100) {','if (list.length === 100) {'],
 ]){
  assert.equal(paginationSource.split(from).length,2);
  const file=join(pgDir,'mutant-'+paginationKilled+'.mjs');writeFileSync(file,paginationSource.replace(from,to));
  const mod=await import(pathToFileURL(file).href);
  if(paginationKilled===0){
    const f=makeFakeGithub(),w=pageWire(f,hiddenPages),a=mod.createGithubReleaseAdapter({token:TOKEN,fetchImpl:w.fetchImpl});
    const o=await a.observe(validateReleaseInput(makeInput()));assert.deepEqual(o.matchingReleases,[]);
    assert.deepEqual(w.seen,[1]);await executeGithubRelease(makeInput(),a);
    assert.ok(writeMethods(f).includes('POST'),'omitted Link must reproduce unsafe first write');
  }else{
    const f=seedExisting(makeFakeGithub()),w=pageWire(f,n=>({rows:[{id:1001,tag_name:TAG,draft:false}],link:null}),assetContinuation);
    const a=mod.createGithubReleaseAdapter({token:TOKEN,fetchImpl:w.fetchImpl});
    assert.equal((await executeGithubRelease(makeInput(),a)).result,'already-published-verified');
  }
  paginationKilled++;
 }
}finally{rmSync(pgDir,{recursive:true,force:true});}
console.log(JSON.stringify({paginationPositive:2,hiddenDraftNoWrites:2,paginationNegatives:pageNegatives,assetContinuationRefusals:2,paginationMutantsKilled:paginationKilled,providerCalls:0}));

// Every discriminator row needs a valid Git short tag ref before it is
// classified as unrelated. Literal unrelated positives need not be SemVer.
const validUnrelated=['release/2026-12','v0.0.0-rc.1','alpha+build.1','beta_2','β版','a.LOCK','-tag'];
const legit=makeFakeGithub();
const legitWire=pageWire(legit,n=>n===1?{rows:[
  ...validUnrelated.map((tag_name,i)=>({id:400+i,tag_name,draft:i%2===0})),
  ...legit.state.releases.map(r=>({id:r.id,tag_name:r.tagName,draft:r.draft})),
],link:null}:null);
const legitWindow=await runWindow(legit,makeWindowTrust(),windowReceipt(),executeMaintenanceWindow,x=>x,()=>legitWire.fetchImpl);
assert.equal(legitWindow.status,'published-verified');assert.deepEqual(writeMethods(legit),wanted);
const malformedTags=['',' ','foo bar','foo\tbar','foo\nbar','foo\x00bar','foo\x7fbar','foo\u0085bar',
  'foo\u200bbar','foo\ud800bar','~tag','foo^bar','foo:bar','foo?bar','foo*bar','foo[bar',
  'foo\\bar','foo..bar','foo@{bar','@','/foo','foo/','foo//bar','.foo','foo/.bar','foo.','foo.lock','foo.lock/bar'];
let malformedNoWrites=0;
for(const tag_name of malformedTags){
  const pages=n=>n===1?{rows:[{id:2,tag_name,draft:true}],link:null}:null;
  const oldFake=makeFakeGithub(),oldWire=pageWire(oldFake,pages);
  const oldResult=await executeGithubRelease(makeInput(),createGithubReleaseAdapter({token:TOKEN,fetchImpl:oldWire.fetchImpl}));
  assert.equal(oldResult.result,'hold',JSON.stringify(tag_name));assert.deepEqual(writeMethods(oldFake),[]);
  const newFake=makeFakeGithub(),newWire=pageWire(newFake,pages);
  const newResult=await runWindow(newFake,makeWindowTrust(),windowReceipt(),executeMaintenanceWindow,x=>x,()=>newWire.fetchImpl);
  assert.equal(newResult.status,'hold',JSON.stringify(tag_name));assert.deepEqual(writeMethods(newFake),[]);
  malformedNoWrites+=2;
}
// Same failure on a non-first page must not be masked by valid unrelated rows.
const malformedLater=n=>n===1?{rows:[unrelated()],link:relation(2,'next')}:
 n===2?{rows:[{id:2,tag_name:'',draft:true}],link:null}:null;
for(const mode of ['legacy','window']){
  const f=makeFakeGithub(),w=pageWire(f,malformedLater);
  const r=mode==='legacy'?await executeGithubRelease(makeInput(),createGithubReleaseAdapter({token:TOKEN,fetchImpl:w.fetchImpl})):
    await runWindow(f,makeWindowTrust(),windowReceipt(),executeMaintenanceWindow,x=>x,()=>w.fetchImpl);
  assert.equal(r.result??r.status,'hold');assert.deepEqual(w.seen,[1,2]);assert.deepEqual(writeMethods(f),[]);malformedNoWrites++;
}
// Mutate actual adapter to former typeof-only behavior; blank row is now
// silently unrelated and a create POST occurs, discriminating literal safety.
const tagSource=readFileSync(new URL('./github-release-adapter.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
const tagDir=mkdtempSync(join(tmpdir(),'manga-release-tag-census-mutant-'));
try{
  writeFileSync(join(tagDir,'policy.mjs'),policySource);
  writeFileSync(join(tagDir,'maintenance-approval.mjs'),readFileSync(new URL('./maintenance-approval.mjs',import.meta.url)));
  const old='!validCensusTag(row.tag_name)';
  assert.equal(tagSource.split(old).length,2);
  const file=join(tagDir,'mutant.mjs');writeFileSync(file,tagSource.replace(old,"typeof row.tag_name !== 'string'"));
  const mod=await import(pathToFileURL(file).href);
  const blank=n=>n===1?{rows:[{id:2,tag_name:'',draft:true}],link:null}:null;
  for(const mode of ['legacy','window']){
    const f=makeFakeGithub(),w=pageWire(f,blank),adapter=mod.createGithubReleaseAdapter({token:TOKEN,fetchImpl:w.fetchImpl});
    if(mode==='legacy')await executeGithubRelease(makeInput(),adapter);
    else await runWindow(f,makeWindowTrust(),windowReceipt(),executeMaintenanceWindow,()=>adapter);
    assert.equal(writeMethods(f)[0],'POST','former discriminator must expose unsafe first write');
  }
}finally{rmSync(tagDir,{recursive:true,force:true});}
console.log(JSON.stringify({validUnrelatedTags:validUnrelated.length,actualWindowPositive:1,
  malformedTagControls:malformedTags.length,malformedNoWriteExecutions:malformedNoWrites,
  tagCensusMutantsKilled:1,legacyAndWindowMutationWitness:2,providerCalls:0}));
