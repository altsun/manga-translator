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
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openGitIsolation } from './git-isolation.mjs';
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

function optionalGitIsolation() {
  try { return openGitIsolation(); }
  catch { return null; }
}

function readGit(root, config, args) {
  const result = execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', root, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5_000, env: config.environment(),
  }).trim();
  // Git may silently ignore a now-missing global file; never treat that as successful isolation.
  config.assertConfig();
  return result;
}

// Prefer the established exact canonical comparison. On Windows libuv's
// native realpath resolves a directory handle, not just its lexical spelling.
// Require independent full-precision stat evidence as well on that fallback.
export function sameRepositoryRoot(root, claimed, {
  platform = process.platform,
  canonical = realpathSync,
  native = realpathSync.native,
  stat = statSync,
} = {}) {
  const windows = platform === 'win32';
  const absolute = windows
    ? path => win32.isAbsolute(path) && win32.parse(path).root.length > 1 &&
      !/^[/\\]{2}\.[/\\]/u.test(path)
    : isAbsolute;
  if (typeof claimed !== 'string' || claimed.includes('\0') || !absolute(claimed)) return false;
  try {
    if (canonical(claimed) === root) return true;
  } catch {
    // A different Windows spelling can still be proved through native handles.
  }
  if (!windows) return false;
  try {
    const nativeRoot = native(root);
    if (typeof nativeRoot !== 'string' || !absolute(nativeRoot) || native(claimed) !== nativeRoot) {
      return false;
    }
    const actual = stat(root, { bigint: true });
    const reported = stat(claimed, { bigint: true });
    return actual.isDirectory() && reported.isDirectory() &&
      typeof actual.dev === 'bigint' && actual.dev > 0n && actual.dev === reported.dev &&
      typeof actual.ino === 'bigint' && actual.ino > 0n && actual.ino === reported.ino;
  } catch {
    return false;
  }
}

function readCleanRevision(root, config, ownTemporary) {
  const git = (...args) => readGit(root, config, args);
  try {
    if (!sameRepositoryRoot(root, git('rev-parse', '--show-toplevel'))) return null;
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

function stagedInputsMatchRevision(root, config, revision, web, assets) {
  const paths = ['index.html', 'hosting/_headers', ...assets.map(name => `src/${name}`)];
  const stagedPaths = paths.map(path => join(web, path === 'hosting/_headers' ? '_headers' : path));
  try {
    // Read the committed direct inventory independently of the files that happen
    // to be present. A sparse/skip-worktree checkout can look clean with omissions.
    const tree = readGit(root, config, ['--literal-pathspecs', 'ls-tree', '--full-tree',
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
    const staged = readGit(root, config, ['hash-object', '--no-filters', '--', ...stagedPaths]).split(/\r?\n/);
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
    const config = canStamp ? optionalGitIsolation() : null;
    let commit = null;
    try {
      const before = config ? readCleanRevision(rootReal, config) : null;
      copyStage(temporary, assets, src, index, headers, rootReal);
      if (before && before === readCleanRevision(rootReal, config, temporary) &&
        stagedInputsMatchRevision(rootReal, config, before, temporary, assets)) commit = before;
    } finally {
      // Clean up before publishing metadata. An ambiguous cleanup cannot publish a stamp.
      config?.close();
    }
    if (canStamp) {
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
