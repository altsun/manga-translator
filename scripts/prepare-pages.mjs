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
import { devNull } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vendorAssets, vendorFile, vendorNotices } from './vendor-assets.mjs';

const publicAsset = /^[a-z][a-z0-9.-]*\.(js|css)$/u;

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

function readGit(root, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^git_/iu.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull,
    GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
  return execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', root, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5_000, env,
  }).trim();
}

function readCleanRevision(root, ownTemporary) {
  const git = (...args) => readGit(root, args);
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

function stagedInputsMatchRevision(root, revision, web, assets) {
  const paths = ['index.html', 'hosting/_headers', ...assets.map(name => `src/${name}`)];
  const stagedPaths = paths.map(path => join(web, path === 'hosting/_headers' ? '_headers' : path));
  try {
    // Read the committed direct inventory independently of the files that happen
    // to be present. A sparse/skip-worktree checkout can look clean with omissions.
    const tree = readGit(root, ['--literal-pathspecs', 'ls-tree', '--full-tree',
      '-z', revision, '--', 'index.html', 'hosting/_headers', 'src/']);
    const expected = new Map();
    for (const entry of tree.split('\0').filter(Boolean)) {
      const [, mode, type, oid, path] = /^(\d{6}) (\S+) ([a-f0-9]+)\t([\s\S]+)$/u.exec(entry) ?? [];
      if (!path) return false;
      if (path !== 'index.html' && path !== 'hosting/_headers' &&
        !(path.startsWith('src/') && publicAsset.test(path.slice(4)))) continue;
      if ((mode !== '100644' && mode !== '100755') || type !== 'blob' ||
        !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(oid) || expected.has(path)) return false;
      expected.set(path, oid);
    }
    if (expected.size !== paths.length || !paths.every(path => expected.has(path))) return false;
    // Compare the staged bytes, without checkout filters, before replacing the fallback module.
    const staged = readGit(root, ['hash-object', '--no-filters', '--', ...stagedPaths]).split(/\r?\n/);
    return staged.length === paths.length &&
      paths.every((path, i) => expected.get(path) === staged[i]);
  } catch {
    return false;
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
  const assets = readdirSync(src).filter(name => publicAsset.test(name));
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
      const commit = before && before === after && stagedInputsMatchRevision(rootReal, before, temporary, assets)
        ? before : null;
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
