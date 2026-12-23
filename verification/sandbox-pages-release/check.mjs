// Sandbox only: a deterministic artifact receipt fixture, not provider approval.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const expectedRoot = ['_headers', 'index.html', 'src', 'vendor'];
const headers = '/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n';
const oid = value => typeof value === 'string' && /^[a-f0-9]{40}$/u.test(value);
const version = value => typeof value === 'string' && /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u.test(value);

function verifyArtifacts({ sha, expectedVersion, root, buildText, versionText, headersText }) {
  assert.ok(oid(sha) && version(expectedVersion), 'Expected full GitHub SHA and stable version');
  assert.deepEqual([...root].sort(), expectedRoot, 'Unexpected static artifact root');
  assert.equal(buildText, `export const BUILD_COMMIT = "${sha}";\n`, 'Full artifact SHA mismatch');
  assert.equal(versionText, `export const APP_VERSION = "${expectedVersion}";\n`, 'Artifact version mismatch');
  assert.equal(headersText, headers, 'Isolation headers mismatch');
}

function proof() {
  // Independently labeled known answers: exact approved origin artifact,
  // otherwise refuse any injected mismatch, regardless of its position.
  const a = {
    sha: '0123456789abcdef0123456789abcdef01234567', expectedVersion: '0.14.107',
    root: ['src', 'vendor', '_headers', 'index.html'],
    buildText: 'export const BUILD_COMMIT = "0123456789abcdef0123456789abcdef01234567";\n',
    versionText: 'export const APP_VERSION = "0.14.107";\n',
    headersText: '/*\n  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n',
  };
  const faults = [
    x => { x.root = x.root.concat('verification'); },
    x => { x.buildText = 'export const BUILD_COMMIT = "0123456789ab";\n'; },
    x => { x.buildText = 'export const BUILD_COMMIT = "1123456789abcdef0123456789abcdef01234567";\n'; },
    x => { x.versionText = 'export const APP_VERSION = "0.14.106";\n'; },
    x => { x.headersText = x.headersText.replace('require-corp', 'unsafe-none'); },
  ];
  let accepted = 0;
  for (let mask = 0; mask < 2 ** faults.length; mask++) {
    const row = structuredClone(a);
    for (const [i, mutate] of faults.entries()) if (mask & (1 << i)) mutate(row);
    if (mask) assert.throws(() => verifyArtifacts(row));
    else { verifyArtifacts(row); accepted++; }
  }
  for (const changed of [{ sha: '0123456789ab' }, { expectedVersion: '04.14.107' },
    { buildText: 'export const BUILD_COMMIT = null;\n' }, { root: ['index.html', 'src', 'vendor'] }]) {
    assert.throws(() => verifyArtifacts({ ...a, ...changed }));
  }
  console.log(`Sandbox artifact oracle: 32 modeled states (${accepted} accepts), four targeted refusals.`);
}

const [mode, dir, sha, expectedVersion, ...extra] = process.argv.slice(2);
if (mode === '--proof' && process.argv.length === 3) {
  proof();
} else if (mode === '--artifact' && dir && sha && expectedVersion && extra.length === 0) {
  const file = path => readFileSync(join(dir, path), 'utf8');
  verifyArtifacts({ sha, expectedVersion, root: readdirSync(dir),
    buildText: file('src/build-info.js'), versionText: file('src/version.js'), headersText: file('_headers') });
  console.log(JSON.stringify({ result: 'sandbox-static-artifact-only', sha, version: expectedVersion }));
} else {
  throw new Error('Expected --proof or --artifact DIST EXACT_SHA VERSION');
}
