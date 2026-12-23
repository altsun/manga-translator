import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyCiReceipt } from './release-preflight.mjs';

const repo = 'altsun/manga-translator';
const repositoryId = 1469579118;
const controller = 'release-rehearsal-20261223';
const target = 'release-rehearsal-app-write-20261223';
const workflow = '.github/workflows/release-rehearsal.yml';
const origin = 'https://github.com/altsun/manga-translator.git';
const seed = 'd86dc1d774f100fb1e88b1378051e120bdfefe95';
const candidate = '5afaad0fb816299fc5002800ace8197937e98d4d';
const ciTuple = { runId: 51226245811, attempt: 1, jobId: 158228243295 };
const sha = /^[a-f0-9]{40}$/u;
const expect = (ok, reason) => { if (!ok) throw new Error(reason); };

export function verifyApprovedContext(env, checkout) {
  expect(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === repo &&
    env.GITHUB_REPOSITORY_ID === String(repositoryId) && env.GITHUB_EVENT_NAME === 'push' &&
    env.GITHUB_REF === `refs/heads/${controller}` && env.GITHUB_RUN_ATTEMPT === '1' &&
    env.GITHUB_WORKFLOW_REF === `${repo}/${workflow}@refs/heads/${controller}` &&
    typeof checkout === 'string' && sha.test(checkout) && env.GITHUB_SHA === checkout,
    'Wrong approved sandbox context');
}

export function verifyInstallation(env, installation) {
  expect(env.EXPECTED_APP_SLUG === 'altsun-manga-translator-release' &&
    env.EXPECTED_INSTALLATION_ID === '196332016' && installation?.total_count === 1 &&
    Array.isArray(installation.repositories) && installation.repositories.length === 1 && installation.repositories[0]?.id === repositoryId &&
    installation.repositories[0]?.full_name === repo, 'Wrong App installation or repository scope');
}

export function verifyRemoteSnapshot(snapshot, checkout, expectedTarget) {
  expect(snapshot.controller?.name === controller && snapshot.controller.commit?.sha === checkout,
    'Controller advanced since approval');
  expect(snapshot.target?.name === target && snapshot.target.commit?.sha === expectedTarget,
    'Sandbox target differs from expected revision');
  const actual = verifyCiReceipt(candidate, snapshot.ci);
  expect(Object.entries(ciTuple).every(([key, value]) => actual[key] === value),
    'Approved CI identity changed');
  return actual;
}

// Match the actual push advertisement, not a preceding independent GET.
// Git's receive-pack must then validate this advertised old OID server-side.
export const hook = `#!/bin/sh
set -eu
[ "$#" -eq 2 ] && [ "$2" = "$REHEARSAL_ORIGIN" ] || exit 1
IFS=' ' read -r local_ref local_oid remote_ref remote_oid unexpected || exit 1
[ "$local_ref" = "$REHEARSAL_CANDIDATE" ] &&
[ "$local_oid" = "$REHEARSAL_CANDIDATE" ] &&
[ "$remote_ref" = "$REHEARSAL_REF" ] &&
[ "$remote_oid" = "$REHEARSAL_SEED" ] && [ -z "$unexpected" ] || exit 1
more=
if IFS= read -r more || [ -n "$more" ]; then exit 1; fi
`;

export function pushEnvironment(base, { url, oldOid, newOid, ref }) {
  return { ...base, REHEARSAL_ORIGIN: url, REHEARSAL_SEED: oldOid,
    REHEARSAL_CANDIDATE: newOid, REHEARSAL_REF: ref };
}

export function pushArgs(hooks, url, newOid, ref) {
  return ['-c', `core.hooksPath=${hooks}`, 'push', '--porcelain', '--no-force',
    '--no-follow-tags', '--recurse-submodules=no', '--', url, `${newOid}:${ref}`];
}

