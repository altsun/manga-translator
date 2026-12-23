import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL('../../' + name, import.meta.url), 'utf8');
const runOrder = [
  'node verification/windows-ci/check.mjs',
  'npm ci --ignore-scripts --no-audit --no-fund',
  'npm test',
  'npm run verify:formal',
  'npm run verify:pages',
  'node scripts/prepare-pages.mjs',
];
const setup = [
  [
    '        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    '        with:',
    '          persist-credentials: false',
    '          fetch-depth: 2',
  ],
  [
    '        uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
    '        with:',
    "          node-version-file: '.node-version'",
    '          package-manager-cache: false',
  ],
];
const requiredBodies = [...setup, ...runOrder.map(cmd => ['        run: ' + cmd])];
const policy = [
  'name: Windows CI',
  "'on':",
  '  pull_request:',
  '    branches: [fork-main]',
  '  push:',
  '    branches: [fork-main]',
  'permissions:',
  '  contents: read',
  'concurrency:',
  '  group: windows-ci-${{ github.ref }}',
  '  cancel-in-progress: true',
  'jobs:',
  '  windows:',
  '    name: Windows unit, verification, and static build',
  '    runs-on: windows-2025',
  '    timeout-minutes: 10',
  '    defaults:',
  '      run:',
  '        shell: cmd',
  '    steps:',
];

function parse(source) {
  const normalized = source.replaceAll('\r\n', '\n');
  assert.ok(!normalized.includes('\r'), 'bare CR');
  const lines = normalized.split('\n').filter(Boolean).map(line =>
    line.replace(/^(\s*uses: actions\/[^# ]+)[ ]+# v[\d.]+$/u, '$1'));
  const index = lines.findIndex(line => line.startsWith('      - name: '));
  assert.ok(index >= 0, 'missing steps');
  const steps = [];
  for (const line of lines.slice(index)) {
    if (/^      - name: [A-Za-z][A-Za-z .-]*$/u.test(line)) steps.push([line]);
    else {
      assert.ok(steps.length, 'invalid first step');
      steps.at(-1).push(line);
    }
  }
  return { header: lines.slice(0, index), steps };
}

function verify(source) {
  const { header, steps } = parse(source);
  assert.deepEqual(header, policy, 'workflow policy');
  assert.equal(new Set(steps.map(([name]) => name)).size, steps.length, 'unique step labels');
  assert.deepEqual(steps.map(([, ...body]) => body), requiredBodies, 'mandatory step sequence');
}

const source = read('.github/workflows/windows-ci.yml');
const lf = source.replaceAll('\r\n', '\n');
verify(lf);
verify(lf.replaceAll('\n', '\r\n'));
const scripts = JSON.parse(read('package.json')).scripts;
assert.equal(scripts.test, 'node --test', 'native unit-test discovery');
const formal = scripts['verify:formal'].split(' && ');
for (const path of ['gemini-hearts', 'release-provider-receipt']) {
  assert.ok(formal.includes('node verification/' + path + '/check.mjs'), 'formal gate: ' + path);
}
assert.equal(scripts['verify:pages'], 'node verification/pages-hosting/check.mjs',
  'Git-backed Pages acceptance');

const { header, steps } = parse(source);
const sample = (plan) => [...header, ...plan.flat()].join('\n');
// Independent acceptance oracle: a set of witnessed stages covers the whole
// specification iff its cardinality is the full length (indices are unique).
for (let mask = 0; mask < 2 ** steps.length; ++mask) {
  const selected = steps.filter((_step, i) => mask & (1 << i));
  if (selected.length === steps.length) verify(sample(selected));
  else assert.throws(() => verify(sample(selected)), /mandatory step sequence|missing steps/);
}

const negative = [
  ['windows-2025', 'ubuntu-24.04', /workflow policy/],
  ['timeout-minutes: 10', 'timeout-minutes: 60', /workflow policy/],
  ['windows-ci-${{ github.ref }}', 'ci-${{ github.ref }}', /workflow policy/],
  ['pull_request:', 'pull_request_target:', /workflow policy/],
  ['branches: [fork-main]', 'branches: [main]', /workflow policy/],
  ['contents: read', 'contents: write', /workflow policy/],
  ['shell: cmd', 'shell: bash', /workflow policy/],
  ['actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b2', /mandatory step sequence/],
  ['actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
    'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c39', /mandatory step sequence/],
  ['persist-credentials: false', 'persist-credentials: true', /mandatory step sequence/],
  ["node-version-file: '.node-version'", 'node-version: 20', /mandatory step sequence/],
  ['        run: npm test', '        if: false\n        run: npm test', /mandatory step sequence/],
  ['        run: npm test', '        continue-on-error: true\n        run: npm test', /mandatory step sequence/],
  ['        run: node scripts/prepare-pages.mjs', '        run: echo passed', /mandatory step sequence/],
  ['name: Windows CI', 'name: Windows\r CI', /bare CR/],
];
for (const [from, to, reason] of negative) {
  assert.ok(source.includes(from), 'unreachable counterexample: ' + from);
  assert.throws(() => verify(source.replace(from, to)), reason);
}
assert.throws(() => verify(sample([...steps.slice(0, -2), steps.at(-1), steps.at(-2)])),
  /mandatory step sequence/);
console.log('Windows CI policy: 256 subsets (1 valid), CRLF and LF positive controls, 16 targeted refusals.');
