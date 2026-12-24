import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { fingerprintStaticArtifact } from '../../scripts/release-artifact-receipt.mjs';

const design = JSON.parse(readFileSync(new URL('./design.fixture.json', import.meta.url), 'utf8'));
const repo = 'altsun/manga-translator';
const repositoryId = 1469579118;
const ref = 'refs/heads/fork-main';
const workflow = '.github/workflows/release-static-provenance.yml';
const pin = '24.22.3';
const commit = '1'.repeat(40), tree = '2'.repeat(40), lockBlob = '3'.repeat(40);
const alternative = '4'.repeat(40);
const designSource = '3c2244411011bfcb69e3478fcaa5564770d34343';
const oldEvergreenReceipt = '96bb8170966ce3062b6455a82a6588fea373320b';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const oid = x => typeof x === 'string' && /^(?!0{40}$)[a-f0-9]{40}$/u.test(x);
const id = n => Number.isSafeInteger(n) && n > 0;
const digest = x => typeof x === 'string' && /^[0-9a-f]{64}$/u.test(x);
const check = (ok, what) => { if (!ok) throw new Error(what); };
const isRecord = x => x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype;
const objectKeys = (x, keys) => isRecord(x) && Object.keys(x).length === keys.length &&
  keys.every(key => Object.hasOwn(x, key));
const unordered = (x, kv) => objectKeys(x, Object.keys(kv)) && Object.entries(kv).every(([k,v]) => x[k] === v);

function verifyDesign(d) {
  check(objectKeys(d, ['kind','designReviewSource','futureWorkflowPath','sourceScope','buildStage','attestationStage']) &&
    d.kind === 'offline-workflow-contract-not-a-github-workflow' && d.designReviewSource === designSource &&
    d.futureWorkflowPath === workflow, 'Executable, unreviewed or wrong design scope');
  check(unordered(d.sourceScope, { repository: repo, repositoryId, visibility: 'public', ref, event: 'push',
    candidateSelection: 'event-commit-only', callerInputs: false }), 'Wrong event or caller-selected checkout');
  const { permissions: read, ...build } = d.buildStage ?? {};
  check(unordered(read, { contents: 'read' }) && unordered(build, {
    runnerEnvironment: 'github-hosted', runnerImage: 'ubuntu-24.04',
    checkoutActionPin: '3d3c42e5aac5ba805825da76410c181273ba90b1',
    setupNodeActionPin: '249970729cb0ef3589644e2896645e5dc5ba9c38',
    persistCheckoutCredentials: false, dependencyPolicy: 'locked-ignore-scripts',
    nodeVersionInput: '.node-version', nodeVersion: pin, packagePolicy: 'explicit-static-output-only',
  }), 'Build runner, pins or least-privilege policy mismatch');
  const { permissions: write, ...attester } = d.attestationStage ?? {};
  check(unordered(write, { contents: 'read', 'id-token': 'write', attestations: 'write' }) && unordered(attester, {
    runnerEnvironment: 'github-hosted', runnerImage: 'ubuntu-24.04', requiresOwnerReview: true,
    checkoutInAttester: false, sourceExecutionInAttester: false, dependsOn: 'build',
    handoffContract: 'same-run-same-attempt-vetted-native-transfer-unimplemented', supportedAction: 'actions/attest',
    reviewedActionPin: '1e69f48acb82d1966a394da916b4c1698aa569d6',
    subjectPolicy: 'one-verified-inner-archive-explicit-subject', registryPublication: false, deployment: false,
  }), 'Attestation runner, action pin, artifact scope or entitlements mismatch');
}

// Non-production synthetic USTAR writer and bounded data-only reader. No
// archive extraction, GitHub upload, signer, runner, or executable workflow.
const block = 512;
const fields = { name: [0,100], mode: [100,8], uid: [108,8], gid: [116,8],
  size: [124,12], time: [136,12], checksum: [148,8], type: [156,1], link: [157,100],
  magic: [257,6], version: [263,2] };
const ascii = s => Buffer.from(s, 'ascii');
const asciiPath = name => name === '_headers' || name === 'index.html' ||
  /^(?:src|vendor)\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/u.test(name) && !name.endsWith('.');
