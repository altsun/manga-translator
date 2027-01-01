"""Offline verifier for a fixed synthetic benchmark; no third-party modules."""
import copy
import hashlib
import itertools
import json
import struct
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CORPUS_HASH = "b0e06614d2565d0aa41704acb0ee61d12cba07104ea8afa9a3d048ec0ca241ba"
ARCHIVE_CORPUS_HASH = "a1ec559f8a761ba3dd217f0af4c06fe7486a9580f9bf18ce24b146c78bd0e57c"
OBS_HASH = "3f961db49a8367c6b468a5dd8f237702b60dae59a89b53c69c8e4fd0819b3094"
WORDS = {
    "ja1": ((1, 15), (2, 15)), "ja2": ((1, 17), (1, 17)),
    "ko1": ((0, 12), (0, 12)), "ko2": ((0, 17), (0, 17)),
    "zh1": ((1, 12), (1, 12)), "zh2": ((1, 12), (1, 12)),
}
VARIANTS = ("clean", "stress")
EXPECTED = {(key, v) for key in WORDS for v in VARIANTS}
GROUPS = {"overall": (9, 170, 12), "ja": (5, 64, 4),
          "ko": (0, 58, 4), "zh": (4, 48, 4),
          "clean": (4, 85, 6), "stress": (5, 85, 6),
          "horizontal": (4, 114, 8), "vertical": (5, 56, 4)}


