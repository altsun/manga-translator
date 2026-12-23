// One-time isolated trial; fixed inputs, no production or generic writer mode.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hook, pushArgs, pushEnvironment, verifyApprovedContext,
  verifyInstallation } from './release-rehearsal-app-write.mjs';

export const target = 'refs/heads/release-ruleset-rehearsal-20261223';
const repo = 'altsun/manga-translator';
const repositoryId = 1469579118;
const url = 'https://github.com/altsun/manga-translator.git';
const controller = 'release-rehearsal-20261223';
const name = 'Unit, verification, and static build';
const seed = { sha: 'e11cae145f6131ea6f9a9f4c2d1c98623d63436c', run: 51265012304, attempt: 1, job: 158355916307 };
const advance = { sha: 'a15c7b3c1b50c5e19a058772a2f3f0aa52d27d7d', run: 51267761530, attempt: 1, job: 158364928039 };
const negative = { sha: '1eb3ea7bccfa0e1c787a35d05a72185af8046cfa', tree: '6c41ca94759159bfa5e510ca6ff393f970a11d5b' };
const negativePath = 'verification/sandbox-ruleset-rehearsal/untested-control.txt';
const hash = /^[a-f0-9]{40}$/u;
const pos = x => Number.isSafeInteger(x) && x > 0;
const require = (ok, reason) => { if (!ok) throw new Error(reason); };
const list = (x, expected) => Array.isArray(x) && x.length === expected.length && expected.every(v => x.includes(v));
const done = x => x?.status === 'completed' && x.conclusion === 'success';

function exactMillis(value) {
  if (typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(value)) return NaN;
  return Date.parse(value);
}

export function verifyRules(writer, integrity) {
  const scope = (r, id, when) => r?.id === id && r.source === repo &&
    r.source_type === 'Repository' && r.target === 'branch' && r.enforcement === 'active' &&
    exactMillis(r.updated_at) === exactMillis(when) &&
    list(r.conditions?.ref_name?.include, [target]) && list(r.conditions?.ref_name?.exclude, []);
  const kinds = (r, types) => Array.isArray(r.rules) && list(r.rules.map(x => x?.type), types);
  const params = (r, type) => r.rules.find(x => x.type === type).parameters;
  require(scope(writer, 30298598, '2026-12-23T14:06:30.152+07:00') &&
    kinds(writer, ['creation', 'update']) &&
    params(writer, 'update')?.update_allows_fetch_and_merge === false,
  'Writer rule changed or is not independently visible');
  require(scope(integrity, 30298496, '2026-12-23T14:05:02.919+07:00') &&
    kinds(integrity, ['deletion', 'non_fast_forward', 'required_status_checks']),
  'Integrity rule changed or is not independently visible');
  const p = params(integrity, 'required_status_checks');
  require(p?.strict_required_status_checks_policy === false && p.do_not_enforce_on_create === false &&
    Array.isArray(p.required_status_checks) && p.required_status_checks.length === 1 &&
    p.required_status_checks[0]?.context === name && p.required_status_checks[0]?.integration_id === 15368,
  'Required creation/update status source changed');
  // REST may omit bypass fields for the read token. Never interpret omission
  // as empty; protected owner approval covers the exact full audited snapshot.
  const writerVisible = Object.hasOwn(writer, 'bypass_actors');
  const integrityVisible = Object.hasOwn(integrity, 'bypass_actors');
  if (writerVisible) {
    const actors = writer.bypass_actors;
    require(Array.isArray(actors) && actors.length === 1 && actors[0]?.actor_id === 6354500 &&
      actors[0]?.actor_type === 'Integration' && actors[0]?.bypass_mode === 'always',
    'Writer authorization differs from audited snapshot');
  }
  if (integrityVisible) require(list(integrity.bypass_actors, []), 'Integrity bypass differs from audited snapshot');
  return writerVisible && integrityVisible ? 'both-visible' : 'owner-audited-bypass-visible-fields-rechecked';
}

