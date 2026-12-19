"""File admission for the local-only rollback verifier."""
import re
from pathlib import Path
from urllib.parse import urlsplit

_COMPONENT = re.compile(r"[A-Za-z0-9_@-][A-Za-z0-9_.@-]*\Z")
_FIXTURES = {"page.png", "clean.png"}

def exact_descendant(root, target):
    return len(target) > len(root) and target[:len(root)] == root

def served_file(request, static_root, fixture_root):
    """Admit a real file below its resolved root; never serve a directory."""
    try:
        url = urlsplit(request)
        if url.scheme or url.netloc or url.fragment or not url.path.startswith("/"):
            return None
        if url.path == "/":
            parts = ["index.html"]
        else:
            parts = url.path[1:].split("/")
        if any(not _COMPONENT.fullmatch(part) or part.endswith(".") for part in parts):
            return None
        root = static_root
        if parts[0] == "fixture":
            if len(parts) != 2 or parts[1] not in _FIXTURES:
                return None
            root, parts = fixture_root, parts[1:]
        root = Path(root).resolve(strict=True)
        target = root.joinpath(*parts).resolve(strict=True)
        # PureWindowsPath containment folds case. Resolved paths on a
        # case-sensitive volume must agree literally, and the ancestor
        # must be the same filesystem directory, not just the same spelling.
        if not exact_descendant(root.parts, target.parts):
            return None
        ancestor = Path(*target.parts[:len(root.parts)])
        return target if ancestor.samefile(root) and target.is_file() else None
    except (OSError, RuntimeError, ValueError):
        return None