const oct = (n, width) => n.toString(8).padStart(width - 1, '0') + '\0';
function writeTar(entries) {
  const chunks = [];
  for (const { path, bytes } of entries) {
    const h = Buffer.alloc(block);
    h.write(path, ...fields.name, 'ascii');
    h.write(oct(0o644, 8), fields.mode[0], 8, 'ascii');
    h.write(oct(0, 8), fields.uid[0], 8, 'ascii');
    h.write(oct(0, 8), fields.gid[0], 8, 'ascii');
    h.write(oct(bytes.length, 12), fields.size[0], 12, 'ascii');
    h.write(oct(0, 12), fields.time[0], 12, 'ascii');
    h.fill(0x20, fields.checksum[0], fields.checksum[0] + fields.checksum[1]);
    h.write('0', fields.type[0], 1, 'ascii');
    h.write('ustar\x0000', fields.magic[0], 8, 'ascii');
    const sum = h.reduce((a,b) => a + b, 0);
    h.write(sum.toString(8).padStart(6,'0') + '\0 ', fields.checksum[0], 8, 'ascii');
    const padding = (block - bytes.length % block) % block;
    chunks.push(h, bytes, Buffer.alloc(padding));
  }
  return Buffer.concat([...chunks, Buffer.alloc(2 * block)]);
}

function readArchive(bytes, paths) {
  const limit = 128 * 1024;
  check(Buffer.isBuffer(bytes) && bytes.length > 1024 && bytes.length <= limit && bytes.length % block === 0,
    'Malformed or oversized inner archive');
  const expected = [...paths].sort();
  check(expected.length > 1 && expected.length <= 128 && expected.every(asciiPath) &&
    new Set(expected.map(p => p.toLowerCase())).size === expected.length &&
    expected.includes('index.html') && expected.includes('_headers'), 'Invalid independent static inventory');
  const rows = [];
  const zeros = slice => slice.every(b => b === 0);
  let pointer = 0;
  for (const p of expected) {
    const h = bytes.subarray(pointer, pointer + block);
    check(h.length === block && h.subarray(0,100).equals(Buffer.concat([ascii(p), Buffer.alloc(100 - p.length)])),
      'Wrong, duplicate, missing or unordered archive path');
    check(h.subarray(100,108).equals(ascii('0000644\0')) && h.subarray(108,124).equals(ascii('0000000\x000000000\0')) &&
      h.subarray(136,148).equals(ascii('00000000000\0')) && h[156] === 0x30 &&
      zeros(h.subarray(157,257)) && h.subarray(257,265).equals(ascii('ustar\x0000')) &&
      zeros(h.subarray(265)), 'Non-canonical archive header or non-regular member');
    const encodedSize = h.subarray(124,136).toString('latin1');
    check(/^[0-7]{11}\0$/u.test(encodedSize), 'Invalid archive file size');
    const size = Number.parseInt(encodedSize.slice(0,-1), 8);
    check(size <= limit && pointer + block + size <= bytes.length, 'Unbounded archive member');
    const actual = h.subarray(148,156).toString('latin1');
    const sum = h.subarray(0,148).reduce((a,b) => a + b, 0) + 8 * 32 +
      h.subarray(156).reduce((a,b) => a + b, 0);
    check(actual === sum.toString(8).padStart(6,'0') + '\0 ', 'Bad archive checksum');
    const dataStart = pointer + block, dataEnd = dataStart + size;
    pointer = dataStart + Math.ceil(size / block) * block;
    check(zeros(bytes.subarray(dataEnd, pointer)), 'Non-canonical archive padding');
    rows.push({ path: p, bytes: bytes.subarray(dataStart, dataEnd), kind: 'regular-file' });
  }
  check(bytes.length === pointer + 2 * block && zeros(bytes.subarray(pointer)), 'Extra or missing archive members');
  return rows;
}

