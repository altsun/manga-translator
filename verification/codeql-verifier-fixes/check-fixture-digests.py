"""Independent SHA256 provenance of fixed public workflow byte fixtures."""
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PINS = {
    "verification/release-auto-publisher/automatic-before-receipt.fixture.txt": "5c1a71f77cd52f140c9a4f7558b21235f51125b8261a5a374344b99c1109130e",
    "verification/release-github-releases/original-release-with-receipt.staged.yml": "c65bf1bdf0f9cd3e69533d923e47b729affbdcebbf386100a8e3457a93703848",
    ".github/workflows/release-attestation.yml": "c65bf1bdf0f9cd3e69533d923e47b729affbdcebbf386100a8e3457a93703848",
}


def check(raw, expected):
    # Public UTF8 source bytes; Git for Windows may convert LF to CRLF.
    if sha256(raw.replace(b"\r\n", b"\n")).hexdigest() != expected:
        raise ValueError("public workflow fixture content drift")


def main():
    positives = negatives = 0
    for path, expected in PINS.items():
        raw = (ROOT / path).read_bytes()
        check(raw, expected)
        check(raw.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"), expected)
        positives += 2
        for changed in (raw + b" ", b" " + raw, raw.replace(b"\n", b"", 1)):
            try:
                check(changed, expected)
            except ValueError:
                negatives += 1
            else:
                raise ValueError("content drift accepted")
    source = Path(__file__).read_text(encoding="utf8")
    anchor = 'if sha256(raw.replace(b"\\r\\n", b"\\n")).hexdigest() != expected:'
    if source.count(anchor) != 1:
        raise ValueError("digest omission anchor drift")
    ns = {"__name__": "fixture_mutant", "__file__": __file__}
    exec(compile(source.replace(anchor, "if False:", 1), "<fixture-omission>", "exec"), ns)
    sample = (ROOT / next(iter(PINS))).read_bytes()
    expected = next(iter(PINS.values()))
    ns["check"](sample, expected)
    ns["check"](sample + b" ", expected)  # actual omitted guard admits drift
    print(f"{positives} exact fixture positives; {negatives} byte-drift refusals; 1 nonvacuous omission mutant; FP/FN 0")


if __name__ == "__main__":
    main()
