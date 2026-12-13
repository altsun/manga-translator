import { copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function allowedDeployment(env) {
  const { GITHUB_REPOSITORY, GITHUB_EVENT_NAME, GITHUB_REF, FIREBASE_PROJECT_ID, FIREBASE_ACCOUNT } = env;
  if (GITHUB_REPOSITORY !== 'altsun/manga-translator' ||
      GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      GITHUB_REF !== 'refs/heads/fork-main' ||
      !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(FIREBASE_PROJECT_ID ?? '') ||
      ['vuhuynhdotdev', 'mt-vuhuynh'].includes(FIREBASE_PROJECT_ID)) return false;
  try {
    const key = JSON.parse(FIREBASE_ACCOUNT);
    return key.type === 'service_account' &&
      key.project_id === FIREBASE_PROJECT_ID &&
      typeof key.private_key === 'string' && key.private_key.length > 0;
  } catch {
    return false;
  }
}

export function stage(root) {
  const web = join(root, '.hosting-dist');
  const src = join(root, 'src');
  const index = join(root, 'index.html');
  if (!lstatSync(src).isDirectory() || !lstatSync(index).isFile()) {
    throw new Error('Expected a real source directory and index file');
  }
  const assets = readdirSync(src).filter(name => /^[a-z][a-z0-9.-]*\.(js|css)$/.test(name));
  if (assets.length === 0 || !assets.includes('main.js')) throw new Error('No application entry module');
  for (const name of assets) {
    if (!lstatSync(join(src, name)).isFile()) throw new Error('Non-regular public asset');
  }
  mkdirSync(web);
  mkdirSync(join(web, 'src'));
  copyFileSync(index, join(web, 'index.html'));
  for (const name of assets) copyFileSync(join(src, name), join(web, 'src', name));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (!allowedDeployment(process.env)) {
    throw new Error('Set matching fork Firebase project and service account in the fork-hosting environment');
  }
  // Firebase receives the already-validated project value from the same environment.
  stage(fileURLToPath(new URL('../', import.meta.url)));
}