const lanes = [
  [452272213, '.github/workflows/ci.yml', 'Unit, verification, and static build'],
  [465186990, '.github/workflows/windows-ci.yml', 'Windows unit, verification, and static build'],
];
function verifyFixturedTrust(d, receipt, bytes, expected) {
  verifyDesign(d);
  const { candidate, observed, build, handoff, attest, checks } = receipt;
  check(oid(candidate.sha) && candidate.sha !== oldEvergreenReceipt && candidate.sha !== designSource &&
    oid(candidate.tree) && oid(candidate.lockBlob) && /^\d+\.\d+\.\d+$/u.test(candidate.version),
  'Invalid candidate or attempted historical re-label');
  check(observed.repository === repo && observed.repositoryId === repositoryId && observed.visibility === 'public' &&
    observed.ref === ref && observed.event === 'push' && observed.eventSha === candidate.sha &&
    observed.currentRefSha === candidate.sha && observed.sourceTree === candidate.tree &&
    observed.lockBlob === candidate.lockBlob && observed.nodePin === pin && observed.workflow === workflow &&
    observed.workflowSha === candidate.sha && id(observed.runId) && id(observed.attempt) &&
    candidate.versionOnlyGate === 'synthetic-verified-release-candidate', 'Untrusted event, workflow or stale candidate');
  check(build.repositoryId === repositoryId && build.checkoutSha === candidate.sha && build.tree === candidate.tree &&
    build.lockBlob === candidate.lockBlob && build.nodePinFile === pin && build.actualNode === pin &&
    build.runner === 'github-hosted' && build.runId === observed.runId && build.attempt === observed.attempt && id(build.jobId), 'Build source, lock, Node pin or runner mismatch');
  check(Array.isArray(checks) && checks.length === 2 && checks[0].runId !== checks[1].runId &&
    checks[0].jobId !== checks[1].jobId && checks[0].runId !== observed.runId && checks[1].runId !== observed.runId &&
    !checks.some(c => c.jobId === build.jobId || c.jobId === attest.jobId), 'Ordinary CI identities collide');
  for (const [index, [workflowId, path, name]] of lanes.entries()) {
    const ci = checks[index];
    check(ci.repositoryId === repositoryId && ci.headRepositoryId === repositoryId &&
      ci.workflowId === workflowId && ci.path === path && ci.name === name && ci.event === 'push' &&
      ci.ref === ref && ci.sha === candidate.sha && id(ci.runId) && id(ci.jobId) && id(ci.attempt) &&
      ci.currentRunId === ci.runId && ci.currentAttempt === ci.attempt &&
      ci.jobRunId === ci.runId && ci.jobAttempt === ci.attempt &&
      ci.complete === true && ci.latest === true && ci.conclusion === 'success',
    'Missing, stale or unsuccessful exact ordinary CI');
  }
  check(handoff.scope === 'synthetic-same-run-vetted-transfer' && handoff.runId === observed.runId &&
    handoff.attempt === observed.attempt && handoff.producerJobId === build.jobId &&
    handoff.sourceSha === candidate.sha && handoff.sourceTree === candidate.tree &&
    handoff.archiveName === 'manga-static.tar' && id(handoff.artifactId) &&
    digest(handoff.transportDigest) && handoff.transportDigest !== handoff.archiveDigest,
  'Wrong handoff or substituted transport digest');
  const measured = readArchive(bytes, expected.paths);
  const fingerprint = fingerprintStaticArtifact(measured, expected.paths);
  const inner = sha256(bytes);
  const map = new Map(measured.map(row => [row.path, row.bytes]));
  check(map.get('src/build-info.js')?.equals(ascii(`export const BUILD_COMMIT = "${candidate.sha}";\n`)) &&
    map.get('src/version.js')?.equals(ascii(`export const APP_VERSION = "${candidate.version}";\n`)),
  'Wrong staged build stamp or app version');
  check(inner === handoff.archiveDigest && inner === build.archiveDigest &&
    fingerprint.digest === build.payloadDigest && fingerprint.manifestDigest === build.manifestDigest,
  'Wrong inner archive, canonical payload or file manifest');
  check(objectKeys(expected.fileHashes, expected.paths) && measured.every(({ path, bytes: file }) =>
    sha256(file) === expected.fileHashes[path]), 'Artifact bytes differ from the independent static-source inventory');
  check(attest.intent === 'synthetic-attest-only' && attest.ownerReview === 'synthetic-exact-subject-approved' &&
    attest.repositoryId === repositoryId && attest.workflow === workflow && attest.workflowSha === candidate.sha &&
    attest.runId === observed.runId && attest.attempt === observed.attempt && id(attest.jobId) &&
    attest.jobId !== build.jobId && attest.runner === 'github-hosted' &&
    attest.subjectName === handoff.archiveName && attest.subjectDigest === inner &&
    attest.artifactId === handoff.artifactId && attest.approvedSourceSha === candidate.sha &&
    attest.approvedArchiveDigest === inner && attest.approvalEnvironment === 'offline-attestation-fixture',
  'Wrong synthetic attestation subject or stage scope');
  return { result: 'offline-attestation-design-only', archiveDigest: inner,
    payloadDigest: fingerprint.digest, manifestDigest: fingerprint.manifestDigest };
}