export function verifyEffectiveRules(rows) {
  const expected = ['30298598:creation', '30298598:update', '30298496:deletion',
    '30298496:non_fast_forward', '30298496:required_status_checks'];
  require(Array.isArray(rows) && list(rows.map(row => `${row?.ruleset_id}:${row?.type}`), expected),
    'Unexpected or incomplete active rules on the sandbox target');
}

export function verifyHistoricalPush(expected, before, jobs, after, check) {
  const latest = rows => {
    const runs = rows?.workflow_runs;
    require(Array.isArray(runs) && rows.total_count === runs.length && runs.length > 0 && runs.length <= 100,
      'Historical exact push listing incomplete');
    const numbers = new Set();
    const ids = new Set();
    for (const r of runs) {
      require(pos(r?.id) && pos(r.run_number) && pos(r.run_attempt) &&
        !numbers.has(r.run_number) && !ids.has(r.id) && r.repository?.id === repositoryId &&
        r.head_repository?.id === repositoryId && r.workflow_id === 452272213 &&
        r.path === '.github/workflows/ci.yml' && r.event === 'push' &&
        r.head_branch === 'fork-main' && r.head_sha === expected.sha, 'Historical workflow scope differs');
      numbers.add(r.run_number); ids.add(r.id);
    }
    return runs.reduce((hi, r) => hi.run_number > r.run_number ? hi : r);
  };
  const first = latest(before), last = latest(after);
  require(done(first) && done(last) && first.id === expected.run && last.id === first.id &&
    first.run_number === last.run_number && first.run_attempt === expected.attempt &&
    last.run_attempt === first.run_attempt, 'Pinned historical CI attempt changed');
  const j = jobs?.jobs?.[0];
  require(jobs?.total_count === 1 && Array.isArray(jobs.jobs) && jobs.jobs.length === 1 &&
    j?.id === expected.job && j.run_id === expected.run && j.run_attempt === expected.attempt &&
    j.name === name && j.head_sha === expected.sha && done(j), 'Pinned build job changed');
  require(pos(check?.id) && j.check_run_url === `https://api.github.com/repos/${repo}/check-runs/${check.id}` &&
    check.app?.id === 15368 && check.name === name && check.head_sha === expected.sha && done(check),
  'Expected exact GitHub Actions check receipt');
}

export function noChecks(checks, statuses) {
  require(checks?.total_count === 0 && list(checks.check_runs, []) &&
    statuses?.total_count === 0 && list(statuses.statuses, []), 'Negative has check/status evidence or missing receipt');
}

export function verifyNegativeFixture(raw) {
  const records = typeof raw === 'string' ? raw.split('\0') : [];
  const addition = records.length === 3 && records[2] === '' &&
    /^:000000 100644 0{40} ([a-f0-9]{40}) A$/u.exec(records[0]);
  require(addition && addition[1] !== '0'.repeat(40) && records[1] === negativePath,
    'Pinned negative fixture must be exactly one added non-executable regular file at its approved path');
}

export function verifyExpectedDenial(result, refAfter) {
  // Do not print the server response. An authorization/transport/hook error
  // is not evidence, even when the branch did not move.
  const stderr = typeof result?.stderr === 'string' ? result.stderr.split(/\r?\n/u) : [];
  const headers = stderr.filter(line => /^remote:[ \t]*error:/iu.test(line));
  const violations = stderr.filter(line => /^remote:[ \t]*-[ \t]+/u.test(line));
  const records = typeof result?.stdout === 'string'
    ? result.stdout.split(/\r?\n/u).filter(line => line.includes('\t')) : [];
  const fields = records.length === 1 ? records[0].split('\t') : [];
  require(result?.status === 1 && !result.error && result.signal === null &&
    headers.length === 1 &&
    /^remote:[ \t]*error:[ \t]*GH013: Repository rule violations found for refs\/heads\/release-ruleset-rehearsal-20261223[.!:]?[ \t]*$/u.test(headers[0]) &&
    violations.length === 1 &&
    /^remote:[ \t]*-[ \t]+Required status check "Unit, verification, and static build" is expected\.[ \t]*$/u.test(violations[0]) &&
    fields.length === 3 && fields[0] === '!' && fields[1] === `${negative.sha}:${target}` &&
    /^\[remote rejected\](?: \(push declined due to repository rule violations\))?$/u.test(fields[2]) &&
    refAfter === advance.sha, 'Negative did not prove exact required-check denial on unchanged sandbox ref');
}

