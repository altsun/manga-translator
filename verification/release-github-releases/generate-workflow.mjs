// Deterministic staged workflow generator. The generated file deliberately
// lives outside .github/workflows until a separately approved activation.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { HANDOFF_ENV_KEYS } from './hosted-lib.mjs';

const e = value => '$' + '{{ ' + value + ' }}';

const CHECKOUT = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
const SETUP_NODE = 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38';
const DOWNLOAD_ARTIFACT = 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333';
const SOURCE_WORKFLOW_NAME = 'Release artifact provenance (automatic candidate)';

const GUARD = [
  "      github.event_name == 'workflow_run' && github.event.action == 'completed' &&",
  "      github.repository_id == '1469579118' && github.event.repository.private == false &&",
  "      github.event.workflow_run.event == 'push' && github.event.workflow_run.head_branch == 'fork-main' &&",
  "      github.event.workflow_run.head_repository.id == '1469579118' &&",
  "      github.event.workflow_run.path == '.github/workflows/release-attestation.yml' &&",
  "      github.event.workflow_run.run_attempt == 1 &&",
  "      github.event.workflow_run.conclusion == 'success' &&",
  "      vars.MANGA_RELEASE_GITHUB_RELEASE_ENABLED == 'true'",
].join('\n');

const OUTPUTS = [
  ['source-sha', 'source_sha'], ['source-tree', 'source_tree'], ['version', 'version'],
  ['baseline-sha', 'baseline_sha'], ['baseline-version', 'baseline_version'],
  ['release-run-id', 'release_run_id'], ['release-attempt', 'release_attempt'],
  ['artifact-id', 'artifact_id'], ['transport-sha', 'transport_sha'],
  ['build-job-id', 'build_job_id'], ['signer-job-id', 'signer_job_id'],
  ['publish-job-id', 'publish_job_id'],
  ['ubuntu-run', 'ubuntu_run'], ['ubuntu-attempt', 'ubuntu_attempt'], ['ubuntu-job', 'ubuntu_job'],
  ['windows-run', 'windows_run'], ['windows-attempt', 'windows_attempt'], ['windows-job', 'windows_job'],
];

const HANDOFF_ENV = HANDOFF_ENV_KEYS.map(key =>
  '          HANDOFF_' + key.toUpperCase().replaceAll('-', '_') + ': ' +
  e('needs.prepare.outputs.' + key.replaceAll('-', '_')));

export function generateWorkflow() {
  const lines = [
    '# Generated: node verification/release-github-releases/generate-workflow.mjs',
    '# Staged candidate only. Not installed in .github/workflows and disabled by default.',
    'name: GitHub Release (staged candidate)',
    "'on':",
    '  workflow_run:',
    '    workflows: ["' + SOURCE_WORKFLOW_NAME + '"]',
    '    types: [completed]',
    '    branches: [fork-main]',
    'permissions:',
    '  contents: read',
    'concurrency:',
    '  group: manga-github-release',
    '  cancel-in-progress: false',
    'jobs:',
    '  prepare:',
    '    if: >-',
    GUARD,
    '    runs-on: ubuntu-24.04',
    '    timeout-minutes: 18',
    '    permissions:',
    '      contents: read',
    '      actions: read',
    '    outputs:',
    ...OUTPUTS.map(([key, out]) => '      ' + key + ': ' + e('steps.prepare.outputs.' + out)),
    '    steps:',
    '      - name: Check out exact original release commit',
    '        uses: ' + CHECKOUT,
    '        with:',
    '          ref: ' + e('github.event.workflow_run.head_sha'),
    '          persist-credentials: false',
    '          fetch-depth: 0',
    '      - name: Set up pinned Node for observation',
    '        uses: ' + SETUP_NODE,
    '        with:',
    "          node-version-file: '.node-version'",
    '          package-manager-cache: false',
    '      - name: Qualify exact version-only source, CI and artifact metadata',
    '        id: prepare',
    '        env:',
    '          GITHUB_TOKEN: ' + e('github.token'),
    '          MANGA_RELEASE_GITHUB_RELEASE_ENABLED: ' + e('vars.MANGA_RELEASE_GITHUB_RELEASE_ENABLED'),
    '          SOURCE_SHA: ' + e('github.event.workflow_run.head_sha'),
    '          ORIGINAL_RUN_ID: ' + e('github.event.workflow_run.id'),
    '        run: node verification/release-github-releases/prepare-github-release.mjs',
    '  publish:',
    '    needs: prepare',
    '    if: >-',
    "      needs.prepare.result == 'success' &&",
    GUARD,
    '    environment: manga-release-github-releases',
    '    runs-on: ubuntu-24.04',
    '    timeout-minutes: 18',
    '    permissions:',
    '      contents: write',
    '      actions: read',
    '      attestations: read',
    '    steps:',
    '      - name: Check out exact original release commit',
    '        uses: ' + CHECKOUT,
    '        with:',
    '          ref: ' + e('github.event.workflow_run.head_sha'),
    '          persist-credentials: false',
    '          fetch-depth: 0',
    '      - name: Set up pinned Node for publication',
    '        uses: ' + SETUP_NODE,
    '        with:',
    "          node-version-file: '.node-version'",
    '          package-manager-cache: false',
    '      - name: Credential-free pinned gh toolchain for attestation verification',
    '        run: |',
    '          python3 -B verification/release-auto-publisher/install-gh.py --target "$RUNNER_TEMP/manga-release-toolchain"',
    '          "$RUNNER_TEMP/manga-release-toolchain/gh_2.108.0_linux_amd64/bin/gh" --version',
    '      - name: Download exact original artifact without extraction',
    '        uses: ' + DOWNLOAD_ARTIFACT,
    '        with:',
    '          artifact-ids: ' + e('needs.prepare.outputs.artifact_id'),
    '          run-id: ' + e('github.event.workflow_run.id'),
    '          github-token: ' + e('github.token'),
    '          path: ' + e('runner.temp') + '/release-github-release-download',
    '          skip-decompress: true',
    '          digest-mismatch: error',
    '      - name: Verify exact source, CI, artifact and attestation; publish once or fail closed',
    '        env:',
    '          GITHUB_TOKEN: ' + e('github.token'),
    '          MANGA_RELEASE_GITHUB_RELEASE_ENABLED: ' + e('vars.MANGA_RELEASE_GITHUB_RELEASE_ENABLED'),
    '          MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED: ' +
      e('vars.MANGA_RELEASE_GITHUB_RELEASE_PRODUCTION_ENABLED'),
    '          SOURCE_SHA: ' + e('github.event.workflow_run.head_sha'),
    '          ORIGINAL_RUN_ID: ' + e('github.event.workflow_run.id'),
    ...HANDOFF_ENV,
    '        run: node verification/release-github-releases/publish-github-release.mjs',
    '',
  ];
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const target = new URL('./release-github-release.yml', import.meta.url);
  const expected = generateWorkflow();
  if (process.argv[2] === '--check') {
    if (readFileSync(target, 'utf8').replaceAll('\r\n', '\n') !== expected) {
      throw Error('Staged GitHub Release workflow generation drift');
    }
    console.log('Staged GitHub Release workflow exact; not installed or enabled');
  } else if (process.argv[2] === '--write') {
    if (process.argv.length !== 3) throw Error('Unexpected argument');
    writeFileSync(target, expected);
  } else {
    throw Error('Use --write or --check');
  }
}