// Known safe fixture files. No private projects, real release data or repo
// sources are used. Expected order is independently authored, not enumerated.
const files = [
  ['_headers', '/*\n  X-Content-Type-Options: nosniff\n'],
  ['index.html', '<!doctype html><title>offline</title>\n'],
  ['src/build-info.js', `export const BUILD_COMMIT = "${commit}";\n`],
  ['src/version.js', 'export const APP_VERSION = "1.2.3";\n'],
  ['vendor/notice.txt', 'Synthetic public fixture notice.\n'],
];
const inventory = ['index.html', 'vendor/notice.txt', '_headers', 'src/version.js', 'src/build-info.js'];
// Separate trusted staging/input oracle for the known fixture, not the
// archive producer's self-described approval/transport receipt.
const independentFiles = { paths: inventory,
  fileHashes: Object.fromEntries(files.map(([p,s]) => [p, sha256(s)])) };
const entries = files.map(([path, str]) => ({ path, bytes: Buffer.from(str), kind: 'regular-file' }));
const archive = writeTar(entries);
const payloadOracle = sha256(Buffer.from('manga-static-artifact-payload-v1\n' +
  files.map(([p,s]) => p.length + ':' + p + ':' + Buffer.byteLength(s) + ':' + s).join('')));
const manifestOracle = sha256('manga-static-artifact-manifest-v1\n' +
  JSON.stringify(files.map(([p,s]) => [p, Buffer.byteLength(s), sha256(s)])) + '\n');
const archiveDigest = sha256(archive);
const transport = sha256(Buffer.from('synthetic outer transfer, not an attestation subject'));
const expected = { result: 'offline-attestation-design-only', archiveDigest,
  payloadDigest: payloadOracle, manifestDigest: manifestOracle };
assert.notEqual(archiveDigest, payloadOracle);
assert.notEqual(archiveDigest, transport);
assert.deepEqual(readArchive(archive, inventory).map(x => x.path), files.map(x => x[0]));

function valid() {
  const out = {
    candidate: { sha: commit, tree, lockBlob, version: '1.2.3',
      versionOnlyGate: 'synthetic-verified-release-candidate' },
    observed: { repository: repo, repositoryId, visibility: 'public', ref, event: 'push',
      eventSha: commit, currentRefSha: commit, sourceTree: tree, lockBlob, nodePin: pin, workflow, workflowSha: commit, runId: 400, attempt: 1 },
    build: { repositoryId, checkoutSha: commit, tree, lockBlob, nodePinFile: pin, actualNode: pin,
      runner: 'github-hosted', runId: 400, attempt: 1, jobId: 401, archiveDigest,
      payloadDigest: payloadOracle, manifestDigest: manifestOracle },
    handoff: { scope: 'synthetic-same-run-vetted-transfer', runId: 400, attempt: 1, producerJobId: 401,
      sourceSha: commit, sourceTree: tree, archiveName: 'manga-static.tar', artifactId: 403,
      archiveDigest, transportDigest: transport },
    attest: { intent: 'synthetic-attest-only', ownerReview: 'synthetic-exact-subject-approved',
      repositoryId, workflow, workflowSha: commit, runId: 400, attempt: 1, jobId: 402, runner: 'github-hosted',
      artifactId: 403, subjectName: 'manga-static.tar', subjectDigest: archiveDigest, approvedSourceSha: commit,
      approvedArchiveDigest: archiveDigest, approvalEnvironment: 'offline-attestation-fixture' },
    checks: lanes.map(([workflowId, path, name], i) => ({
      repositoryId, headRepositoryId: repositoryId, workflowId, path, name, event: 'push', ref, sha: commit,
      runId: 300 + i, jobId: 310 + i, attempt: 1, currentRunId: 300 + i, currentAttempt: 1,
      jobRunId: 300 + i, jobAttempt: 1, complete: true, latest: true, conclusion: 'success',
    })),
  };
  return out;
}
assert.deepEqual(verifyFixturedTrust(design, valid(), archive, independentFiles), expected);