function safeRun(program, args, env, cwd) {
  try {
    return execFileSync(program, args, { env, cwd, encoding: 'utf8', timeout: 20_000,
      maxBuffer: 2 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch {
    // Do not expose process arguments, subprocess diagnostics or credentials.
    throw new Error(`${program} command failed or timed out`);
  }
}

function run() {
  const probe = process.argv.length === 3 && process.argv[2] === '--check';
  expect(process.argv.length === 2 || probe, 'Expected no argument or --check');
  const token = process.env.GH_TOKEN;
  const ciToken = process.env.REHEARSAL_CI_TOKEN;
  expect(typeof ciToken === 'string' && ciToken.length > 0, 'Missing authorized read token');
  if (!probe) expect(typeof token === 'string' && token.length > 0, 'Missing protected App token');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(GIT_|GH_|GITHUB_TOKEN$|GHES_TOKEN$|REHEARSAL_CI_TOKEN$)/iu.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0', GIT_NO_REPLACE_OBJECTS: '1' });
  const checkout = safeRun('git', ['rev-parse', '--verify', 'HEAD'], env, process.cwd()).trim();
  verifyApprovedContext(process.env, checkout);
  const ghEnv = { ...env, GH_TOKEN: token, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1' };
  const api = (path, readOnly = true) => JSON.parse(safeRun('gh', ['api', '--hostname', 'github.com', '--method',
    'GET', '-H', 'Cache-Control: no-cache', path], readOnly ? { ...ghEnv, GH_TOKEN: ciToken } : ghEnv, process.cwd()));
  const path = `repos/${repo}`;
  const branch = name => api(`${path}/branches/${name}`);
  const runList = `${path}/actions/workflows/452272213/runs?branch=fork-main&event=push&head_sha=${candidate}&per_page=100`;
  const snapshot = () => ({
    ci: {
      runsBeforeJobs: api(runList),
      attemptJobs: api(`${path}/actions/runs/${ciTuple.runId}/attempts/${ciTuple.attempt}/jobs?per_page=100`),
      runsAfterJobs: api(runList),
      branch: branch('fork-main'),
    },
    controller: branch(controller),
    target: branch(target),
  });
  verifyRemoteSnapshot(snapshot(), checkout, seed);
  if (probe) {
    console.log('Current sandbox seed and exact approved CI identity verified; no write attempted.');
    return;
  }
  verifyInstallation(process.env, api('installation/repositories?per_page=100', false));
  const tmp = mkdtempSync(join(tmpdir(), 'manga-app-write-'));
  let attempted = false;
  try {
    const bare = join(tmp, 'objects.git');
    const hooks = join(tmp, 'hooks');
    mkdirSync(hooks, { mode: 0o700 });
    writeFileSync(join(hooks, 'pre-push'), hook, { mode: 0o700, flag: 'wx' });
    safeRun('git', ['init', '--bare', bare], env, tmp);
    const auth = credential => ({
      ...env, GIT_CONFIG_COUNT: '4',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
      GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${credential}`).toString('base64')}`,
      GIT_CONFIG_KEY_1: 'http.followRedirects', GIT_CONFIG_VALUE_1: 'false',
      GIT_CONFIG_KEY_2: 'protocol.allow', GIT_CONFIG_VALUE_2: 'never',
      GIT_CONFIG_KEY_3: 'protocol.https.allow', GIT_CONFIG_VALUE_3: 'always',
    });
    safeRun('git', ['fetch', '--no-tags', '--no-recurse-submodules', '--', origin,
      'refs/heads/fork-main'], auth(ciToken), bare);
    expect(safeRun('git', ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'], env, bare).trim() === candidate,
      'Fetched main disagrees with approved candidate');
    safeRun('git', ['merge-base', '--is-ancestor', seed, candidate], env, bare);
    verifyRemoteSnapshot(snapshot(), checkout, seed);

    const ref = `refs/heads/${target}`;
    attempted = true;
    safeRun('git', pushArgs(hooks, origin, candidate, ref),
      pushEnvironment(auth(token), { url: origin, oldOid: seed, newOid: candidate, ref }), bare);
    verifyRemoteSnapshot(snapshot(), checkout, candidate);
    console.log(JSON.stringify({ rehearsal: 'sandbox-only', old: seed, new: candidate, ref, ci: ciTuple }));
  } catch (error) {
    if (attempted) throw new Error('Sandbox receipt not confirmed after attempting update: inspect sandbox target before any retry');
    throw error;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { run(); }
  catch (error) {
    // JSON syntax errors may echo provider response fragments.
    console.error(error instanceof SyntaxError ? 'Invalid GitHub API response' : error.message);
    process.exitCode = 1;
  }
}
