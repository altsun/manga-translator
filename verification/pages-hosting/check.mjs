globalThis.uiTextIn = uiTextIn;
globalThis.uiTextCanonical = uiTextCanonical;
globalThis.uiTemplate = uiTemplate;
globalThis.uiTemplateCanonical = uiTemplateCanonical;
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDirectEntry, sameRepositoryRoot, stage } from '../../scripts/prepare-pages.mjs';
import { checkObserver, traceFixtureGit } from './git-diagnostic.mjs';
import { uiTextIn, uiTemplate, uiTextCanonical, uiTemplateCanonical } from '../../src/ui-locale.js';

const names = ['extra.js', 'theme.css', '.env', 'KEY.JS', 'archive.zip', 'draft.md'];
const publicNames = new Set(['extra.js', 'theme.css']);
const headers = '/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n';
const root = mkdtempSync(join(tmpdir(), 'pages-model-'));

function vendorFixture(root) {
  for (const [name, version, license, dist] of [
    ['jszip', '3.10.2', 'LICENSE.markdown', ['jszip.min.js']],
    ['tesseract.js', '7.0.0', 'LICENSE.md', ['tesseract.min.js', 'worker.min.js']],
  ]) {
    const dir = join(root, 'node_modules', name);
    mkdirSync(join(dir, 'dist'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version }));
    writeFileSync(join(dir, license), 'license fixture');
    for (const file of dist) writeFileSync(join(dir, 'dist', file), file);
    writeFileSync(join(dir, 'dist', 'oversized-model.onnx'), 'not public');
  }
  writeFileSync(join(root, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js.LICENSE.txt'), 'worker notice fixture');
}

const stagedVendors = [
  'jszip-3.10.2-LICENSE.txt',
  'jszip-3.10.2-jszip.min.js',
  'tesseract.js-7.0.0-LICENSE.txt',
  'tesseract.js-7.0.0-tesseract.min.js',
  'tesseract.js-7.0.0-worker.min.js',
  'tesseract.js-7.0.0-worker.min.js.LICENSE.txt',
];

function fixture() {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, 'hosting'));
  writeFileSync(join(root, 'hosting', '_headers'), headers);
  writeFileSync(join(root, 'index.html'), '<p>fixture</p>');
  writeFileSync(join(root, 'src', 'main.js'), '// entry');
  vendorFixture(root);
  writeFileSync(join(root, '.env'), 'synthetic-private');
}