function fitInvalid() { return [structuredClone(design), valid(), archive]; }
const faultModel = [
  (d) => { d.buildStage.permissions['id-token'] = 'write'; },
  (d,r) => { r.observed.event = 'pull_request_target'; },
  (d,r) => { r.observed.repositoryId++; },
  (d,r) => { r.observed.eventSha = alternative; },
  (d,r) => { r.observed.currentRefSha = alternative; },
  (d,r) => { r.observed.workflowSha = alternative; },
  (d,r) => { r.build.checkoutSha = alternative; },
  (d,r) => { r.build.actualNode = '24.22.1'; },
  (d,r) => { r.checks[0].conclusion = 'failure'; },
  (d,r) => { r.checks[1].currentAttempt++; },
  (d,r) => { r.handoff.archiveDigest = transport; },
  (d,r) => { r.attest.ownerReview = 'missing'; },
  (d,r) => { r.attest.subjectDigest = transport; },
  (d,r) => { r.attest.runner = 'self-hosted'; },
];
let accepts = 0;
for (let mask = 0; mask < 2 ** faultModel.length; mask++) {
  const [d,r] = fitInvalid();
  for (const [i, fault] of faultModel.entries()) if ((mask >> i) & 1) fault(d,r);
  // Independent oracle: the sole labeled admissible complete world has every gate present.
  if (mask === 0) {
    assert.deepEqual(verifyFixturedTrust(d,r,archive,independentFiles), expected);
    accepts++;
  } else assert.throws(() => verifyFixturedTrust(d,r,archive,independentFiles), undefined, String(mask));
}
assert.equal(accepts, 1);

const targets = [
  [(d) => { d.on = { pull_request: {} }; }, /Executable/],
  [(d) => { d.sourceScope.callerInputs = true; }, /caller-selected/],
  [(d) => { d.attestationStage.permissions['packages'] = 'write'; }, /entitlements/],
  [(d) => { d.attestationStage.permissions['contents'] = 'write'; }, /entitlements/],
  [(d) => { d.attestationStage.sourceExecutionInAttester = true; }, /entitlements/],
  [(d) => { d.attestationStage.reviewedActionPin = 'v4'; }, /action pin/],
  [(d) => { d.attestationStage.registryPublication = true; }, /entitlements/],
  [(d) => { d.attestationStage.deployment = true; }, /entitlements/],
  [(d,r) => { r.candidate.sha = oldEvergreenReceipt; }, /re-label/],
  [(d,r) => { r.candidate.sha = designSource; }, /re-label/],
  [(d,r) => { r.observed.ref = 'refs/pull/1/merge'; }, /Untrusted event/],
  [(d,r) => { r.observed.workflow = '.github/workflows/ci.yml'; }, /Untrusted event/],
  [(d,r) => { r.build.lockBlob = alternative; }, /source, lock, Node/],
  [(d,r) => { r.build.tree = alternative; }, /source, lock, Node/],
  [(d,r) => { r.observed.sourceTree = alternative; }, /Untrusted event/],
  [(d,r) => { r.build.attempt++; }, /source, lock, Node/],
  [(d,r) => { r.build.runner = 'self-hosted'; }, /source, lock, Node/],
  [(d,r) => { r.observed.nodePin = '24.22.1'; }, /Untrusted event/],
  [(d,r) => { r.checks[1].headRepositoryId++; }, /exact ordinary CI/],
  [(d,r) => { r.checks[1].workflowId = r.checks[0].workflowId; }, /exact ordinary CI/],
  [(d,r) => { r.checks[1].jobAttempt++; }, /exact ordinary CI/],
  [(d,r) => { r.checks[1].jobId = r.checks[0].jobId; }, /identities collide/],
  [(d,r) => { r.checks[1].runId = r.checks[0].runId; }, /identities collide/],
  [(d,r) => { r.handoff.attempt++; }, /Wrong handoff/],
  [(d,r) => { r.handoff.transportDigest = r.handoff.archiveDigest; }, /transport digest/],
  [(d,r) => { r.attest.artifactId++; }, /stage scope/],
  [(d,r) => { r.attest.approvedSourceSha = alternative; }, /stage scope/],
  [(d,r) => { r.attest.approvedArchiveDigest = transport; }, /stage scope/],
];
for (const [makeBad,error] of targets) {
  const [d,r] = fitInvalid();
  makeBad(d,r);
  assert.throws(() => verifyFixturedTrust(d,r,archive,independentFiles), error);
}
const editEntry = (name, value) => entries.map(e => e.path === name ? { ...e, bytes: Buffer.from(value) } : e);
const archiveNegatives = [
  [writeTar(entries.slice(1)), /archive path/], // missing _headers at the root
  [writeTar([entries[0], ...entries]), /archive path/],
  [writeTar(entries.map((e,i) => i ? e : { ...e, path: '../_headers' })), /archive path/],
  [writeTar([...entries].reverse()), /unordered archive path/],
  [writeTar([...entries,{ path: 'vendor/extra.txt', bytes: ascii('extra') }]), /Extra or missing/],
  [writeTar(editEntry('src/build-info.js', 'export const BUILD_COMMIT = null;\n')), /build stamp/],
  [writeTar(editEntry('index.html', 'changed payload')), /Wrong inner archive/],
  [Buffer.alloc(256 * 1024), /oversized inner archive/],
  [archive.subarray(0, archive.length - 1), /Malformed/],
];
const linkArchive = Buffer.from(archive);
linkArchive[156] = 0x32;
archiveNegatives.push([linkArchive, /non-regular/]);
for (const [input,error] of archiveNegatives) {
  assert.throws(() => verifyFixturedTrust(design,valid(),input,independentFiles), error);
}
// A coordinated self-report about altered bytes cannot replace the vetted
// independent source/file inventory, even if every internal digest agrees.
const wrongStatic = editEntry('vendor/notice.txt', 'unexpected content in an allowed path');
const otherArchive = writeTar(wrongStatic);
const wrong = valid();
wrong.build.archiveDigest = wrong.handoff.archiveDigest = wrong.attest.subjectDigest =
  wrong.attest.approvedArchiveDigest = sha256(otherArchive);
