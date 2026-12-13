import { copyFileSync, lstatSync, mkdirSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function stage(root) {
  const web = join(root, '.hosting-dist');
  const src = join(root, 'src');
  const index = join(root, 'index.html');
  const headers = join(root, 'hosting', '_headers');
  if (!lstatSync(headers).isFile()) throw new Error('Expected regular Hosting headers');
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
  copyFileSync(headers, join(web, '_headers'));
  for (const name of assets) copyFileSync(join(src, name), join(web, 'src', name));
}

// Node canonicalizes the module URL, but argv can still contain a symlink.
export function isDirectEntry(entry, modulePath, resolvePath = realpathSync) {
  if (!entry) return false;
  try {
    return resolvePath(entry) === resolvePath(modulePath);
  } catch {
    // Importers may not have a filesystem-backed argv[1] (e.g. node -e).
    return false;
  }
}

if (isDirectEntry(process.argv[1], fileURLToPath(import.meta.url))) {
  stage(fileURLToPath(new URL('../', import.meta.url)));
}
