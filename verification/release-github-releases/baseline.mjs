// Derive the exact previous version-only release baseline from checked-out Git
// first-parent history. This runs after the existing artifact-first release
// workflow may already have published the new source to the public origin, so
// post-publish public stamps cannot identify the prior baseline. No network,
// credential, provider call or source execution occurs here.
import { spawnSync } from 'node:child_process';
import {
  closeSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const VERSION_PATHS = Object.freeze(['package.json', 'package-lock.json', 'src/version.js']);
const SHA1 = /^(?!0{40}$)[a-f0-9]{40}$/u;
const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u;
const APP_VERSION = /^export const APP_VERSION = "([^"]+)";\r?\n?$/u;
const need = (ok, message) => { if (!ok) throw Error(message); };

export function parseStableVersion(contents) {
  need(Array.isArray(contents) && contents.length === 3, 'Missing version metadata');
  const pkg = JSON.parse(contents[0]);
  const lock = JSON.parse(contents[1]);
  const version = pkg.version;
  need(typeof version === 'string' && SEMVER.test(version) &&
    lock.version === version && lock.packages?.['']?.version === version &&
    APP_VERSION.exec(contents[2])?.[1] === version,
  'Inconsistent release version metadata');
  return version;
}

function nextPatch(version) {
  const match = SEMVER.exec(version);
  need(match !== null, 'Expected stable SemVer version');
  return `${match[1]}.${match[2]}.${BigInt(match[3]) + 1n}`;
}

function renderVersions(current, version, next) {
  const versionField = /("version"\s*:\s*")([^"]+)(")/gu;
  const replace = (before, count) => {
    let edits = 0;
    const after = before.replace(versionField, (whole, start, value, end) => {
      if (edits >= count) return whole;
      need(value === version, 'Unexpected position of a version field');
      edits += 1;
      return start + next + end;
    });
    need(edits === count, 'Missing version field');
    return after;
  };
  const updated = [replace(current[0], 1), replace(current[1], 2),
    current[2].replace(APP_VERSION, value => value.replace(`"${version}"`, `"${next}"`))];
  need(parseStableVersion(updated) === next, 'Version rewrite did not verify');
  return updated;
}

