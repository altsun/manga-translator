import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allowedDeployment, stage } from '../../scripts/prepare-fork-hosting.mjs';

const repo = 'altsun/manga-translator';
const branch = 'refs/heads/fork-main';
const project = 'synthetic-fork';
const headers = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url))).hosting;
assert.equal(headers.public, '.hosting-dist');
assert.deepEqual(Object.keys(headers).sort(), ['headers', 'ignore', 'public']);
assert.deepEqual(headers.headers, [{
  source: '**',
  headers: [{ key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' }],
}]);
const workflow = readFileSync(new URL('../../.github/workflows/firebase-fork-hosting.yml', import.meta.url), 'utf8');
assert.match(workflow, /^on:\n  workflow_dispatch:\npermissions:/m);
assert.match(workflow, /- run: node scripts\/prepare-fork-hosting\.mjs[\s\S]*- uses: FirebaseExtended\/action-hosting-deploy@/);

let states = 0;
let accepted = 0;
for (const current of [repo, 'other/manga-translator', '']) {
  for (const event of ['workflow_dispatch', 'push', 'pull_request', '']) {
    for (const ref of [branch, 'refs/heads/main', 'refs/pull/1/merge', '']) {
      for (const target of [project, 'vuhuynhdotdev', 'mt-vuhuynh', '---', '']) {
        for (const key of [project, 'other-firebase', 'vuhuynhdotdev', null]) {
          const claim = key && JSON.stringify({ type: 'service_account', project_id: key, private_key: 'synthetic' });
          const actual = allowedDeployment({ GITHUB_REPOSITORY: current, GITHUB_EVENT_NAME: event,
            GITHUB_REF: ref, FIREBASE_PROJECT_ID: target, FIREBASE_ACCOUNT: claim });
          const expected = [current, event, ref, target, key].join('|') ===
            [repo, 'workflow_dispatch', branch, project, project].join('|');
          assert.equal(actual, expected);
          states++;
          accepted += Number(actual);
        }
      }
    }
  }
}
assert.equal(accepted, 1);

const root = mkdtempSync(join(tmpdir(), 'hosting-model-'));
try {
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'index.html'), '<p>fixture</p>');
  writeFileSync(join(root, 'src', 'main.js'), '// mock');
  writeFileSync(join(root, 'src', 'style.css'), '/* mock */');
  writeFileSync(join(root, '.env'), 'synthetic-private');
  writeFileSync(join(root, 'src', 'notes.txt'), 'synthetic-private');
  stage(root);
  assert.deepEqual(readdirSync(join(root, '.hosting-dist')).sort(), ['index.html', 'src']);
  assert.deepEqual(readdirSync(join(root, '.hosting-dist', 'src')).sort(), ['main.js', 'style.css']);
  assert.throws(() => stage(root), /EEXIST/);
  rmSync(join(root, '.hosting-dist'), { recursive: true });
  symlinkSync(join(root, '.env'), join(root, 'src', 'bad.js'));
  assert.throws(() => stage(root), /Non-regular public asset/);
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log(`${states} policy states (${accepted} allowed); headers, allowlist and two filesystem negative controls passed.`);
