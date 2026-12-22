import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vendorAssets, vendorFile, vendorNotices } from './vendor-assets.mjs';

function ownedStagePath(root, candidate) {
  const rootReal = realpathSync(root);
  const absolute = resolve(candidate);
  if (dirname(absolute) !== rootReal || !basename(absolute).startsWith('.hosting-dist')) {
    throw new Error('Refusing to modify a staging path outside the repository root');
  }
  try {
    const stat = lstatSync(absolute);
    if (stat.isSymbolicLink() || !stat.isDirectory() || realpathSync(absolute) !== absolute) {
      throw new Error('Existing staging path must be a real directory');
    }
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

function readCleanRevision(root, ownTemporary) {
  function git(...args) {
    return execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5_000,
    }).trim();
  }
  try {
    if (realpathSync(git('rev-parse', '--show-toplevel')) !== root) return null;
    const revision = git('rev-parse', '--verify', 'HEAD^{commit}');
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(revision)) return null;
    const filter = ownTemporary ? ['--', '.', `:(exclude)${basename(ownTemporary)}`] : [];
    if (git('status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none', ...filter)) return null;
    return revision;
  } catch {
    // Source archives, dirty checkouts, and unavailable Git must not look like a known build.
    return null;
  }
}

function copyStage(web, assets, src, index, headers, root) {
  mkdirSync(web);
  mkdirSync(join(web, 'src'));
  mkdirSync(join(web, 'vendor'));
  copyFileSync(index, join(web, 'index.html'));
  copyFileSync(headers, join(web, '_headers'));
  for (const name of assets) copyFileSync(join(src, name), join(web, 'src', name));
  for (const name of vendorAssets()) copyFileSync(vendorFile(root, name), join(web, 'vendor', name));
  for (const [name, source] of vendorNotices(root)) copyFileSync(source, join(web, 'vendor', name));
}

export function stage(root) {
  const rootReal = realpathSync(root);
  const web = join(rootReal, '.hosting-dist');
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
  const existed = ownedStagePath(rootReal, web);
  const token = `${process.pid}-${Date.now()}-${randomUUID()}`;
  const temporary = join(rootReal, `.hosting-dist.tmp-${token}`);
  const backup = join(rootReal, `.hosting-dist.old-${token}`);
  let backedUp = false;
  let published = false;
  try {
    const canStamp = assets.includes('build-info.js');
    const before = canStamp ? readCleanRevision(rootReal) : null;
    copyStage(temporary, assets, src, index, headers, rootReal);
    if (canStamp) {
      const after = before ? readCleanRevision(rootReal, temporary) : null;
      const commit = before && before === after ? before.slice(0, 12) : null;
      writeFileSync(join(temporary, 'src', 'build-info.js'),
        `export const BUILD_COMMIT = ${JSON.stringify(commit)};\n`);
    }
    if (existed) {
      ownedStagePath(rootReal, web);
      renameSync(web, backup);
      backedUp = true;
    }
    renameSync(temporary, web);
    published = true;
  } catch (error) {
    if (backedUp) {
      try {
        ownedStagePath(rootReal, backup);
        renameSync(backup, web);
        backedUp = false;
      } catch {
        // Keep the original staging error; the backup path is preserved for recovery.
      }
    }
    if (!published && ownedStagePath(rootReal, temporary)) {
      rmSync(temporary, { recursive: true, force: true });
    }
    throw error;
  }
  if (backedUp) {
    ownedStagePath(rootReal, backup);
    rmSync(backup, { recursive: true, force: true });
  }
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
