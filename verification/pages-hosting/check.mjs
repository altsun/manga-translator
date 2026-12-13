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

function fixture() {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, 'hosting'));
  writeFileSync(join(root, 'hosting', '_headers'), headers);
  writeFileSync(join(root, 'index.html'), '<p>fixture</p>');
  writeFileSync(join(root, 'src', 'main.js'), '// entry');
  writeFileSync(join(root, '.env'), 'synthetic-private');
}

try {
  for (let mask = 0; mask < 2 ** names.length; mask++) {
    fixture();
    const chosen = names.filter((_, i) => Boolean(mask & (1 << i)));
    for (const name of chosen) writeFileSync(join(root, 'src', name), name);
    stage(root);
    const out = join(root, '.hosting-dist');
    assert.deepEqual(readdirSync(out).sort(), ['_headers', 'index.html', 'src']);
    assert.deepEqual(readdirSync(join(out, 'src')).sort(),
      ['main.js', ...chosen.filter(name => publicNames.has(name))].sort());
    assert.equal(readFileSync(join(out, '_headers'), 'utf8'), headers);
  }
  assert.throws(() => stage(root), /EEXIST/);
  fixture();
  symlinkSync(join(root, '.env'), join(root, 'src', 'alias.js'));
  assert.throws(() => stage(root), /Non-regular public asset/);
  fixture();
  rmSync(join(root, 'src', 'main.js'));
  assert.throws(() => stage(root), /No application entry module/);
  assert.equal(readFileSync(new URL('../../hosting/_headers', import.meta.url), 'utf8'), headers);
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log('64 file-set states and three negative controls passed; COOP/COEP verified.');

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

  const run = (args) => {
    const child = spawnSync(process.execPath, args, { cwd: cli, encoding: 'utf8', timeout: 10_000 });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
  };
  const assertStaged = () => {
    assert.deepEqual(readdirSync(output).sort(), ['_headers', 'index.html', 'src']);
    assert.equal(readFileSync(join(output, 'index.html'), 'utf8'), '<p>CLI fixture</p>');
    assert.equal(readFileSync(join(output, '_headers'), 'utf8'), headers);
    assert.equal(readFileSync(join(output, 'src', 'main.js'), 'utf8'), '// CLI entry');
  };
  for (const entry of [script, aliasScript]) {
    run([entry]);
    assertStaged();
    rmSync(output, { recursive: true });
  }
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
console.log(`${identityStates} entry-identity states, four CLI cases and one guard mutation passed.`);