def need(condition, reason):
    if not condition:
        raise ValueError(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_json(name, expected):
    raw = (ROOT / name).read_bytes()
    need(digest(raw) == expected, "archive hash")
    def unique(pairs):
        d = {}
        for k, v in pairs:
            need(k not in d, "duplicate JSON key")
            d[k] = v
        return d
    return json.loads(raw, object_pairs_hook=unique)


def normal(s):
    return "".join(c for c in unicodedata.normalize("NFC", s) if not c.isspace())


def letters_numbers(s):
    return "".join(c for c in normal(s) if unicodedata.category(c)[0] in "LN")


def distance(a, b):
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        row = [i]
        for j, y in enumerate(b, 1):
            row.append(min(prev[j] + 1, row[-1] + 1, prev[j-1] + (x != y)))
        prev = row
    return prev[-1]


def key_rows(rows, keys, key):
    result = {}
    for row in rows:
        k = key(row)
        need(k in keys and k not in result, "duplicate or foreign row")
        result[k] = row
    need(set(result) == keys, "missing row")
    return result


def verify(corpus, obs, files):
    need(corpus["schema"] == obs["schema"] == 1, "schema")
    need(obs["corpus_sha256"] == CORPUS_HASH, "corpus binding")
    need(obs["status"] == "COMPLETE" and obs["one_attempt"] is True, "run status")
    need([(x["stage"], x["http"], x["ms"]) for x in obs["calls"]] ==
         [("vision-12", 200, 1830), ("nmt-ja", 200, 447),
          ("nmt-ko", 200, 377), ("nmt-zh", 200, 389)], "call receipt")
    k = lambda row: (row["id"], row["variant"])
    labels = key_rows(corpus["items"], EXPECTED, k)
    ocr = key_rows(obs["ocr"], EXPECTED, k)
    nmt = key_rows(obs["nmt"], set(WORDS), lambda row: row["id"])
    totals = {g: [0, 0, 0] for g in GROUPS}
    exact = 0
    for label_key, label in labels.items():
        ident, variant = label_key
        lang = ident[:2]
        row = ocr[label_key]
        layout = "vertical" if variant == "stress" and lang != "ko" else "horizontal"
        need(label["lang"] == row["lang"] == nmt[ident]["lang"] == lang, "language binding")
        need(label["layout"] == layout and label["file"] == f"{ident}-{variant}.png", "label binding")
        need(label["expected"] == labels[(ident, "clean")]["expected"], "paired text binding")
        raw = files[label["file"]]
        need(digest(raw) == label["sha256"], "PNG hash")
        need(raw[:16] == b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" and
             struct.unpack(">II", raw[16:24]) == (label["width"], label["height"]), "PNG dimensions")
        need(row["errorCode"] == 0 and type(row["errorCode"]) is int, "OCR status")
        a, b = normal(label["expected"]), normal(row["text"])
        e, n = distance(a, b), len(a)
        need((e, n) == WORDS[ident][VARIANTS.index(variant)], "literal OCR row")
        is_exact = letters_numbers(a) == letters_numbers(b)
        need(is_exact, "letter/number comparison")
        exact += is_exact
        for group in ("overall", lang, variant, layout):
            totals[group][0] += e
            totals[group][1] += n
            totals[group][2] += 1
    need(exact == obs["letters_numbers_exact_claim"] == 12, "letter/number claim")
    need(set(obs["metrics_claim"]) == set(GROUPS), "claim groups")
    for group, values in totals.items():
        e, n, count = values
        claim = obs["metrics_claim"][group]
        need(tuple(values) == GROUPS[group], "literal group")
        need(claim == {"edits": e, "reference_characters": n, "images": count,
                       "cer_percent": round(100 * e / n, 2)}, "metric claim")
    return totals


def oracle(a, b):
    # Exhaust all edit alignments recursively for finite words; no DP table.
    if not a:
        return len(b)
    if not b:
        return len(a)
    return min(1 + oracle(a[1:], b), 1 + oracle(a, b[1:]),
               (a[0] != b[0]) + oracle(a[1:], b[1:]))


def controls(corpus, obs, files):
    # Literal expected values are independent of computed metrics.
    alphabet = "a!"
    words = ["".join(x) for n in range(4) for x in itertools.product(alphabet, repeat=n)]
    fp = fn = 0
    for a, b in itertools.product(words, repeat=2):
        expected = oracle(a, b)
        actual = distance(a, b)
        fp += actual > expected
        fn += actual < expected
    need(fp == fn == 0, "independent edit oracle")
    need(normal("e\u0301 \n!") == "\u00e9!" and distance("a!", "a?") == 1, "NFC punctuation")
    need(letters_numbers("A!3") == "A3" and letters_numbers("A!4") != "A3", "L/N literals")
    cases = [
        ("missing row", lambda c,o,f: o["ocr"].pop()),
        ("duplicate or foreign row", lambda c,o,f: o["ocr"].__setitem__(1, copy.deepcopy(o["ocr"][0]))),
        ("language binding", lambda c,o,f: o["ocr"][0].__setitem__("lang","zh")),
        ("PNG hash", lambda c,o,f: f.__setitem__("ja1-clean.png", f["ja1-clean.png"]+b"x")),
        ("literal OCR row", lambda c,o,f: o["ocr"][0].__setitem__("text", "")),
        ("metric claim", lambda c,o,f: o["metrics_claim"]["overall"].__setitem__("cer_percent",0)),
        ("missing row", lambda c,o,f: o["nmt"].pop()),
        ("call receipt", lambda c,o,f: o["calls"][0].__setitem__("http",500)),
        ("letter/number claim", lambda c,o,f: o.__setitem__("letters_numbers_exact_claim",11)),
    ]
    for reason, mutate in cases:
        c,o,f = copy.deepcopy(corpus),copy.deepcopy(obs),dict(files)
        mutate(c,o,f)
        try:
            verify(c,o,f)
        except ValueError as error:
            need(str(error) == reason, f"unrelated refusal: {reason}: {error}")
        else:
            raise ValueError(f"negative accepted: {reason}")
    # Actual implementation mutation controls: replace scorer/normalizer at the
    # verifier's lookup boundary, then execute real archive verification.
    for name, replacement in (
        ("distance", lambda a,b: 0),
        ("normal", lambda s: "".join(c for c in s if c.isalnum())),
        ("letters_numbers", lambda s: s),
    ):
        old = globals()[name]
        globals()[name] = replacement
        try:
            try:
                verify(corpus,obs,files)
            except ValueError as err:
                need(str(err) in {"literal OCR row","letter/number comparison"}, "unrelated mutation failure")
            else:
                raise ValueError(f"surviving mutant: {name}")
        finally:
            globals()[name] = old
    print("PASS: 225 independent bounded edit pairs; FP/FN=0/0; 4 literal checks; 9 reason-specific negatives; 3/3 scorer mutants killed.")


def main():
    corpus = read_json("corpus.json", ARCHIVE_CORPUS_HASH)
    obs = read_json("observations.json", OBS_HASH)
    files = {f"{key}-{v}.png": (ROOT / f"{key}-{v}.png").read_bytes()
             for key,v in EXPECTED}
    need(sum(map(len, files.values())) == 93783, "PNG total size")
    print(json.dumps(verify(corpus, obs, files), sort_keys=True))
    controls(corpus, obs, files)


if __name__ == "__main__":
    main()
