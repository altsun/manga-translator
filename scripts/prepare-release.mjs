import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const versionPaths = ['package.json', 'package-lock.json', 'src/version.js'];
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
const semver = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u;
const appVersionPattern = /^export const APP_VERSION = "([^"]+)";\r?\n?$/u;

export function nextPatch(version) {
  const m = semver.exec(version);
  if (!m) throw new Error('Expected a stable SemVer version');
  return `${m[1]}.${m[2]}.${BigInt(m[3]) + 1n}`;
}

export function isReleaseChange(path) {
  if (path.startsWith('docs/') || path.startsWith('.agents/')) return false;
  if (/(?:^|\/)(?:AGENTS|CLAUDE|GEMINI)\.md$/u.test(path)) return false;
  if (!path.includes('/') && /\.(?:md|rst|adoc)$/iu.test(path)) return false;
  return true; // Unknown paths count; don't silently omit a runtime/configuration change.
}

function parseVersion(contents) {
  const pkg = JSON.parse(contents[0]);
  const lock = JSON.parse(contents[1]);
  const version = pkg.version;
  if (!semver.test(version) || lock.version !== version || lock.packages?.['']?.version !== version ||
      appVersionPattern.exec(contents[2])?.[1] !== version) {
    throw new Error('The four version fields must agree on a stable SemVer version');
  }
  return version;
}

function renderVersions(current, version, next) {
  const versionField = /("version"\s*:\s*")([^"]+)(")/gu;
  const replace = (before, count) => {
    let edits = 0;
    const after = before.replace(versionField, (whole, start, value, end) => {
      if (edits >= count) return whole;
      if (value !== version) throw new Error('Unexpected position of a version field');
      edits += 1;
      return start + next + end;
    });
    if (edits !== count) throw new Error('Missing version field');
    return after;
  };
  const updated = [replace(current[0], 1), replace(current[1], 2),
    current[2].replace(appVersionPattern, value => value.replace(`"${version}"`, `"${next}"`))];
  if (parseVersion(updated) !== next) throw new Error('Version rewrite did not verify');
  return updated;
}

const gitAt = root => (...args) => execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8', timeout: 10_000, maxBuffer: 8 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

export function releasePlan(root, released, head, write = false, expectedCheckout = head) {
  const git = gitAt(root);
  if (write && expectedCheckout !== head) throw new Error('Write must target the checkout');
  if (!oid.test(released) || !oid.test(head)) throw new Error('Use full immutable commit IDs');
  if (git('rev-parse', '--verify', 'HEAD^{commit}').trim() !== expectedCheckout) throw new Error('Checkout changed; use the exact approved HEAD');
  git('merge-base', '--is-ancestor', released, head);
  const contents = rev => versionPaths.map(path => git('show', `${rev}:${path}`));
  const current = contents(head);
  const version = parseVersion(current);
  const releasedVersion = parseVersion(contents(released));
  const paths = git('diff', '--no-ext-diff', '--name-only', '--no-renames', '-z', released, head, '--')
    .split('\0').filter(Boolean);
  if (version !== releasedVersion) throw new Error('Version changed since the release baseline; reconcile it before another bump');
  const changes = paths.filter(isReleaseChange);
  const plan = { released, head, version, next: changes.length ? nextPatch(version) : null, paths: changes };
  if (!write || !plan.next) return plan;
  if (git('status', '--porcelain=v1', '--untracked-files=all').trim()) throw new Error('Write needs a clean release worktree');
  const updated = renderVersions(current, version, plan.next);
  const original = versionPaths.map(path => readFileSync(join(root, path)));
  if (git('rev-parse', '--verify', 'HEAD^{commit}').trim() !== head ||
      git('status', '--porcelain=v1', '--untracked-files=all').trim()) {
    throw new Error('Checkout changed before release write');
  }
  const written = [];
  try {
    for (const [i, path] of versionPaths.entries()) {
      written.push(i);
      const eol = original[i].includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
      writeFileSync(join(root, path), updated[i].replace(/\r?\n/gu, eol));
    }
  } catch (error) {
    for (const i of written.reverse()) writeFileSync(join(root, versionPaths[i]), original[i]);
    throw error;
  }
  return plan;
}

// Read-only promotion gate. CI and provider receipts remain separate prerequisites.
export function verifyReleaseCandidate(root, released, candidate) {
  const git = gitAt(root);
  if (!oid.test(released) || !oid.test(candidate)) throw new Error('Use full immutable commit IDs');
  const [commit, parent, ...extra] = git('rev-list', '--parents', '-n1', candidate).trim().split(' ');
  if (commit !== candidate || !parent || extra.length) throw new Error('Expected one squash release commit');
  const plan = releasePlan(root, released, parent, false, candidate);
  if (!plan.next) throw new Error('No releasable changes in the batch');
  if (git('show', '-s', '--format=%s', candidate).trim() !== `chore(release): bump version to ${plan.next}`) {
    throw new Error('Unexpected release commit subject');
  }
  const changed = git('diff', '--name-only', '--no-renames', '-z', parent, candidate, '--')
    .split('\0').filter(Boolean).sort();
  if (JSON.stringify(changed) !== JSON.stringify([...versionPaths].sort()) ||
      git('diff', '--summary', '--no-renames', parent, candidate, '--').trim()) {
    throw new Error('Release commit must change exactly the three version files');
  }
  const read = rev => versionPaths.map(path => git('show', `${rev}:${path}`));
  const expected = renderVersions(read(parent), plan.version, plan.next);
  if (!read(candidate).every((value, index) => value === expected[index])) {
    throw new Error('Release commit changed more than the expected version fields');
  }
  return { ...plan, candidate };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const [released, head, mode, ...extra] = process.argv.slice(2);
    if (!released || !head || (mode !== undefined && mode !== '--write' && mode !== '--verify') || extra.length) {
      throw new Error('Usage: node scripts/prepare-release.mjs RELEASED_SHA HEAD_SHA [--write|--verify]');
    }
    const result = mode === '--verify' ? verifyReleaseCandidate(process.cwd(), released, head)
      : releasePlan(process.cwd(), released, head, mode === '--write');
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
