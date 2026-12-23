"""Offline policy verification; requires PyYAML. No live provider inference."""
from itertools import product
from pathlib import Path
import yaml

TEXT = (Path(__file__).resolve().parents[2] / '.github/workflows/release-rehearsal.yml').read_text()
SCOPE = "github.repository == 'altsun/manga-translator' && github.event_name == 'push' && github.ref == 'refs/heads/release-rehearsal-20261223'"
COMMANDS = ['node verification/release-preflight/check.mjs', 'node verification/release-promotion/check.mjs',
            'node verification/release-promotion/check-mutations.mjs', 'node verification/release-app-write/check.mjs',
            'node verification/release-ruleset-controller/check.mjs']
SETUP = [
    {'uses': 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
     'with': {'persist-credentials': False}},
    {'uses': 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38',
     'with': {'node-version-file': '.node-version', 'package-manager-cache': False}},
]
CALL = 'node scripts/release-ruleset-controller.mjs'
READ = '${{ github.token }}'


def check(ok):
    if not ok:
        raise ValueError('sandbox workflow policy mismatch')


def validate(text):
    p = yaml.safe_load(text)
    check(p['on'] == {'push': {'branches': ['release-rehearsal-20261223']}})
    check(p['permissions'] == {'contents': 'read'} and set(p['jobs']) == {'verify', 'protected-approval'})
    a, b = p['jobs']['verify'], p['jobs']['protected-approval']
    check(a['if'] == b['if'] == SCOPE and 'permissions' not in a and 'environment' not in a)
    check(b['needs'] == 'verify' and b['environment'] == 'manga-release-rehearsal' and
          b['permissions'] == {'actions': 'read', 'contents': 'read'})
    check(a['steps'] == SETUP + [{'run': cmd} for cmd in COMMANDS])
    check(b['steps'][:2] == SETUP and len(b['steps']) == 5)
    probe, token, writer = b['steps'][2:]
    check(probe == {'name': 'Check independent rules and historical push CI without App credential',
                   'env': {'REHEARSAL_CI_TOKEN': READ}, 'run': CALL + ' --check'})
    check(token == {'name': 'Request dedicated sandbox exercise installation token', 'id': 'app',
          'uses': 'actions/create-github-app-token@acaece7d8da19e4b5d04e168913c70a76932682e',
          'with': {'app-id': '6354500', 'private-key': '${{ secrets.MANGA_RELEASE_APP_PRIVATE_KEY }}',
                   'owner': 'altsun', 'repositories': 'manga-translator', 'permission-contents': 'write',
                   'skip-token-revoke': False}})
    check(writer == {'name': 'Seed, advance and verify CI denial on the isolated ruleset ref',
          'env': {'GH_TOKEN': '${{ steps.app.outputs.token }}', 'REHEARSAL_CI_TOKEN': READ,
                  'EXPECTED_APP_SLUG': '${{ steps.app.outputs.app-slug }}',
                  'EXPECTED_INSTALLATION_ID': '${{ steps.app.outputs.installation-id }}'}, 'run': CALL})
    check(text.count('secrets.') == 1)


def modeled(repo, event, ref, verified, approved):
    return repo == 'altsun/manga-translator' and event == 'push' and ref == 'refs/heads/release-rehearsal-20261223' and verified and approved


validate(TEXT)
worlds = list(product(['altsun/manga-translator', 'other/repo'], ['push', 'pull_request'],
    ['refs/heads/release-rehearsal-20261223', 'refs/heads/fork-main'], [False, True], [False, True]))
check([w for w in worlds if modeled(*w)] ==
    [('altsun/manga-translator', 'push', 'refs/heads/release-rehearsal-20261223', True, True)])
for old, new in [('branches: [release-rehearsal-20261223]', 'branches: [fork-main]'),
                 ('environment: manga-release-rehearsal', 'environment: manga-release'),
                 ('needs: verify', 'needs: other'), ('actions: read', 'actions: write'),
                 ('permission-contents: write', 'permission-contents: read'),
                 ('owner: altsun', 'owner: other'), ('skip-token-revoke: false', 'skip-token-revoke: true'),
                 (CALL + ' --check', CALL), ('persist-credentials: false', 'persist-credentials: true')]:
    check(TEXT.count(old) >= 1)
    try:
        validate(TEXT.replace(old, new))
    except (ValueError, KeyError):
        continue
    raise ValueError('invalid control admitted')
print('32 modeled approval worlds; 9 targeted workflow controls rejected.')