function* previousAllocations({ root, sourceSha, gitBinary = 'git' } = {}) {
  need(typeof root === 'string' && root.length > 0 &&
    typeof sourceSha === 'string' && SHA1.test(sourceSha),
  'Invalid exact baseline source input');
  const directory = mkdtempSync(join(tmpdir(), 'manga-github-release-baseline-'));
  try {
    const empty = join(directory, 'empty');
    writeFileSync(empty, '', { flag: 'wx' });
    const env = Object.fromEntries(Object.entries(process.env)
      .filter(([key]) => /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TMPDIR|TEMP|TMP)$/iu.test(key)));
    Object.assign(env, {
      HOME: directory,
      USERPROFILE: directory,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: empty,
      GIT_OPTIONAL_LOCKS: '0',
      GIT_NO_REPLACE_OBJECTS: '1',
    });
    let command = 0;
    const git = (...args) => {
      const output = join(directory, `git-output-${command++}`);
      const fd = openSync(output, 'w');
      let result;
      try {
        result = spawnSync(gitBinary, [
          '--no-replace-objects', '-c', 'core.fsmonitor=false', '-C', root, ...args,
        ], {
          env, timeout: 30000, windowsHide: true,
          stdio: ['ignore', fd, 'ignore'],
        });
      } finally {
        closeSync(fd);
      }
      if (result.error || result.status !== 0 || statSync(output).size > 8 * 1024 * 1024) {
        throw Error('Exact Git baseline command failed');
      }
      return readFileSync(output, 'utf8');
    };
    const strip = text => text.replace(/\r?\n$/u, '');
    need(strip(git('rev-parse', '--verify', 'HEAD^{commit}')) === sourceSha,
      'Checkout source does not match expected baseline source');
    const commits = git('rev-list', '--first-parent', '--max-count=129', sourceSha)
      .split('\n').filter(Boolean);
    need(commits[0] === sourceSha && commits.length >= 2,
      'Missing bounded previous release history');
    const paths = [...VERSION_PATHS].sort();
    const readVersions = rev => VERSION_PATHS.map(path => git('show', `${rev}:${path}`));
    for (const commit of commits.slice(1)) {
      const lineage = strip(git('rev-list', '--parents', '-n1', commit)).split(' ');
      if (lineage[0] !== commit || !lineage[1]) continue;
      const parent = lineage[1];
      const touched = git('diff', '--no-ext-diff', '--name-only', '--no-renames',
        '-z', parent, commit, '--', ...VERSION_PATHS).split('\0').filter(Boolean);
      if (!touched.length) continue;
      need(lineage.length === 2, 'Previous version commit must be one squash commit');
      const changed = git('diff', '--no-ext-diff', '--name-only', '--no-renames',
        '-z', parent, commit, '--').split('\0').filter(Boolean).sort();
      need(JSON.stringify(changed) === JSON.stringify(paths),
        'Previous release commit must change exactly the three version files');
      need(!git('diff', '--summary', '--no-ext-diff', '--no-renames', parent, commit, '--').trim(),
        'Previous release commit must not change file modes');
      const parentVersions = readVersions(parent);
      const currentVersions = readVersions(commit);
      const parentVersion = parseStableVersion(parentVersions);
      const version = parseStableVersion(currentVersions);
      const subject = strip(git('show', '-s', '--format=%s', commit));
      need(subject === `chore(release): bump version to ${version}`,
        'Previous release commit has unexpected subject');
      const expected = renderVersions(parentVersions, parentVersion, nextPatch(parentVersion));
      need(expected.every((value, index) => currentVersions[index] === value),
        'Previous release commit changed more than the expected version fields');
      yield Object.freeze({ sha: commit, version });
    }
    return;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

// Compatibility: this is allocation history only, never publication evidence.
export function readPreviousReleaseBaseline(options) {
  for (const candidate of previousAllocations(options)) return candidate;
  throw Error('Previous version-only release commit was not found in the bounded window');
}

const repoPath = '/repos/altsun/manga-translator';
const repoId = 1469579118;
const workflowPath = '.github/workflows/release-attestation.yml';
const id = value => Number.isSafeInteger(value) && value > 0;
const unsuccessful = new Set(['failure', 'cancelled', 'timed_out', 'skipped']);
const stable = value => JSON.stringify(value);

// Last successful original workflow is a historical observation, NOT the
// previously served Pages deployment. No inference about rollback or public
// origin is made. Unknown/incomplete/ambiguous evidence stops the traversal.
export async function readLastSuccessfulReleaseBaseline(options, get) {
  need(typeof get === 'function', 'Missing fixed release history reader');
  const workflow = await get(repoPath+'/actions/workflows/release-attestation.yml');
  need(id(workflow?.id) && workflow.path === workflowPath && workflow.state === 'active',
    'Unknown historical release workflow');
  let count = 0;
  for (const candidate of previousAllocations(options)) {
    need(++count <= 16, 'Historical release observation bound exceeded');
    const path = repoPath+'/actions/runs?head_sha='+candidate.sha+'&event=push&per_page=100';
    const census = async () => {
      const envelope = await get(path);
      const rows = envelope?.workflow_runs;
      need(Array.isArray(rows) && rows.length <= 100 && rows.length === envelope.total_count,
        'Incomplete historical release run census');
      const seen = new Set();
      for (const row of rows) {
        need(id(row?.id) && !seen.has(row.id) && id(row.workflow_id) &&
          row.repository?.id === repoId && row.head_repository?.id === repoId &&
          row.head_sha === candidate.sha && row.head_branch === 'fork-main' && row.event === 'push',
        'Historical run identity mismatch');
        seen.add(row.id);
        need((row.workflow_id === workflow.id) === (row.path === workflowPath),
          'Historical release workflow identity mismatch');
      }
      return rows.filter(row => row.workflow_id === workflow.id)
        .map(row => ({id:row.id,attempt:row.run_attempt,status:row.status,conclusion:row.conclusion}));
    };
    const before = await census();
    need(before.length === 1 && before[0].attempt === 1, 'Unknown or ambiguous historical release attempt');
    const run = before[0];
    need(run.status === 'completed' && (run.conclusion === 'success' || unsuccessful.has(run.conclusion)),
      'Historical release outcome unknown');
    const jobs = await get(repoPath+'/actions/runs/'+run.id+'/attempts/1/jobs?per_page=100');
    need(Array.isArray(jobs?.jobs) && jobs.jobs.length === 3 && jobs.total_count === 3,
      'Incomplete historical release jobs');
    const names = new Set(), ids = new Set();
    for(const row of jobs.jobs) {
      need(id(row?.id) && !ids.has(row.id) && ['build','attest','publish'].includes(row.name) &&
        !names.has(row.name) && row.run_id === run.id && row.run_attempt === 1 &&
        row.head_sha === candidate.sha && row.status === 'completed' &&
        (row.conclusion === 'success' || unsuccessful.has(row.conclusion)), 'Historical job identity/outcome mismatch');
      ids.add(row.id);names.add(row.name);
    }
    const allSuccess = jobs.jobs.every(row => row.conclusion === 'success');
    const publish = jobs.jobs.find(row=>row.name==='publish');
    need((run.conclusion === 'success') === allSuccess &&
      (allSuccess || publish.conclusion !== 'success'), 'Historical run and job outcome disagreement');
    need(stable(await census()) === stable(before), 'Historical release census changed');
    if (allSuccess) return Object.freeze({...candidate, runId:run.id,
      publishJobId:publish.id, evidence:'last-successful-original-workflow', servedBaselineVerified:false});
  }
  throw Error('No exact successful historical release within bounded window');
}
