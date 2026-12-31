import hashlib
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[2]
STATE = ROOT / "web" / "state"
PINNED = (STATE / "PINNED.md").read_text(encoding="utf-8")
COMMIT = "05d3a96ebfb6f9dbde26c5011a5091313fd1929d"


def _sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _pinned_hashes():
    return dict(re.findall(r"\| `([\w./-]+)` \| `([0-9a-f]{64})` \|", PINNED))


def test_each_copied_file_matches_its_hash_in_pinned():
    hashes = _pinned_hashes()
    for name in ["adapter", "ring", "pairing", "household", "unlock", "local-provider"]:
        assert hashes[f"src/{name}.js"] == _sha(STATE / "src" / f"{name}.js"), name
    assert hashes["utote.classic.js"] == _sha(STATE / "utote.classic.js")
    assert hashes["LICENSE-utote"] == _sha(STATE / "LICENSE-utote")


def test_every_js_file_in_src_is_pinned():
    on_disk = sorted(p.name for p in (STATE / "src").iterdir())
    pinned = sorted(k.split("/")[1] for k in _pinned_hashes() if k.startswith("src/"))
    assert on_disk == pinned


def test_pinned_names_the_public_repo_and_commit_only():
    assert COMMIT in PINNED
    assert "teaguesterling/utote" in PINNED
    notice = (STATE / "NOTICE-utote.md").read_text(encoding="utf-8")
    assert COMMIT in notice and "teaguesterling/utote" in notice
    assert "Apache License" in notice


def test_licence_is_apache():
    assert (STATE / "LICENSE-utote").read_text(encoding="utf-8").lstrip().startswith("Apache License")


def test_pinned_quotes_the_key_derivation_with_line_numbers():
    unlock = (STATE / "src" / "unlock.js").read_text(encoding="utf-8").splitlines()
    rows = re.findall(r"^\| (\d+) \| [^|]+ \| `(.+)` \|$", PINNED, re.M)
    assert rows, "no quoted line"
    for n, text in rows:
        assert unlock[int(n) - 1].strip() == text, n
    quoted = " ".join(t for _, t in rows)
    assert "'PBKDF2'" in quoted and "hash: 'SHA-256'" in quoted and "iterations: 650000" in quoted
    assert "'HKDF'" in quoted and "byte ^ b[i]" in quoted
    assert "normalize('NFKC').trim()" in quoted


def test_pinned_names_no_checkout_outside_the_repo():
    for text in (PINNED, (STATE / "NOTICE-utote.md").read_text(encoding="utf-8")):
        assert "datastore" not in text.lower()
        assert "/ho" "me/" not in text and "srv/" "logical" not in text


def test_the_only_math_random_in_the_copies_is_the_retry_jitter():
    hits = []
    for p in sorted((STATE / "src").glob("*.js")):
        for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            if "Math.random" in line:
                hits.append(f"{p.name}:{n}")
    assert hits == ["adapter.js:721"]