function command(program, args, options) {
  const p = spawnSync(program, args, { encoding: 'utf8', timeout: 20000, maxBuffer: 2 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'], ...options });
  require(p.status === 0 && !p.error, `${program} failed; inspect this isolated trial before any new action`);
  return p.stdout;
}

function execute() {
  const probe = process.argv.length === 3 && process.argv[2] === '--check';
  require(probe || process.argv.length === 2, 'No argument except --check');
  const readToken = process.env.REHEARSAL_CI_TOKEN, app = process.env.GH_TOKEN;
  require(readToken && (probe || app), 'Missing protected credentials');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(GIT_|GH_|GITHUB_TOKEN$|REHEARSAL_CI_TOKEN$)/iu.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull,
    GIT_OPTIONAL_LOCKS: '0', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' });
  const git = (args, options = { env }) => command('git', args, options);
  const checkout = git(['rev-parse', '--verify', 'HEAD']).trim();
  verifyApprovedContext(process.env, checkout);
  const gh = (path, token = readToken) => JSON.parse(command('gh', ['api', '--hostname', 'github.com',
    '--method', 'GET', '-H', 'Cache-Control: no-cache', path], {
    env: { ...env, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_TOKEN: token },
  }));
  const api = `repos/${repo}`;
  const gitAuth = token => ({ ...env, GIT_CONFIG_COUNT: '4',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
    GIT_CONFIG_KEY_1: 'http.followRedirects', GIT_CONFIG_VALUE_1: 'false',
    GIT_CONFIG_KEY_2: 'protocol.allow', GIT_CONFIG_VALUE_2: 'never',
    GIT_CONFIG_KEY_3: 'protocol.https.allow', GIT_CONFIG_VALUE_3: 'always',
  });
  const readGit = args => git(args, { env: gitAuth(readToken) });
  const advertised = () => {
    const line = readGit(['ls-remote', '--heads', '--', url, target]).trim();
    if (!line) return null;
    const [sha, ref, ...extra] = line.split(/\s+/u);
    require(hash.test(sha) && ref === target && !extra.length, 'Ambiguous sandbox-ref observation');
    return sha;
  };
  const pins = expected => {
    const path = `${api}/actions/workflows/452272213/runs?branch=fork-main&event=push&head_sha=${expected.sha}&per_page=100`;
    const before = gh(path);
    const jobs = gh(`${api}/actions/runs/${expected.run}/attempts/${expected.attempt}/jobs?per_page=100`);
    const checkPath = jobs?.jobs?.[0]?.check_run_url;
    const id = typeof checkPath === 'string' && /^https:\/\/api\.github\.com\/repos\/altsun\/manga-translator\/check-runs\/([1-9][0-9]*)$/u.exec(checkPath)?.[1];
    require(id, 'Exact attempt job omitted official check run URL');
    const check = gh(`${api}/check-runs/${id}`);
    verifyHistoricalPush(expected, before, jobs, gh(path), check);
  };
  const scopes = expected => {
    const repository = gh(api);
    require(repository?.id === repositoryId && repository.full_name === repo,
      'Unexpected GitHub repository');
    const a = gh(`${api}/branches/fork-main`), c = gh(`${api}/branches/${controller}`);
    require(a?.name === 'fork-main' && a.commit?.sha === advance.sha &&
      c?.name === controller && c.commit?.sha === checkout, 'Controller or fork-main tip changed');
    const rules = verifyRules(gh(`${api}/rulesets/30298598`), gh(`${api}/rulesets/30298496`));
    verifyEffectiveRules(gh(`${api}/rules/branches/release-ruleset-rehearsal-20261223?per_page=100`));
    require(advertised() === expected, 'Sandbox ref changed or unknown');
    return rules;
  };
  const emptyNegative = () => noChecks(gh(`${api}/commits/${negative.sha}/check-runs?filter=all&per_page=100`),
    gh(`${api}/commits/${negative.sha}/status?per_page=100`));

  const before = scopes(null);
  pins(seed);
  pins(advance);
  emptyNegative();
  if (probe) { console.log(JSON.stringify({ sandboxPreflight: 'read-only', rules: before })); return; }
  verifyInstallation(process.env, gh('installation/repositories?per_page=100', app));

  const temp = mkdtempSync(join(tmpdir(), 'manga-ruleset-controller-'));
  let attempted = false;
  try {
    const bare = join(temp, 'objects.git'), hooks = join(temp, 'hooks');
    mkdirSync(hooks, { mode: 0o700 });
    writeFileSync(join(hooks, 'pre-push'), hook, { mode: 0o700, flag: 'wx' });
    git(['init', '--bare', bare]);
    const bareRead = args => git(args, { env: gitAuth(readToken), cwd: bare });
    const local = args => git(args, { env, cwd: bare });
    bareRead(['fetch', '--no-tags', '--no-recurse-submodules', '--', url, 'refs/heads/fork-main:refs/heads/approved-main', negative.sha]);
    require(local(['rev-parse', `${negative.sha}^{tree}`]).trim() === negative.tree &&
      local(['show', '-s', '--format=%P', negative.sha]).trim() === advance.sha,
    'Approved negative object unavailable or changed');
    require(local(['rev-parse', 'refs/heads/approved-main']).trim() === advance.sha &&
      local(['rev-parse', `${advance.sha}^{commit}`]).trim() === advance.sha &&
      local(['rev-parse', `${seed.sha}^{commit}`]).trim() === seed.sha,
    'Approved positives unavailable');
    local(['merge-base', '--is-ancestor', seed.sha, advance.sha]);
    verifyNegativeFixture(local(['diff', '--raw', '-z', '--abbrev=40', '--no-ext-diff',
      '--no-renames', advance.sha, negative.sha, '--']));

    const push = (oldOid, newOid) => {
      attempted = true;
      return spawnSync('git', pushArgs(hooks, url, newOid, target), {
        env: pushEnvironment(gitAuth(app), { url, oldOid, newOid, ref: target }), cwd: bare,
        encoding: 'utf8', timeout: 20000, maxBuffer: 2 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
      });
    };
    const ok = result => require(result.status === 0 && !result.error, 'Sandbox positive Git update not confirmed');
    pins(seed); scopes(null);
    ok(push('0'.repeat(40), seed.sha));
    const seedRules = scopes(seed.sha);
    console.log(JSON.stringify({ sandboxSeed: seed.sha, historicalPush: seed.run, rules: seedRules }));
    pins(advance); scopes(seed.sha);
    ok(push(seed.sha, advance.sha));
    const advanceRules = scopes(advance.sha);
    console.log(JSON.stringify({ sandboxFastForward: advance.sha, historicalPush: advance.run, rules: advanceRules }));
    emptyNegative(); scopes(advance.sha);
    const refused = push(advance.sha, negative.sha);
    verifyExpectedDenial(refused, advertised());
    emptyNegative(); scopes(advance.sha);
    console.log(JSON.stringify({ sandboxNegative: negative.sha, result: 'required-check-denied', unchanged: advance.sha }));
  } catch (error) {
    if (attempted) throw new Error(`Sandbox trial stopped after a ref attempt; inspect sandbox ref before any action (${error.message})`);
    throw error;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try { execute(); }
  catch (error) {
    console.error(error instanceof SyntaxError ? 'Invalid API response' : error.message);
    process.exitCode = 1;
  }
}
