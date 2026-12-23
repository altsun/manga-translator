import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readSync, readdirSync, realpathSync, rmSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';

const revision = '96bb8170966ce3062b6455a82a6588fea373320b';
const tree = '1c120af91fcbfc6daa095250bb64a06c6afccf1c';
const version = '0.14.109';
const lockBlob = 'dbc628e5f7e653a5f4b0c7b794d5ee35d0259c19';
const pinnedNode = 'v24.22.3';
// Independent projection of the exact commit's root, hosting and src Git trees.
const tracked = Object.freeze({
  "index.html": "17b8a0330247e46f8d35375250a8921455e9c806",
  "_headers": "c3720e51809606d52229a47aadd4e2ca9acbe6dd",
  "src/automation.js": "975e08eb2a0946a0fd62bc4fb8a9e5a503db84d4",
  "src/browser-deps.js": "ddd2718060aecfe4b288458c2abd05a39b4444be",
  "src/brush-surface.js": "aa612a4da54b164f7ff69943f3861b171bbc917c",
  "src/cleanup-policy.js": "0de416570464420219988c7b8fc9409b7a6d6a51",
  "src/cleanup-review.js": "bc97727b0b161b4719ab0c864c85e8090af83102",
  "src/detected-fill.js": "8a020380a1400ba3ade6f5323bc811571e12b503",
  "src/detection-rows.js": "b9870607ba40d44d4e3eb0a810bfd622ed13e79c",
  "src/detector.js": "823ab70773ca8e7591aef22178ea58052e3eda0f",
  "src/flat-brush-policy.js": "20e24d48baa2edc406a8a078b93efa1464311f40",
  "src/flat-brush.js": "109effaf3b8b69967ff9329b0b81bb8afa9ee242",
  "src/flat-paper.js": "106243499a2a0eaeaaa367113df650a76e3fc8b5",
  "src/font-coverage.js": "701f1dc37ad13b4a3b2c25825edeeb596dae7a39",
  "src/font-match-browser.js": "9c41713cecf633a35e628feb159d10611a9a6127",
  "src/font-match.js": "c68461e9ddab432f1fb66860f47494da329f1f05",
  "src/gemini-batch.js": "e67354286673435b7b49de09f380904cd9f89b88",
  "src/gemini-hearts.js": "1c729a019ffa03ef7bfe60d0dba41a837c105ab7",
  "src/gemini.js": "6b9b3f034b5a9a51083ac4f3d5b39756a5ee1d8d",
  "src/image-display.js": "93308b8481aa1e7507fce61387c9bab5259698bd",
  "src/image-fetch.js": "fc49bf071bf86adb091cfcc9f77faba966ed7161",
  "src/ink-mask.js": "e3fe74e71459afbc482b6e79263fe0aa0294d3be",
  "src/inpaint-texture.js": "3b7dc4a315d4e22205acb4de7164475780432eec",
  "src/inpaint.js": "647560e7d069efd4e45f9fae1cd3d72a9dd59e76",
  "src/main.js": "992f68821deb4678da67ffed5a627e7e5c332eee",
  "src/manual-address.js": "bd79da752a52c39af7fec058f4ab337d08d9da9a",
  "src/nested-labels.js": "42cab1e5506262c1aa82ecbe821733ace816e81c",
  "src/ocr.js": "33ee43f0461ffdce99fefcb791e09c0610ef7e45",
  "src/page-policy.js": "05dfc7c917f170560d9d707462fde023cef758f4",
  "src/paper-ghost.js": "65ae61f7e3b89b516a59587c085508c9993146d5",
  "src/preview-downsample.js": "3bf4ac17db741f5dfa84cd25930d7395e01f2d87",
  "src/project-open.js": "537752c40d248fa8de8535c08311e7d8eb30da57",
  "src/project.js": "169bfed30570e8b0052bff4b91dad3af9336928b",
  "src/reader-feedback.js": "4ef13889172dfab780aabbe1fe6d4e69f5b9ba42",
  "src/reconstruct-cleanup.js": "2b4e9fe6ebb0e8f473d75dd58ae7e2534ca6fa0e",
  "src/regions.js": "d9230abc1c90041673bfa81edbb0b0a7543991a5",
  "src/render.js": "cc3c10a9685d85f924a766689b0970af291a8296",
  "src/source-style.js": "622c43556a75e2d26c4b6ffadf0883d24fe4cd7b",
  "src/speaker-suggestions.js": "864f604e3217061f4b0a48f3631511c25b55dc99",
  "src/style.css": "3ce2693a9233b368e5d69f3b0bf1f6c4f68b4c8d",
  "src/table-title-layout.js": "48bbc3ed94912c04a9c2e4e2a3f43356ab778ded",
  "src/text-case.js": "fef632c580149e6e9da1e4741c1da876aacb016e",
  "src/transfer-client.js": "3c8d9570a91eeec93c8dd89132f368b554df77de",
  "src/transfer-import.js": "ef0474db4949753247b3a4850c550f3b309b740f",
  "src/translate.js": "ab173d5463fcd01c68cc9bc6ecbb0dfad05eb0c9",
  "src/translation-profile.js": "0bab4a438818f64cbdc24725adcc618d24900f03",
  "src/translation-text.js": "48d4530e8fe6f9dcbccbf563e7c3d1dd5f383d7a",
  "src/typography-policy.js": "08cc08dd18563f61b006561a1c842747f17a6a12",
  "src/util.js": "6d3ecc0987b37129b9843c03d098c34c57bf0347",
  "src/version.js": "5a14c2193ab8799a8d1aabe99c17c2e8f7a6bb67",
  "src/workspace-model.js": "e81df8e57d69e000cc3f8768df38f595476d8c5e",
  "src/workspace.js": "0d9cd58a2da92449ca08e85a67129623ab3090ea"
});
// Reviewed exact package/source bindings. Additional vendor files are not admitted.
const vendor = Object.freeze({
  'vendor/jszip-3.10.2-jszip.min.js': 'jszip/dist/jszip.min.js',
  'vendor/jszip-3.10.2-LICENSE.txt': 'jszip/LICENSE.markdown',
  'vendor/tesseract.js-7.0.0-tesseract.min.js': 'tesseract.js/dist/tesseract.min.js',
  'vendor/tesseract.js-7.0.0-worker.min.js': 'tesseract.js/dist/worker.min.js',
  'vendor/tesseract.js-7.0.0-LICENSE.txt': 'tesseract.js/LICENSE.md',
  'vendor/tesseract.js-7.0.0-tesseract.min.js.LICENSE.txt': 'tesseract.js/dist/tesseract.min.js.LICENSE.txt',
  'vendor/tesseract.js-7.0.0-worker.min.js.LICENSE.txt': 'tesseract.js/dist/worker.min.js.LICENSE.txt',
});
const maxFile = 8 * 1024 * 1024, maxTotal = 32 * 1024 * 1024;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const blobId = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const fmtStamp = sha => Buffer.from(`export const BUILD_COMMIT = "${sha}";\n`);
const fmtVersion = value => Buffer.from(`export const APP_VERSION = "${value}";\n`);
const allowPath = name => name === 'index.html' || name === '_headers' ||
  /^(?:src|vendor)\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}$/u.test(name) && !/[.\x00-\x20]$/u.test(name);
