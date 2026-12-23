"""Offline policy verification; requires PyYAML. No live provider inference."""
from itertools import product
from pathlib import Path
import yaml

TEXT = (Path(__file__).resolve().parents[2] / '.github/workflows/release-rehearsal.yml').read_text()
SCOPE = "github.repository == 'altsun/manga-translator' && github.event_name == 'push' && github.ref == 'refs/heads/release-rehearsal-20261223'"
COMMANDS = ['node verification/release-preflight/check.mjs', 'node verification/release-promotion/check.mjs', 'node verification/release-promotion/check-mutations.mjs']
def check(ok):
    if not ok:
        raise ValueError('sandbox workflow policy mismatch')
def validate(text):
    p = yaml.safe_load(text)
    check(p['on'] == {'push': {'branches': ['release-rehearsal-20261223']}})
    check(p['permissions'] == {'contents': 'read'} and set(p['jobs']) == {'verify', 'protected-approval'})
    a, b = p['jobs']['verify'], p['jobs']['protected-approval']
    check(a['if'] == b['if'] == SCOPE and 'permissions' not in a and 'environment' not in a)
    check(b['needs'] == 'verify' and b['environment'] == 'manga-release-rehearsal' and b['permissions'] == {})
    check(a['steps'][0]['with'] == {'persist-credentials': False})
    check([s['uses'] for s in a['steps'][:2]] == [
        'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
        'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38'])
    check([s['run'] for s in a['steps'][2:]] == COMMANDS)
    check(len(b['steps']) == 1 and b['steps'][0]['run'] ==
        "printf '%s\\n' 'Sandbox approval completed; no credential or deployment was attempted.'")
    check('secrets.' not in text)
def modeled(repo, event, ref, verified, approved):
    return repo == 'altsun/manga-translator' and event == 'push' and ref == 'refs/heads/release-rehearsal-20261223' and verified and approved
validate(TEXT)
worlds = list(product(['altsun/manga-translator', 'other/repo'], ['push', 'pull_request'],
    ['refs/heads/release-rehearsal-20261223', 'refs/heads/fork-main'], [False, True], [False, True]))
check([w for w in worlds if modeled(*w)] ==
    [('altsun/manga-translator', 'push', 'refs/heads/release-rehearsal-20261223', True, True)])
for old, new in [('contents: read', 'contents: write'), ('branches: [release-rehearsal-20261223]', 'branches: [fork-main]'),
    ('environment: manga-release-rehearsal', 'environment: manga-release'), ('needs: verify', 'needs: other')]:
    check(TEXT.count(old) == 1)
    try:
        validate(TEXT.replace(old, new))
    except (ValueError, KeyError):
        continue
    raise ValueError('invalid control admitted')
print('32 modeled approval worlds; 4 targeted workflow controls rejected.')
