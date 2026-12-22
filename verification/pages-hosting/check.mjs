import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDirectEntry, stage } from '../../scripts/prepare-pages.mjs';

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
  writeFileSync(join(real, 'scripts', 'vendor-assets.mjs'),
    readFileSync(new URL('../../scripts/vendor-assets.mjs', import.meta.url), 'utf8'));
  writeFileSync(join(real, 'src', 'browser-deps.js'),
    readFileSync(new URL('../../src/browser-deps.js', import.meta.url), 'utf8'));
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