try {
  for (let mask = 0; mask < 2 ** names.length; mask++) {
    fixture();
    const chosen = names.filter((_, i) => Boolean(mask & (1 << i)));
    for (const name of chosen) writeFileSync(join(root, 'src', name), name);
    stage(root);
    const out = join(root, '.hosting-dist');
    assert.deepEqual(readdirSync(out).sort(), ['_headers', 'index.html', 'src', 'vendor']);
    assert.deepEqual(readdirSync(join(out, 'src')).sort(),
      ['main.js', ...chosen.filter(name => publicNames.has(name))].sort());
    assert.equal(readFileSync(join(out, '_headers'), 'utf8'), headers);
    assert.deepEqual(readdirSync(join(out, 'vendor')).sort(), stagedVendors);
  }
  // Exact standalone names are never hosted, even if generated under the tree.
  // Keep the app entry as a reachable positive control; a staged diagnostic
  // injected into the synthetic output must be rejected by the independent
  // expected public root set.
  const diagnosticFixture = join(root, 'verification', 'offline-page-check');
  const diagnosticArtifacts = ['manga-origins-local-check.html', 'synthetic-known-safe.mtproj',
    'synthetic-native-export-source.json'];
  const staged = join(root, '.hosting-dist');
  const publicRoot = () => assert.deepEqual(readdirSync(staged).sort(),
    ['_headers', 'index.html', 'src', 'vendor']);
  for (let mask = 0; mask < 2 ** diagnosticArtifacts.length; mask++) {
    fixture();
    mkdirSync(diagnosticFixture, { recursive: true });
    for (const [i, artifact] of diagnosticArtifacts.entries()) {
      if (mask & (1 << i)) writeFileSync(join(diagnosticFixture, artifact), 'synthetic-only');
    }
    // Preserve the normal app assets expected by the refresh witness below.
    for (const name of publicNames) writeFileSync(join(root, 'src', name), name);
    stage(root);
    publicRoot();
    assert.equal(readFileSync(join(staged, 'src', 'main.js'), 'utf8'), '// entry');
  }
  for (const artifact of diagnosticArtifacts) {
    const leaked = join(staged, artifact);
    writeFileSync(leaked, 'synthetic negative control');
    assert.throws(publicRoot, { code: 'ERR_ASSERTION' });
    rmSync(leaked);
  }
  console.log('Eight standalone staging states and three artifact-leak controls passed.');
  // Rebuilding replaces an old deployment atomically and removes stale assets.
  const out = join(root, '.hosting-dist');
  writeFileSync(join(root, 'src', 'main.js'), '// refreshed entry');
  writeFileSync(join(out, 'src', 'main.js'), '// stale entry');
  writeFileSync(join(out, 'src', 'removed.js'), '// stale asset');
  stage(root);
  assert.equal(readFileSync(join(out, 'src', 'main.js'), 'utf8'), '// refreshed entry');
  assert.equal(existsSync(join(out, 'src', 'removed.js')), false);
  assert.deepEqual(readdirSync(join(out, 'src')).sort(),
    ['extra.js', 'main.js', 'theme.css']);
  assert.deepEqual(readdirSync(root).filter(name => name.startsWith('.hosting-dist')), ['.hosting-dist']);
  fixture();
  writeFileSync(join(root, '.hosting-dist'), 'not a directory');
  assert.throws(() => stage(root), /real directory/);
  fixture();
  mkdirSync(join(root, '.outside-stage'));
  writeFileSync(join(root, '.outside-stage', 'keep.txt'), 'keep');
  symlinkSync(join(root, '.outside-stage'), join(root, '.hosting-dist'),
    process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => stage(root), /real directory/);
  assert.equal(readFileSync(join(root, '.outside-stage', 'keep.txt'), 'utf8'), 'keep');
  fixture();
  if (process.platform === 'win32') mkdirSync(join(root, 'src', 'alias.js'));
  else symlinkSync(join(root, '.env'), join(root, 'src', 'alias.js'));
  assert.throws(() => stage(root), /Non-regular public asset/);
  // A failed rebuild cannot damage the last published asset set.
  fixture();
  const vendorPath = join(root, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js');
  stage(root);
  rmSync(vendorPath);
  assert.throws(() => stage(root), /worker\.min\.js/);
  assert.deepEqual(readdirSync(join(out, 'vendor')).sort(), stagedVendors);
  fixture();
  writeFileSync(join(root, 'node_modules', 'jszip', 'package.json'), '{"name":"jszip","version":"3.9.0"}');
  assert.throws(() => stage(root), /Mismatched browser dependency/);
  fixture();
  rmSync(join(root, 'src', 'main.js'));
  assert.throws(() => stage(root), /No application entry module/);
  assert.equal(
    readFileSync(new URL('../../hosting/_headers', import.meta.url), 'utf8').replace(/\r\n/g, '\n'),
    headers,
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log('64 file-set states, atomic refresh and seven negative controls passed; COOP/COEP verified.');

const identities = new Map([
  ['direct', '/actual/prepare-pages.mjs'],
  ['alias', '/actual/prepare-pages.mjs'],
  ['importer', '/actual/driver.mjs'],
  ['importer-alias', '/actual/driver.mjs'],
]);
const entries = [...identities.keys(), 'missing', undefined];
let identityStates = 0;
for (const modulePath of ['direct', 'alias']) {
  for (const entry of entries) {
    const expected = entry === 'direct' || entry === 'alias';
    const actual = isDirectEntry(entry, modulePath, name => {
      if (!identities.has(name)) throw new Error('Unresolvable');
      return identities.get(name);
    });
    assert.equal(actual, expected, `${entry} / ${modulePath}`);
    identityStates++;
  }
}

const cli = mkdtempSync(join(tmpdir(), 'pages-cli-'));
try {
  const real = join(cli, 'checkout');
  const alias = join(cli, 'alias');
  mkdirSync(join(real, 'scripts'), { recursive: true });
  mkdirSync(join(real, 'src'));
  mkdirSync(join(real, 'hosting'));
  writeFileSync(join(real, 'index.html'), '<p>CLI fixture</p>');
  writeFileSync(join(real, 'src', 'main.js'), '// CLI entry');
  writeFileSync(join(real, 'hosting', '_headers'), headers);
  symlinkSync(real, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const script = join(real, 'scripts', 'prepare-pages.mjs');
  const aliasScript = join(alias, 'scripts', 'prepare-pages.mjs');
  const output = join(real, '.hosting-dist');
  const source = readFileSync(new URL('../../scripts/prepare-pages.mjs', import.meta.url), 'utf8');
  writeFileSync(script, source);
  writeFileSync(join(real, 'scripts', 'git-isolation.mjs'),
    readFileSync(new URL('../../scripts/git-isolation.mjs', import.meta.url), 'utf8'));
  writeFileSync(join(real, 'scripts', 'vendor-assets.mjs'),
    readFileSync(new URL('../../scripts/vendor-assets.mjs', import.meta.url), 'utf8'));
  writeFileSync(join(real, 'src', 'browser-deps.js'),
    readFileSync(new URL('../../src/browser-deps.js', import.meta.url), 'utf8'));
  writeFileSync(join(real, 'src', 'ui-locale.js'),
    readFileSync(new URL('../../src/ui-locale.js', import.meta.url), 'utf8'));
  writeFileSync(join(real, 'package.json'), '{"type":"module"}');
  vendorFixture(real);


  const run = (args) => {
    const child = spawnSync(process.execPath, args, { cwd: cli, encoding: 'utf8', timeout: 10_000 });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
  };
  const assertStaged = () => {
    assert.deepEqual(readdirSync(output).sort(), ['_headers', 'index.html', 'src', 'vendor']);
    assert.equal(readFileSync(join(output, 'index.html'), 'utf8'), '<p>CLI fixture</p>');
    assert.equal(readFileSync(join(output, '_headers'), 'utf8'), headers);
    assert.equal(readFileSync(join(output, 'src', 'main.js'), 'utf8'), '// CLI entry');
  };
  for (const entry of [script, aliasScript]) {
    run([entry]);
    assertStaged();
    rmSync(output, { recursive: true });
  }
  run([script]);
  writeFileSync(join(real, 'index.html'), '<p>CLI refresh</p>');
  writeFileSync(join(output, 'stale.txt'), 'stale');
  run([aliasScript]);
  assert.equal(readFileSync(join(output, 'index.html'), 'utf8'), '<p>CLI refresh</p>');
  assert.equal(existsSync(join(output, 'stale.txt')), false);
  rmSync(output, { recursive: true });
  const importCode = `import ${JSON.stringify(pathToFileURL(aliasScript).href)};`;
  const importer = join(real, 'driver.mjs');
  writeFileSync(importer, importCode);
  run([join(alias, 'driver.mjs')]);
  assert.equal(existsSync(output), false);
  run(['--input-type=module', '-e', importCode, 'not-a-file']);
  assert.equal(existsSync(output), false);

  // Negative control: the old lexical guard exits zero without staging.
  const guard = 'if (isDirectEntry(process.argv[1], fileURLToPath(import.meta.url))) {';
  assert.ok(source.includes(guard), 'Mutation must replace the current guard');
  writeFileSync(script, source.replace(guard,
    'if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {'));
  run([aliasScript]);
  assert.throws(assertStaged, { code: 'ENOENT' });
} finally {
  rmSync(cli, { recursive: true, force: true });
}
console.log(`${identityStates} entry-identity states, five CLI cases and one guard mutation passed.`);

// Route all five required fallback witnesses independently. The single full
// evidence set is the positive: canonical path, two directory types, matching
// positive device numbers and matching positive inode numbers.
const rootSpelling = 'C:\\fixture\\Case';
const gitSpelling = 'C:/fixture/case';
let rootIdentityStates = 0;
for (let bits = 0; bits < 32; bits++) {
  const [nativeSame, rootDir, gitDir, deviceSame, inodeSame] =
    Array.from({ length: 5 }, (_, i) => Boolean(bits & (1 << i)));
  assert.equal(sameRepositoryRoot(rootSpelling, gitSpelling, {
    platform: 'win32', canonical: path => path,
    native: path => path === rootSpelling || nativeSame ? rootSpelling : 'C:\\different',
    stat(path, options) {
      assert.deepEqual(options, { bigint: true });
      const first = path === rootSpelling;
      return { isDirectory: () => first ? rootDir : gitDir,
        dev: first || deviceSame ? 3n : 5n, ino: first || inodeSame ? 7n : 11n };
    },
  }), bits === 31, 'native root evidence set ' + bits);
  rootIdentityStates++;
}
const rootEvidence = {
  platform: 'win32',
  canonical: path => path,
  native: () => rootSpelling,
  stat: () => ({ isDirectory: () => true, dev: 13n, ino: 17n }),
};
for (const [index, value] of [
  ['dev', 0n], ['ino', 0n], ['ino', undefined], ['dev', undefined],
  ['dev', 13], ['ino', 17], ['dev', -1n], ['ino', -1n],
]) {
  const unsupported = { ...rootEvidence.stat(), [index]: value };
  assert.equal(sameRepositoryRoot(rootSpelling, gitSpelling, { ...rootEvidence,
    stat: () => unsupported }), false);
}
const inaccessible = () => { throw new Error('synthetic access failure'); };
assert.equal(sameRepositoryRoot(rootSpelling, gitSpelling, { ...rootEvidence, stat: inaccessible }), false);
assert.equal(sameRepositoryRoot(rootSpelling, gitSpelling, { ...rootEvidence, native: inaccessible }), false);
assert.equal(sameRepositoryRoot(rootSpelling, gitSpelling, { ...rootEvidence, native: () => undefined }), false);
assert.equal(sameRepositoryRoot(rootSpelling, gitSpelling, { ...rootEvidence, canonical: inaccessible }), true);
assert.equal(sameRepositoryRoot(rootSpelling, gitSpelling, { ...rootEvidence,
  canonical: () => rootSpelling, native: inaccessible, stat: inaccessible }), true);
assert.equal(sameRepositoryRoot('/fixture/Case', '/fixture/case', { ...rootEvidence, platform: 'linux' }), false);
for (const text of ['C:fixture', '\\fixture', 'fixture', '\\\\.\\C:\\fixture', 'C:/fixture/\0']) {
  assert.equal(sameRepositoryRoot(rootSpelling, text, rootEvidence), false, text);
}
console.log(rootIdentityStates + ' bounded root-identity states and 19 refusal/recovery controls passed.');

// Known-answer build provenance. The independent expected IDs come from Git's
// stored commit objects, not from the metadata file or staging implementation.
const revisionFixture = mkdtempSync(join(tmpdir(), 'pages-revision-'));
const revisions = join(revisionFixture, 'repo');
try {
  mkdirSync(revisions);
  const knownEmptyConfig = join(revisionFixture, 'independent empty gitconfig');
  writeFileSync(knownEmptyConfig, '', { flag: 'wx' });
  const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^git_/iu.test(key)));
  Object.assign(gitEnv, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: knownEmptyConfig });
  const runGit = (...args) => {
    const result = spawnSync('git', ['-C', revisions, '-c', 'user.name=Build Fixture',
      '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false',
      '-c', 'core.hooksPath=.git/fixture-no-hooks', ...args], { env: gitEnv, encoding: 'utf8', timeout: 10_000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const readId = () => readFileSync(join(revisions, '.hosting-dist', 'src', 'build-info.js'), 'utf8');
  const editorSource = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
  const wireStart = editorSource.indexOf('function wire() {');
  const menuStart = editorSource.indexOf('  if (els.appVersion)', wireStart);
  const menuEnd = editorSource.indexOf('  refreshHistoryLabels();', menuStart);
  assert.ok(wireStart >= 0 && menuStart > wireStart && menuEnd > menuStart,
    'Missing menu setup in editor');
  const renderLabels = new Function('els', 'APP_VERSION', 'BUILD_COMMIT',
    editorSource.slice(menuStart, menuEnd));
  const renderedLabel = (build) => {
    const els = { appVersion: {}, menuVersion: {} };
    renderLabels(els, '1.2.3', build);
    assert.equal(els.appVersion.textContent, 'v1.2.3');
    return els.menuVersion.textContent;
  };
  const assertId = (id) => {
    assert.equal(readId(), 'export const BUILD_COMMIT = ' + JSON.stringify(id) + ';\n');
    const revision = JSON.parse(readId().slice('export const BUILD_COMMIT = '.length).trimEnd().slice(0, -1));
    assert.equal(renderedLabel(revision), id ? 'Manga Translator v1.2.3 · ' + id.slice(0, 12) : 'Manga Translator v1.2.3');
  };
  mkdirSync(join(revisions, 'src'));
  mkdirSync(join(revisions, 'hosting'));
  writeFileSync(join(revisions, 'hosting', '_headers'), headers);
  writeFileSync(join(revisions, 'index.html'), '<p>fixture 1</p>');
  writeFileSync(join(revisions, 'src', 'main.js'), '// entry');
  const fallback = 'export const BUILD_COMMIT = null;\n';
  writeFileSync(join(revisions, 'src', 'build-info.js'), fallback);
  writeFileSync(join(revisions, 'src', 'version.js'), 'export const APP_VERSION = "1.2.3";\n');
  writeFileSync(join(revisions, '.gitignore'), '/node_modules/\n/.hosting-dist/\n');
  vendorFixture(revisions);
  stage(revisions);
  assertId(null); // A fixture with no Git metadata never invents an ID.
  runGit('init', '-q', '--template=');
  runGit('add', '.');
  runGit('commit', '-qm', 'first fixture');
  const first = runGit('show', '-s', '--format=%H');
  checkObserver();
  const firstTrace = [];
  try {
    traceFixtureGit(revisions, firstTrace, () => stage(revisions));
    assertId(first);
  } catch (error) {
    console.error('Synthetic Pages Git diagnostic:', JSON.stringify(firstTrace));
    throw error;
  }
  // Two distinct filesystem objects; no path-string heuristic can authorize the second.
  const alias = join(revisionFixture, 'alias to repository');
  const other = join(revisionFixture, 'other directory');
  mkdirSync(other);
  symlinkSync(revisions, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const actualRoot = realpathSync(revisions);
  assert.equal(sameRepositoryRoot(actualRoot, alias), true);
  assert.equal(sameRepositoryRoot(actualRoot, other), false);
  assert.equal(sameRepositoryRoot(actualRoot, join(revisionFixture, 'missing directory')), false);
  if (process.platform === 'win32') {
    // Force the old canonical comparison to miss, but keep actual Windows
    // handle materialization and stat. That exercises the new fallback rather
    // than claiming to emulate the GitHub runner's unknown spelling.
    const fallbackOnly = { canonical: path => path };
    assert.equal(sameRepositoryRoot(actualRoot, alias, fallbackOnly), true);
    const driveSpelling = actualRoot.replace(/^[a-z]:/iu, drive =>
      drive === drive.toUpperCase() ? drive.toLowerCase() : drive.toUpperCase());
    if (driveSpelling !== actualRoot) {
      assert.equal(sameRepositoryRoot(actualRoot, driveSpelling, fallbackOnly), true);
    }
    assert.equal(sameRepositoryRoot(actualRoot, other, fallbackOnly), false);
    console.log('Native Windows directory alias, drive spelling (when applicable) and distinct-directory controls passed.');
  }
  const versionPath = join(revisions, '.hosting-dist', 'src', 'version.js');
  const version = readFileSync(versionPath, 'utf8');
  writeFileSync(join(revisions, 'index.html'), '<p>fixture 2</p>');
  stage(revisions);
  assertId(null); // A tracked dirty build must also clear the previous artifact's ID.
  runGit('add', 'index.html');
  runGit('commit', '-qm', 'second fixture, same version');
  const second = runGit('show', '-s', '--format=%H');
  assert.notEqual(first.slice(0, 12), second.slice(0, 12));
  stage(revisions);
  assertId(second);
  assert.equal(readFileSync(versionPath, 'utf8'), version);
  assert.equal(readFileSync(join(revisions, 'src', 'build-info.js'), 'utf8'), fallback);
  writeFileSync(join(revisions, 'src', 'untracked.js'), '// newly staged script');
  stage(revisions);
  assertId(null);
  rmSync(join(revisions, 'src', 'untracked.js'));
  stage(revisions);
  assertId(second);

  // Git status alone misses ignored input and changes hidden by index flags.
  const ignored = join(revisions, 'src', 'local-layout.js');
  mkdirSync(join(revisions, '.git', 'info'), { recursive: true });
  writeFileSync(join(revisions, '.git', 'info', 'exclude'), '/src/local-layout.js\n/private-note.txt\n');
  writeFileSync(join(revisions, 'private-note.txt'), 'not staged');
  stage(revisions);
  assertId(second); // Ignored non-inputs do not affect provenance.
  writeFileSync(ignored, '// staged despite being ignored');
  assert.equal(runGit('status', '--porcelain=v1', '--untracked-files=all'), '');
  stage(revisions);
  assert.equal(readFileSync(join(revisions, '.hosting-dist', 'src', 'local-layout.js'), 'utf8'),
    readFileSync(ignored, 'utf8'));
  assertId(null);
  rmSync(ignored);
  stage(revisions);
  assertId(second);
  runGit('update-index', '--assume-unchanged', 'src/main.js');
  writeFileSync(join(revisions, 'src', 'main.js'), '// modified tracked entry');
  assert.equal(runGit('status', '--porcelain=v1', '--untracked-files=all'), '');
  stage(revisions);
  assertId(null);
  writeFileSync(join(revisions, 'src', 'main.js'), '// entry');
  runGit('update-index', '--no-assume-unchanged', 'src/main.js');
  stage(revisions);
  assertId(second);

  // Independent menu truth table: only a complete object ID may be shortened.
  for (const input of [undefined, null, '', 42, { toString: () => 'a'.repeat(40) }, 'a'.repeat(12), 'a'.repeat(39),
    'a'.repeat(41), 'a'.repeat(63), 'a'.repeat(65), 'z'.repeat(40), 'A'.repeat(40), 'a'.repeat(40) + '\n']) {
    assert.equal(renderedLabel(input), 'Manga Translator v1.2.3');
  }
  assert.equal(renderedLabel('1'.repeat(40)), 'Manga Translator v1.2.3 · 111111111111');
  assert.equal(renderedLabel('2'.repeat(64)), 'Manga Translator v1.2.3 · 222222222222');

  // Independent immutable inventory oracle. The tracked direct CSS is required,
  // but nested JS and uppercase extensions are outside the public path policy.
  const requiredCss = join(revisions, 'src', 'tracked.css');
  const nestedJs = join(revisions, 'src', 'nested', 'private.js');
  const upperCss = join(revisions, 'src', 'UPPER.CSS');
  mkdirSync(join(revisions, 'src', 'nested'));
  writeFileSync(requiredCss, '/* a required committed asset */');
  writeFileSync(nestedJs, '// nested, not staged');
  writeFileSync(upperCss, '/* uppercase, not staged */');
  runGit('add', 'src');
  runGit('commit', '-qm', 'third fixture with independent direct inventory');
  const third = runGit('show', '-s', '--format=%H');
  stage(revisions);
  assertId(third);
  const stagedNames = () => readdirSync(join(revisions, '.hosting-dist', 'src')).sort();
  assert.deepEqual(stagedNames(), ['build-info.js', 'main.js', 'tracked.css', 'version.js']);
  assert.equal(runGit('show', `${third}:src/tracked.css`), readFileSync(requiredCss, 'utf8'));
  runGit('update-index', '--skip-worktree', 'src/tracked.css', 'src/nested/private.js', 'src/UPPER.CSS');
  rmSync(nestedJs);
  rmSync(upperCss);
  assert.equal(runGit('status', '--porcelain=v1', '--untracked-files=all'), '');
  stage(revisions);
  assertId(third); // omitted non-public files do not affect the exact staged set
  rmSync(requiredCss);
  assert.equal(runGit('status', '--porcelain=v1', '--untracked-files=all'), '');
  stage(revisions);
  assert.deepEqual(stagedNames(), ['build-info.js', 'main.js', 'version.js']);
  assertId(null); // a hidden missing committed public file must suppress attribution
  writeFileSync(requiredCss, '/* a required committed asset */');
  stage(revisions);
  assertId(third);

  // Local replace objects must not reinterpret the checked-out immutable commit.
  runGit('replace', third, second);
  assert.equal(runGit('rev-parse', 'HEAD'), third);
  stage(revisions);
  assertId(third);
  runGit('replace', '-d', third);

  // Poison the real entry point's environment using another valid checkout,
  // then compare its complete contents byte-for-byte using a filesystem oracle.
  const outside = mkdtempSync(join(tmpdir(), 'pages-external-git-'));
  try {
    const externalGit = (...args) => {
      const p = spawnSync('git', ['-C', outside, '-c', 'user.name=External Canary',
        '-c', 'user.email=canary@example.invalid', '-c', 'commit.gpgsign=false',
        '-c', 'core.hooksPath=.git/canary-no-hooks', ...args], {
        env: gitEnv, encoding: 'utf8', timeout: 10_000,
      });
      assert.equal(p.status, 0, p.stderr);
    };
    externalGit('init', '-q', '--template=');
    writeFileSync(join(outside, 'sentinel.txt'), 'Valid unrelated checkout');
    externalGit('add', 'sentinel.txt');
    externalGit('commit', '-qm', 'independent canary');
    const snapshot = dir => readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(item => [item.name, item.isDirectory() ? snapshot(join(dir, item.name)) : readFileSync(join(dir, item.name))]);
    const before = snapshot(outside);
    const externalMetadata = join(outside, '.git');
    const module = new URL('../../scripts/prepare-pages.mjs', import.meta.url).href;
    const p = spawnSync(process.execPath, ['--input-type=module', '-e',
      `import { stage } from ${JSON.stringify(module)}; stage(${JSON.stringify(revisions)});`], {
      env: {
        ...gitEnv, GIT_DIR: externalMetadata, GIT_WORK_TREE: outside,
        GIT_INDEX_FILE: join(externalMetadata, 'index'), GIT_OBJECT_DIRECTORY: join(externalMetadata, 'objects'),
        gIt_alternate_object_directories: join(externalMetadata, 'objects'),
        GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.bare', GIT_CONFIG_VALUE_0: 'true',
      },
      encoding: 'utf8', timeout: 10_000,
    });
    assert.equal(p.status, 0, p.stderr);
    assertId(third);
    assert.deepEqual(snapshot(outside), before, 'stage must not mutate an unrelated Git checkout');
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }

  // Native consumer witness: emulate a Git port which rejects all non-regular
  // global config paths (including the former null-device alias). The real
  // binary still performs revision, status and byte checks.
  if (process.platform !== 'win32') {
    const gitBinary = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8', timeout: 5000 });
    assert.equal(gitBinary.status, 0);
    const shimRoot = join(revisionFixture, 'git shim');
    const ownedRoot = join(revisionFixture, 'temp folders with spaces');
    mkdirSync(shimRoot);
    mkdirSync(ownedRoot);
    const shim = join(shimRoot, 'git');
    const real = "'" + gitBinary.stdout.trim().replaceAll("'", "'\\''") + "'";
    writeFileSync(shim, [
      '#!/bin/sh', 'set -eu',
      // A strict wrapper rejects device aliases, inherited overrides, and an oversized or nonempty file.
      'test -f "$GIT_CONFIG_GLOBAL" && test -r "$GIT_CONFIG_GLOBAL" && test ! -s "$GIT_CONFIG_GLOBAL" || exit 87',
      'test "$GIT_CONFIG_NOSYSTEM" = 1 && test "$GIT_NO_REPLACE_OBJECTS" = 1 || exit 87',
      'test -z "${GIT_DIR:-}" && test -z "${GIT_WORK_TREE:-}" && test -z "${GIT_CONFIG_COUNT:-}" || exit 87',
      'case "$*:${PAGES_FIXTURE_GIT_FAULT:-}" in *hash-object*:disappear) rm -- "$GIT_CONFIG_GLOBAL";; esac',
      'if [ "${PAGES_FIXTURE_GIT_FAULT:-}" = corrupt ]; then printf "nonempty\n" >"$GIT_CONFIG_GLOBAL"; fi',
      'if [ "${PAGES_FIXTURE_GIT_FAULT:-}" = unreadable ]; then chmod 000 "$GIT_CONFIG_GLOBAL"; fi',
      `exec ${real} "$@"`, '',
    ].join('\n'), { mode: 0o700 });
    const module = new URL('../../scripts/prepare-pages.mjs', import.meta.url).href;
    const exercise = (fault, want, temp = ownedRoot, script = module) => {
      const p = spawnSync(process.execPath, ['--input-type=module', '-e',
        `import { stage } from ${JSON.stringify(script)}; stage(${JSON.stringify(revisions)});`], {
        env: { ...process.env, PATH: shimRoot + delimiter + process.env.PATH, TMPDIR: temp,
          GIT_CONFIG_GLOBAL: '/not/the/fixture/config', GIT_DIR: '/not/the/fixture',
          GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.bare', GIT_CONFIG_VALUE_0: 'true',
          PAGES_FIXTURE_GIT_FAULT: fault },
        encoding: 'utf8', timeout: 15_000,
      });
      assert.equal(p.status, 0, p.stderr);
      assertId(want);
      assert.deepEqual(readdirSync(ownedRoot), [], 'owned Git config must be cleaned');
    };
    exercise('', third);
    exercise('disappear', null);
    exercise('corrupt', null);
    if (process.getuid?.() !== 0) exercise('unreadable', null);
    else console.log('Unreadable-file native witness skipped for privileged test process.');
    const notADir = join(revisionFixture, 'temp root is not a directory');
    writeFileSync(notADir, '');
    exercise('', null, notADir);
    exercise('', third); // fresh config succeeds after setup/fault cases

    const mutantRoot = join(revisionFixture, 'mutant source');
    mkdirSync(join(mutantRoot, 'scripts'), { recursive: true });
    mkdirSync(join(mutantRoot, 'src'));
    writeFileSync(join(mutantRoot, 'package.json'), '{"type":"module"}');
    for (const relative of ['scripts/vendor-assets.mjs', 'src/browser-deps.js']) {
      writeFileSync(join(mutantRoot, relative), readFileSync(new URL(`../../${relative}`, import.meta.url)));
    }
    const mutatedFile = join(mutantRoot, 'scripts', 'prepare-pages.mjs');
    const mutated = pathToFileURL(mutatedFile).href;
    const original = readFileSync(new URL(module), 'utf8');
    const helper = join(mutantRoot, 'scripts', 'git-isolation.mjs');
    const originalHelper = readFileSync(new URL('../../scripts/git-isolation.mjs', import.meta.url), 'utf8');
    writeFileSync(mutatedFile, original);
    writeFileSync(helper, originalHelper);
    for (const [file, source, from, to, fault, should] of [
      [helper, originalHelper, "GIT_CONFIG_GLOBAL: file", "GIT_CONFIG_GLOBAL: '/dev/null'", '', third],
      [mutatedFile, original, "  config.assertConfig();\n  return result;", "  return result;", 'disappear', null],
    ]) {
      assert.equal(source.split(from).length, 2, 'Mutation must hit exactly one location');
      writeFileSync(file, source.replace(from, to));
      assert.throws(() => exercise(fault, should, ownedRoot, mutated), { code: 'ERR_ASSERTION' }, from);
      assert.deepEqual(readdirSync(ownedRoot), []);
      writeFileSync(file, source);
    }
    console.log('Portable strict Git consumer: missing/corrupt config, setup failure, cleanup, and two killed mutants.');
  } else {
    console.log('Strict POSIX Git shim not run on Windows; native Git clean/dirty fixtures still apply.');
  }

  // Targeted output mutations prove the oracle rejects stale, nonhex and truncated IDs.
  const stagedInfo = join(revisions, '.hosting-dist', 'src', 'build-info.js');
  for (const falseId of [first, third.slice(0, 12), 'x'.repeat(40)]) {
    writeFileSync(stagedInfo, 'export const BUILD_COMMIT = ' + JSON.stringify(falseId) + ';\n');
    assert.throws(() => assertId(third), { code: 'ERR_ASSERTION' });
  }
  writeFileSync(join(revisions, 'index.html'), '<p>dirty again</p>');
  assert.throws(() => assertId(null), { code: 'ERR_ASSERTION' });
  stage(revisions);
  assertId(null);
  rmSync(join(revisions, 'src', 'build-info.js'));
  stage(revisions);
  assert.equal(existsSync(stagedInfo), false, 'missing input must remove previous public metadata');
} finally {
  rmSync(revisionFixture, { recursive: true, force: true });
}
console.log('Build provenance: 19 staging observations, 15 menu identity controls, 3 distinct commits, 4 rejected metadata mutations, hidden omission and external Git canary.');
