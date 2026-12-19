"""Finite table oracle for the local static file admission policy (no server)."""
import os
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from path_policy import served_file, exact_descendant

with TemporaryDirectory() as directory:
    root = Path(directory).resolve()
    fixture = root / 'fixture'
    fixture.mkdir()
    (fixture / 'page.png').write_bytes(b'fixture')
    (fixture / 'private.txt').write_bytes(b'fixture not intended for HTTP')
    for mode in ('active', 'bare', 'retained'):
        static = root / mode
        static.mkdir()
        (static / 'index.html').write_text(mode)
        (static / 'sub').mkdir()
        (static / 'sub' / 'entry.js').write_text(mode)
        # Independent literal allow/deny table; no production paths or HTTP.
        table = [
            ('/', static / 'index.html'),
            ('/index.html?cache=1', static / 'index.html'),
            ('/sub/entry.js', static / 'sub' / 'entry.js'),
            ('/fixture/page.png', fixture / 'page.png'),
            ('/fixture/private.txt', None),
            ('/fixture/clean.png', None),
            ('/sub', None),
            ('/missing.js', None),
            ('/non canonical', None),
            ('/sub//entry.js', None),
            ('/index.html#fragment', None),
            ('https://example.invalid/index.html', None),
        ]
        for path, expected in table:
            assert served_file(path, static, fixture) == expected, (mode, path)
        # A synthetic filesystem alias must not escape the selected root.
        alias = static / 'alias'
        if os.name == 'nt':
            subprocess.run(['node', '-e', "require('node:fs').symlinkSync(process.argv[1], process.argv[2], 'junction')",
                            str(fixture), str(alias)], check=True)
        else:
            alias.symlink_to(fixture, target_is_directory=True)
        assert (alias / 'private.txt').is_file()
        assert served_file('/alias/private.txt', static, fixture) is None
print('39 routing controls passed across three static roots')

# Abstract resolved components: no special filesystem setup or HTTP.
component_cases = [
    (('top', 'Release'), ('top', 'Release', 'index.html'), True),
    (('top', 'Release'), ('top', 'release', 'index.html'), False),
    (('top', 'Release'), ('top', 'Release2', 'index.html'), False),
    (('top', 'Release'), ('top', 'Release'), False),
    (('top', 'Release'), ('other', 'Release', 'index.html'), False),
    (('top', 'Release'), ('top', 'Release', 'folder', 'index.html'), True),
]
for parent, candidate, expected in component_cases:
    assert exact_descendant(parent, candidate) == expected
print('6 abstract component-identity cases passed')