function require(ok, message) { if (!ok) throw new Error(message); }

function dir(path) {
  require(lstatSync(path).isDirectory(), 'Expected an actual directory (not a link)');
  return path;
}
function file(path, limit = maxFile) {
  const prior = lstatSync(path, { bigint: true });
  require(prior.isFile() && prior.nlink === 1n && prior.size <= BigInt(limit), 'Invalid, aliased or oversized file');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const same = s => s.isFile() && s.nlink === 1n && s.size === prior.size && s.ino === prior.ino &&
      s.dev === prior.dev && s.mtimeNs === prior.mtimeNs && s.ctimeNs === prior.ctimeNs;
    require(same(fstatSync(fd, { bigint: true })), 'File changed before reading');
    const bytes = Buffer.alloc(Number(prior.size) + 1);
    let read = 0;
    while (read < bytes.length) {
      const amount = readSync(fd, bytes, read, bytes.length - read);
      if (!amount) break;
      read += amount;
    }
    require(read === Number(prior.size) && same(fstatSync(fd, { bigint: true })) &&
      same(lstatSync(path, { bigint: true })), 'File changed during reading');
    return bytes.subarray(0, read);
  } finally { closeSync(fd); }
}

function exactNames(actual, expected) {
  require(actual.length === expected.length &&
    new Set(actual.map(name => name.toLowerCase())).size === actual.length &&
    actual.every(name => expected.includes(name)), 'Missing, extra, or duplicate artifact path');
}
function fingerprints(entries, expected) {
  require(Array.isArray(entries) && entries.length > 0 && entries.length <= 128 &&
    entries.every(([name, bytes]) => allowPath(name) && Buffer.isBuffer(bytes)), 'Invalid artifact entries');
  exactNames(entries.map(([name]) => name), expected);
  const sorted = [...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const payload = createHash('sha256').update('manga-static-artifact-payload-v1\n');
  let total = 0;
  const rows = sorted.map(([path, bytes]) => {
    total += bytes.length;
    require(bytes.length <= maxFile && total <= maxTotal, 'Artifact exceeds byte limits');
    payload.update(`${path.length}:${path}:${bytes.length}:`, 'ascii').update(bytes);
    return [path, bytes.length, sha256(bytes)];
  });
  return { fileCount: rows.length, byteCount: total, digest: payload.digest('hex'),
    manifestDigest: sha256('manga-static-artifact-manifest-v1\n' + JSON.stringify(rows) + '\n'), rows };
}

function validateStage(root, profile, capture = null) {
  const stage = dir(join(root, '.hosting-dist'));
  const names = [...Object.keys(profile.tracked), 'src/build-info.js', ...Object.keys(profile.vendor)];
  exactNames(readdirSync(stage), ['index.html', '_headers', 'src', 'vendor']);
  for (const folder of ['src', 'vendor']) {
    exactNames(readdirSync(dir(join(stage, folder))),
      names.filter(name => name.startsWith(folder + '/')).map(name => name.slice(folder.length + 1)));
  }
  const entries = [];
  let total = 0;
  for (const name of names) {
    const bytes = file(join(stage, name), Math.min(maxFile, maxTotal - total));
    total += bytes.length;
    entries.push([name, bytes]);
    if (Object.hasOwn(profile.tracked, name)) {
      require(blobId(bytes) === profile.tracked[name], 'Staged source byte mismatch: ' + name);
    } else if (name === 'src/build-info.js') {
      require(bytes.equals(fmtStamp(profile.revision)), 'Stale, missing, shortened or malformed build stamp');
    } else {
      const parts = profile.vendor[name].split('/');
      const pkg = dir(join(dir(join(root, 'node_modules')), parts.shift()));
      const source = parts.length === 2 ? dir(join(pkg, parts.shift())) : pkg;
      require(bytes.equals(file(join(source, parts[0]))), 'Vendor differs from installed locked input: ' + name);
    }
    if (name === 'src/version.js') require(bytes.equals(fmtVersion(profile.version)), 'Wrong staged version');
  }
  const result = fingerprints(entries, names);
  if (capture !== null) capture.push(...entries);
  return result;
}

function pair(a, b, capture = null, verifyCheckout = null) {
  const roots = [a, b].map(path => realpathSync.native(dir(resolve(path))));
  require(roots[0] !== roots[1], 'Two separate stage roots are required');
  const profile = { tracked, vendor, revision, version };
  const results = roots.map((root, index) => {
    if (verifyCheckout) verifyCheckout(root);
    require(blobId(file(join(root, 'package-lock.json'))) === lockBlob, 'Wrong package-lock.json bytes');
    for (const [name, expected] of [['jszip', '3.10.2'], ['tesseract.js', '7.0.0']]) {
      const manifest = JSON.parse(file(join(dir(join(dir(join(root, 'node_modules')), name)), 'package.json')).toString('utf8'));
      require(manifest.name === name && manifest.version === expected, 'Wrong installed vendor package version');
    }
    const result = validateStage(root, profile, index === 0 ? capture : null);
    if (verifyCheckout) verifyCheckout(root);
    return result;
  });
  require(JSON.stringify(results[0]) === JSON.stringify(results[1]), 'Static stage payloads or manifests diverged');
  return { result: 'same-host-stages-validated', requestedRevision: revision, expectedSourceTree: tree, version,
    lockBlob, toolchain: { node: process.version, pinnedNode, matchesNodePin: process.version === pinnedNode,
      platform: process.platform, arch: process.arch }, ...results[0] };
}

// The real packing entry requires two authenticated local Git source
// checkouts. Reads only; detached commit checks do not contact GitHub.
function withGitChecks(run) {
  const temp = mkdtempSync(join(tmpdir(), 'manga-109-git-'));
  try {
    const config = join(temp, 'empty.gitconfig');
    writeFileSync(config, '', { flag: 'wx', mode: 0o600 });
    const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/iu.test(name)));
    const env = { ...clean, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1',
      GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
    const verify = root => {
      const git = (...args) => execFileSync('git', ['--no-replace-objects', '--no-optional-locks',
        '-c', 'core.fsmonitor=false', '-C', root, ...args], {
        encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024, env, stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      require(realpathSync.native(git('rev-parse', '--show-toplevel')) === root &&
        git('rev-parse', 'HEAD^{commit}') === revision && git('rev-parse', 'HEAD^{tree}') === tree &&
        !git('status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none'),
      'Expected the exact clean .109 checkout and Git tree');
      const info = lstatSync(config, { bigint: true });
      require(info.isFile() && info.size === 0n, 'Git isolation configuration changed');
    };
    return run(verify);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// Restricted deterministic USTAR: sorted regular files, zero uid/gid/time,
// fixed modes, no extension headers and exactly two final zero blocks.
function ustar(entries) {
  const block = 512, chunks = [];
  const octal = (value, width) => value.toString(8).padStart(width - 1, '0') + '\0';
  for (const [path, bytes] of [...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    require(allowPath(path) && path.length <= 99, 'Unsupported USTAR member path');
    const header = Buffer.alloc(block);
    const put = (text, start) => header.write(text, start, 'ascii');
    put(path, 0); put(octal(0o644, 8), 100); put(octal(0, 8), 108); put(octal(0, 8), 116);
    put(octal(bytes.length, 12), 124); put(octal(0, 12), 136);
    header.fill(0x20, 148, 156); put('0', 156); put('ustar\x0000', 257);
    put(header.reduce((a,b) => a + b, 0).toString(8).padStart(6,'0') + '\0 ', 148);
    chunks.push(header, bytes, Buffer.alloc((block - bytes.length % block) % block));
  }
  return Buffer.concat([...chunks, Buffer.alloc(2 * block)]);
}

function writeBundle(output, entries, measured, mode, cloneRoots = []) {
  const parent = realpathSync.native(dir(dirname(resolve(output))));
  const name = basename(resolve(output));
  const target = join(parent, name);
  for (const clone of cloneRoots) {
    const inside = relative(realpathSync.native(dir(resolve(clone))), target);
    require(inside === '..' || inside.startsWith('..' + sep) || isAbsolute(inside),
      'Artifact output must be outside the input checkouts');
  }
  const archive = ustar(entries), archiveDigest = sha256(archive);
  const manifest = {
    format: 'manga-109-deterministic-ustar-offline-v1',
    mode, sourceSha: mode === 'actual-local-stage' ? revision : null,
    sourceTree: mode === 'actual-local-stage' ? tree : null,
    sourceLockBlob: mode === 'actual-local-stage' ? lockBlob : null,
    appVersion: mode === 'actual-local-stage' ? version : null,
    packerNode: process.version, sourceNodePin: pinnedNode,
    builderRuntimeProvenByThisBundle: false,
    archiveFile: 'manga-static.tar', archiveBytes: archive.length, archiveDigest,
    payloadDigest: measured.digest, manifestDigest: measured.manifestDigest,
    fileCount: measured.fileCount, byteCount: measured.byteCount, files: measured.rows,
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  mkdirSync(target, { mode: 0o700 }); // refuse any pre-existing destination
  try {
    writeFileSync(join(target, 'manga-static.tar'), archive, { flag: 'wx', mode: 0o600 });
    writeFileSync(join(target, 'manifest.json'), manifestBytes, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    // Leave any incomplete output clearly unusable; never recursively remove
    // caller paths. Consumers require both exact digests and all rows.
    try { rmdirSync(target); } catch { /* a partial output remains for inspection */ }
    throw error;
  }
  return { ...manifest, files: undefined, manifestFileSha256: sha256(manifestBytes) };
}

function pack(a, b, output, payload, manifest) {
  require(/^[a-f0-9]{64}$/u.test(payload) && /^[a-f0-9]{64}$/u.test(manifest),
    'An independently recorded payload and file-manifest SHA-256 are required');
  const capture = [];
  const pairResult = withGitChecks(verify => pair(a, b, capture, verify));
  require(pairResult.digest === payload && pairResult.manifestDigest === manifest,
    'Validated stage bytes differ from the previously recorded independent digests');
  const result = writeBundle(output, capture, pairResult, 'actual-local-stage', [a,b]);
  return { result: 'local-archive-created-not-attested', ...result };
}

function selfTest(output) {
  const root = mkdtempSync(join(tmpdir(), 'manga-stage-receipt-'));
  try {
    const revision = '1'.repeat(40), version = '1.2.3';
    const txt = new Map([
      ['index.html', Buffer.from('<!doctype html><title>Fixture</title>\n')],
      ['_headers', Buffer.from('/*\n  X-Content-Type-Options: nosniff\n')],
      ['src/version.js', fmtVersion(version)], ['src/build-info.js', fmtStamp(revision)],
      ['vendor/demo.js', Buffer.from('console.log("fixture");\n')],
    ]);
    const profile = { revision, version, tracked: Object.fromEntries([...txt]
      .filter(([p]) => ['index.html', '_headers', 'src/version.js'].includes(p)).map(([p,b]) => [p, blobId(b)])),
      vendor: { 'vendor/demo.js': 'demo/dist/demo.js' } };
    const make = name => {
      const build = join(root, name), stage = join(build, '.hosting-dist');
      for (const folder of ['src', 'vendor']) mkdirSync(join(stage, folder), { recursive: true });
      const input = join(build, 'node_modules', 'demo', 'dist');
      mkdirSync(input, { recursive: true });
      for (const [path, bytes] of txt) writeFileSync(join(stage, path), bytes, { flag: 'wx' });
      writeFileSync(join(input, 'demo.js'), txt.get('vendor/demo.js'), { flag: 'wx' });
      return build;
    };
    const a = make('a'), b = make('b'), stage = join(b, '.hosting-dist');
    const receipt = validateStage(a, profile);
    assert.deepEqual(validateStage(b, profile), receipt);
    const paths = [...txt.keys()];
    assert.deepEqual(fingerprints([...txt].reverse(), paths), receipt);
    // Independent explicit order and framing; neither manifest reads stage data.
    const ordered = ['_headers','index.html','src/build-info.js','src/version.js','vendor/demo.js'];
    const chunks = [Buffer.from('manga-static-artifact-payload-v1\n')];
    const rows = [];
    for (const p of ordered) {
      const x = txt.get(p);
      chunks.push(Buffer.from(p.length + ':' + p + ':' + x.length + ':'), x);
      rows.push([p, x.length, sha256(x)]);
    }
    assert.equal(receipt.digest, sha256(Buffer.concat(chunks)));
    assert.equal(receipt.manifestDigest,
      sha256(Buffer.from('manga-static-artifact-manifest-v1\n' + JSON.stringify(rows) + '\n')));
    // Golden interop witness from the authored #65 synthetic receipt.
    const interop = [
      ['index.html', Buffer.from('<!doctype html><title>fixture</title>\n')],
      ['_headers', Buffer.from('/*\n  X-Content-Type-Options: nosniff\n')],
      ['src/demo.js', Buffer.from('export const demo = 1;\n')],
    ];
    const golden = fingerprints(interop, interop.map(([p]) => p));
    assert.equal(golden.digest, '4f8275b06d70fd1c8975d49c03b15747cd947540c878b2baaab499bcdfb7bf4a');
    assert.equal(golden.manifestDigest, '079754eb7960221fcedfc8386eff212163288d819d926d57dc7accf55b8d6576');
    const invalid = (path, data, error) => {
      const target = join(stage, path), old = txt.get(path);
      if (data === null) rmSync(target); else writeFileSync(target, data);
      assert.throws(() => validateStage(b, profile), error);
      if (old) writeFileSync(target, old); else rmSync(target);
    };
    invalid('index.html', 'changed', /byte mismatch/);
    invalid('_headers', null, /artifact path/);
    invalid('src/build-info.js', fmtStamp('9'.repeat(40)), /build stamp/);
    invalid('src/build-info.js', 'export const BUILD_COMMIT = null;\n', /build stamp/);
    invalid('vendor/demo.js', 'different installed payload', /Vendor differs/);
    invalid('src/extra.js', 'extra', /artifact path/);
    invalid('src/version.js', Buffer.alloc(maxFile + 1), /oversized file/);
    assert.throws(() => fingerprints([...txt].map((e,i) => i === 1 ? [...txt][0] : e), paths), /duplicate/);
    assert.throws(() => fingerprints([['../_headers', txt.get('_headers')], ...[...txt].slice(1)], paths), /Invalid/);
    const big = Buffer.alloc(maxFile);
    assert.throws(() => fingerprints([...txt].map(([p]) => [p,big]), paths), /byte limits/);
    let physicalSymlink = 'not-run-Windows-privilege';
    if (process.platform !== 'win32') {
      rmSync(join(stage, '_headers'));
      symlinkSync('index.html', join(stage, '_headers'));
      assert.throws(() => validateStage(b, profile), /Invalid, aliased/);
      rmSync(join(stage, '_headers'));
      writeFileSync(join(stage, '_headers'), txt.get('_headers'));
      physicalSymlink = 'rejected';
    }
    assert.deepEqual(validateStage(b, profile), receipt);
    const one = ustar([...txt]), two = ustar([...txt].reverse());
    assert.deepEqual(one, two);
    assert.notEqual(sha256(one), receipt.digest);
    assert.throws(() => writeBundle(join(a, 'forbidden-output'), [...txt], receipt, 'synthetic-fixture', [a,b]),
      /outside the input checkouts/);
    const outputReceipt = output ? writeBundle(output, [...txt], receipt, 'synthetic-fixture') : undefined;
    if (output) assert.throws(() => writeBundle(output, [...txt], receipt, 'synthetic-fixture'), { code: 'EEXIST' });
    return { result: 'synthetic-replay-controls-passed', syntheticStages: 2,
      negativeControls: 11, physicalSymlink, interop: { payload: golden.digest, manifest: golden.manifestDigest },
      outputReceipt };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

try {
  const args = process.argv.slice(2);
  if (args[0] === '--self-test' && args.length <= 2) console.log(JSON.stringify(selfTest(args[1])));
  else if (args[0] === '--pack' && args.length === 6) console.log(JSON.stringify(pack(...args.slice(1))));
  else throw new Error('Usage: node pack-109.mjs --self-test [NEW_FIXTURE_DIR] | --pack CLONE_A CLONE_B NEW_OUTPUT_DIR EXPECTED_PAYLOAD_SHA256 EXPECTED_FILE_MANIFEST_SHA256');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