const other = fingerprintStaticArtifact(wrongStatic, inventory);
wrong.build.payloadDigest = other.digest;
wrong.build.manifestDigest = other.manifestDigest;
assert.throws(() => verifyFixturedTrust(design,wrong,otherArchive,independentFiles), /independent static-source inventory/);

// Rebind only the source prefix in a disposable module canary. No real trust
// controls or externally callable execution paths are substituted.
const source = readFileSync(new URL(import.meta.url), 'utf8');
const testBoundary = '\n// Known safe fixture files.';
assert.equal(source.split(testBoundary).length, 2);
const partial = source.split(testBoundary)[0]
  .replace("'../../scripts/release-artifact-receipt.mjs'",
    JSON.stringify(new URL('../../scripts/release-artifact-receipt.mjs', import.meta.url).href))
  .replace("new URL('./design.fixture.json', import.meta.url)",
    'new URL(' + JSON.stringify(new URL('./design.fixture.json', import.meta.url).href) + ')');
const mutants = [
  ["observed.event === 'push'", faultModel[1]],
  ['observed.eventSha === candidate.sha', faultModel[3]],
  ['observed.currentRefSha === candidate.sha', faultModel[4]],
  ['build.checkoutSha === candidate.sha', faultModel[6]],
  ['build.actualNode === pin', faultModel[7]],
  ["ci.conclusion === 'success'", faultModel[8]],
  ['ci.currentAttempt === ci.attempt', faultModel[9]],
  ['attest.subjectDigest === inner', faultModel[12]],
  ["attest.ownerReview === 'synthetic-exact-subject-approved'", faultModel[11]],
  ["unordered(read, { contents: 'read' })", faultModel[0]],
];
const tmp = mkdtempSync(join(tmpdir(), 'manga-inert-attest-fixture-'));
try {
  for (const [index,[rule, corrupt]] of mutants.entries()) {
    const [d,r] = fitInvalid();
    corrupt(d,r);
    assert.throws(() => verifyFixturedTrust(d,r,archive,independentFiles));
    assert.equal(partial.split(rule).length, 2, rule);
    const file = join(tmp, `mutant-${index}.mjs`);
    writeFileSync(file, partial.replace(rule, 'true') + '\nexport { verifyFixturedTrust };\n', { flag: 'wx' });
    const mutated = await import(pathToFileURL(file));
    assert.deepEqual(mutated.verifyFixturedTrust(d,r,archive,independentFiles), expected);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }

console.log(JSON.stringify({ worlds: 2 ** faultModel.length, accepts, targeted: targets.length,
  archiveNegatives: archiveNegatives.length + 1, rejectedMutants: mutants.length,
  syntheticArchiveBytes: archive.length, archiveDigest, payloadOracle, manifestOracle, transport }));
