import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const versionPaths = ['package.json', 'package-lock.json', 'src/version.js'];
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
const semver = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u;
const appVersionPattern = /^export const APP_VERSION = "([^"]+)";\r?\n?$/u;

// Independently reconciled https://github.com/altsun/manga-translator/pull/62.
// This immutable, ledger-only record is not a release candidate or a CI receipt.
const historicalAllocation = Object.freeze({
  commit: '16477c630f29aa1b7ff108716c51c4828771e61c',
  parent: '2ff20ca201151794be767755872ada90123fddbb',
  tree: 'ab6510168e258b93418047573c5800c02c30a53e',
  version: '0.14.108',
  subject: 'chore(release): bump version to 0.14.108 (#62)',
});

export function matchesKnownAllocation(ledger, commit, parent, tree, version, subject) {
  return ledger === true && commit === historicalAllocation.commit &&
    parent === historicalAllocation.parent && tree === historicalAllocation.tree &&
    version === historicalAllocation.version && subject === historicalAllocation.subject;
}

export function nextPatch(version) {
  const m = semver.exec(version);
  if (!m) throw new Error('Expected a stable SemVer version');
  return `${m[1]}.${m[2]}.${BigInt(m[3]) + 1n}`;
}

export function isReleaseChange(path) {
  if (path.startsWith('docs/') || path.startsWith('.agents/')) return false;
  if (/(?:^|\/)(?:AGENTS|CLAUDE|GEMINI)\.md$/u.test(path)) return false;
  if (!path.includes('/') && /\.(?:md|rst|adoc)$/iu.test(path)) return false;
  // A verification README is prose; unfamiliar inputs and executable checks still count.
  if (/^verification\/(?:[^/]+\/)*README\.md$/u.test(path)) return false;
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

const gitAt = root => (...args) => execFileSync('git', ['--no-replace-objects', '-C', root, ...args], {
    encoding: 'utf8', timeout: 10_000, maxBuffer: 8 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const readVersions = (git, rev) => versionPaths.map(path => git('show', `${rev}:${path}`));
const diffPaths = (git, base, head) => git('diff', '--no-ext-diff', '--name-only',
  '--no-renames', '-z', base, head, '--').split('\0').filter(Boolean);
const codePaths = (git, base, head) => diffPaths(git, base, head).filter(isReleaseChange);

function verifyVersionStep(git, parent, commit, version, next, ledger = false) {
  const lineage = git('rev-list', '--parents', '-n1', commit).trim().split(' ');
  if (lineage.length !== 2 || lineage[0] !== commit || lineage[1] !== parent) {
    throw new Error('Expected one squash release commit');
  }
  const rawSubject = git('show', '-s', '--format=%s', commit).replace(/\r?\n$/u, '');
  const adopted = ledger && commit === historicalAllocation.commit &&
    matchesKnownAllocation(ledger, commit, parent, git('rev-parse', `${commit}^{tree}`).trim(), next, rawSubject);
  if (rawSubject.trim() !== `chore(release): bump version to ${next}` && !adopted) {
    throw new Error('Unexpected release commit subject; reconcile version history');
  }
  const changed = diffPaths(git, parent, commit).sort();
  if (JSON.stringify(changed) !== JSON.stringify([...versionPaths].sort()) ||
      git('diff', '--summary', '--no-ext-diff', '--no-renames', parent, commit, '--').trim()) {
    throw new Error('Release commit must change exactly the three version files');
  }
  const expected = renderVersions(readVersions(git, parent), version, next);
  if (!readVersions(git, commit).every((value, index) => value === expected[index])) {
    throw new Error('Release commit changed more than the expected version fields');
  }
  return adopted;
}

function firstParentRange(git, base, head) {
  const commits = git('rev-list', '--first-parent', '--max-count=129', `${base}..${head}`)
    .trim().split('\n').filter(Boolean).reverse();
  if (commits.length > 128) throw new Error('Release history exceeds the bounded verification window');
  if (commits.length ? git('rev-parse', `${commits[0]}^1`).trim() !== base : base !== head) {
    throw new Error('Deployed baseline must be on the first-parent history');
  }
  return commits;
}

function releaseLedgerBase(git, released, head, cutover) {
  if (!cutover) return released;
  if (!oid.test(cutover)) throw new Error('Use a full immutable cutover commit ID');
  const chain = firstParentRange(git, cutover, head);
  const policyPath = 'scripts/prepare-release.mjs';
  if (!chain.length || git('ls-tree', cutover, '--', policyPath).trim() ||
      !git('ls-tree', chain[0], '--', policyPath).trim()) {
    throw new Error('Cutover must be the last first-parent commit before release policy was introduced');
  }
  if (released === cutover || chain.includes(released)) return released;
  firstParentRange(git, released, cutover);
  return cutover;
}

function allocationHistory(git, released, head) {
  let version = parseVersion(readVersions(git, released));
  let allocated = released;
  let retryEligible = false;
  let parent = released;
  const commits = firstParentRange(git, released, head);
  for (const commit of commits) {
    if (git('rev-parse', `${commit}^1`).trim() !== parent) {
      throw new Error('Deployed baseline must be on the first-parent history');
    }
    // Every supported version change touches these files; unchanged trees need no JSON read.
    if (git('diff', '--no-ext-diff', '--name-only', parent, commit, '--', ...versionPaths).trim()) {
      const observed = parseVersion(readVersions(git, commit));
      if (observed !== version) {
        if (!codePaths(git, allocated, parent).length) throw new Error('No releasable changes before version allocation');
        retryEligible = !verifyVersionStep(git, parent, commit, version, nextPatch(version), true);
        allocated = commit;
        version = observed;
      }
    }
    parent = commit;
  }
  if (parent !== head) throw new Error('Unexpected first-parent history');
  return { version, allocated, retryEligible };
}

// Explicit filesystem seam for deterministic rollback fault controls.
export function writeVersionFiles(paths, original, updated, { read = readFileSync, write = writeFileSync } = {}) {
  const attempted = [];
  try {
    for (const [i, path] of paths.entries()) {
      attempted.push(i); // A failed write may have already changed this file.
      write(path, updated[i]);
    }
  } catch (cause) {
    const rollbackErrors = [];
    for (const i of attempted.reverse()) {
      const path = paths[i];
      try {
        write(path, original[i]);
      } catch (error) {
        // A pre-write failure can leave the original bytes intact despite a failed restore.
        let unchanged = false;
        try { unchanged = read(path).equals(original[i]); } catch { /* unverified rollback */ }
        if (!unchanged) rollbackErrors.push(`${versionPaths[i]}: ${error.message}`);
      }
    }
    if (rollbackErrors.length) {
      throw new Error(`Release write failed: ${cause.message}; rollback incomplete: ${rollbackErrors.join('; ')}`, { cause });
    }
    throw cause;
  }
}

export function releasePlan(root, released, head, write = false, expectedCheckout = head, cutover) {
  const git = gitAt(root);
  if (write && expectedCheckout !== head) throw new Error('Write must target the checkout');
  if (!oid.test(released) || !oid.test(head)) throw new Error('Use full immutable commit IDs');
  if (git('rev-parse', '--verify', 'HEAD^{commit}').trim() !== expectedCheckout) throw new Error('Checkout changed; use the exact approved HEAD');
  git('merge-base', '--is-ancestor', released, head);
  const ledgerBase = releaseLedgerBase(git, released, head, cutover);
  const { version, allocated, retryEligible } = allocationHistory(git, ledgerBase, head);
  const current = readVersions(git, head);
  if (parseVersion(current) !== version) throw new Error('Unverified version allocation');
  const changes = codePaths(git, allocated, head);
  const plan = { released, head, ledgerBase, allocated, version, next: changes.length ? nextPatch(version) : null,
    retryCandidate: !changes.length && retryEligible ? allocated : null,
    paths: changes, batchPaths: codePaths(git, released, head) };
  if (!write || !plan.next) return plan;
  if (git('status', '--porcelain=v1', '--untracked-files=all').trim()) throw new Error('Write needs a clean release worktree');
  const updated = renderVersions(current, version, plan.next);
  const original = versionPaths.map(path => readFileSync(join(root, path)));
  if (git('rev-parse', '--verify', 'HEAD^{commit}').trim() !== head ||
      git('status', '--porcelain=v1', '--untracked-files=all').trim()) {
    throw new Error('Checkout changed before release write');
  }
  const paths = versionPaths.map(path => join(root, path));
  const prepared = updated.map((contents, i) => {
    const eol = original[i].includes(Buffer.from('\r\n')) ? '\r\n' : '\n';
    return contents.replace(/\r?\n/gu, eol);
  });
  writeVersionFiles(paths, original, prepared);
  return plan;
}

// Read-only promotion gate. CI and provider receipts remain separate prerequisites.
export function verifyReleaseCandidate(root, released, candidate, cutover) {
  const git = gitAt(root);
  if (!oid.test(released) || !oid.test(candidate)) throw new Error('Use full immutable commit IDs');
  const [commit, parent, ...extra] = git('rev-list', '--parents', '-n1', candidate).trim().split(' ');
  if (commit !== candidate || !parent || extra.length) throw new Error('Expected one squash release commit');
  const plan = releasePlan(root, released, parent, false, candidate, cutover);
  if (!plan.next) throw new Error('No releasable changes in the batch');
  verifyVersionStep(git, parent, candidate, plan.version, plan.next);
  return { ...plan, candidate };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const [released, head, ...options] = process.argv.slice(2);
    let mode;
    let cutover;
    for (let i = 0; i < options.length; i++) {
      const option = options[i];
      if ((option === '--write' || option === '--verify') && !mode) mode = option;
      else if (option === '--cutover' && !cutover && oid.test(options[i + 1] ?? '')) cutover = options[++i];
      else throw new Error('Unknown, repeated or incomplete release option');
    }
    if (!released || !head) {
      throw new Error('Usage: node scripts/prepare-release.mjs RELEASED_SHA HEAD_SHA [--write|--verify] [--cutover SHA]');
    }
    const result = mode === '--verify' ? verifyReleaseCandidate(process.cwd(), released, head, cutover)
      : releasePlan(process.cwd(), released, head, mode === '--write', head, cutover);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
