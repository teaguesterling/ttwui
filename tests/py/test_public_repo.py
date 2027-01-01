"""Task 26: the repository is public. Every tracked file is scanned for what must not be in it.

The forbidden words are written as patterns built from character classes, so this file does not hold them as text.
Each scan has a planted case: a temporary git repository with one bad line, which the scan must report.
"""
import pathlib
import re
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]

# Files that may name what the scan looks for, and why each is there:
#   the plan: its Global Constraints name the two forbidden script names and the header;
#   web/state/blocklist.js: the copied word list holds a word that is also a personal name;
#   web/state/LICENSE-utote, NOTICE-*: the copied licence and notices carry the names of the authors.
# Every other file under web/state/ (store.js is ttwui's own, and a new file is ttwui's too) is scanned like the rest.
PLAN = "docs/superpowers/plans/2026-12-30-ttwui-phase1.md"
THIRD_PARTY = ("web/state/blocklist.js", "web/state/LICENSE-utote", "web/state/NOTICE-utote.md", "web/state/NOTICE-blocklist.md")

# (label, pattern). Words are spelled with a character class for one letter, so this file does not match itself.
WORDS = [
    ("a host name", re.compile(r"\b(?:[l]ongbottom|[s]nape|[h]ogwarts)\b", re.I)),
    ("a personal name", re.compile(r"\b(?:[t]eague|[s]terling)\b", re.I)),
    ("a private repository name", re.compile(r"(?:[c]hief-of-staff|[u]tote-private|[d]atastore\.git)", re.I)),
    ("a cluster partition flag", re.compile(r"-p\s+(?:[l]ight|[b]atch|[l]ong|[l]arge|[c]i)\b")),
    ("a home path", re.compile(r"/[h]ome/|/[s]rv/[l]ogical")),
    ("a session link", re.compile(r"[c]laude\.ai/(?:code|chat)|[C]laude-[S]ession|[s]ession_[0-9A-Za-z]{8,}")),
]
# Private IPv4 ranges: 10/8, 172.16/12, 192.168/16, link-local 169.254/16 and shared 100.64/10. 127.0.0.1 and the documentation
# ranges (192.0.2.x, 198.51.100.x, 203.0.113.x) are not in this list.
PRIVATE_IP = re.compile(
    r"(?<![\d.])(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168|169\.254|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}(?!\d)(?!\.\d)")
CALLER_HEADER = re.compile(r"x-[w]oollama-caller", re.I)
TOKEN_ASSIGN = re.compile(r"[w]oollama[_-]?(?:token|key)\s*[:=]\s*['\"]?[A-Za-z0-9]", re.I)
FORBIDDEN_SCRIPTS = re.compile(r"resolve-[d]evice-ip|run-[p]csvr")
BEARER = re.compile(r"Authorization:\s*Bearer\s+(\S+)", re.I)
BEARER_OK = re.compile(r"^(?:test-key-[a-z0-9-]+|<\S*|\$\S*|\{\S*|%s|[A-Z_]*KEY[A-Z_]*|\\?['\"`]+|\.\.\.)")
MODULE_LINE = re.compile(r"^\s*(?:import|export)\b(?!\s*[:=(,.])")


def tracked(root):
    out = subprocess.run(["git", "-C", str(root), "ls-files", "-z"], check=True, capture_output=True).stdout
    return [f for f in out.decode().split("\0") if f]


def problems(root):
    """Every (file, line number, what) that a tracked text file holds and must not."""
    root = pathlib.Path(root)
    found = []
    files = tracked(root)
    assert files, "git lists no tracked file: the scan saw nothing and would pass on anything"
    for name in files:
        try:
            text = (root / name).read_text(encoding="utf-8")
        except (UnicodeDecodeError, FileNotFoundError, IsADirectoryError):
            continue                                    # a picture or another binary file
        third_party = name in THIRD_PARTY
        for n, line in enumerate(text.splitlines(), 1):
            if name != PLAN:
                if CALLER_HEADER.search(line):
                    found.append((name, n, "the caller header"))
                if FORBIDDEN_SCRIPTS.search(line):
                    found.append((name, n, "a forbidden script name"))
            if not third_party and name != PLAN:
                for label, pat in WORDS:
                    if pat.search(line):
                        found.append((name, n, label))
            if PRIVATE_IP.search(line):
                found.append((name, n, "a private address"))
            if TOKEN_ASSIGN.search(line):
                found.append((name, n, "a token assignment"))
            for m in BEARER.finditer(line):
                if not BEARER_OK.match(m.group(1)):
                    found.append((name, n, "a bearer value that is not the fake key or a placeholder"))
            if name.startswith("web/") and not name.startswith("web/state/src/"):
                if MODULE_LINE.match(line) and name.endswith((".js", ".html")):
                    found.append((name, n, "an import or export statement"))
                if name.endswith((".js", ".html")) and ("import(" in line or 'type="module"' in line):
                    found.append((name, n, "a dynamic import or a module script"))
    return found


def test_no_tracked_file_holds_what_a_public_repo_must_not():
    assert problems(ROOT) == []


def _repo_with(tmp_path, name, line):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    f = tmp_path / name
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(line + "\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(tmp_path), "add", "-A"], check=True)
    return tmp_path


# Each planted line is built in pieces, so that this file does not hold the text either.
PLANTS = [
    ("notes.md", "the box is " + "long" + "bottom", "a host name"),
    ("notes.md", "see " + "Tea" + "gue", "a personal name"),
    ("notes.md", "repo " + "utote" + "-private", "a private repository name"),
    ("notes.md", "run srun -p " + "bat" + "ch x", "a cluster partition flag"),
    ("notes.md", "at /" + "home" + "/someone/x", "a home path"),
    ("notes.md", "link claude" + ".ai/code/abc", "a session link"),
    ("web/state/store.js", "// ask " + "Tea" + "gue", "a personal name"),                  # ttwui's own file under web/state/
    ("web/state/new.js", "// the box " + "snap" + "e", "a host name"),
    ("tests/py/test_state_pin.py", "# the box " + "snap" + "e", "a host name"),
    ("docs/superpowers/plans/other.md", "the box " + "snap" + "e", "a host name"),          # only the one plan is exempt
    ("web/a.js", "var a = '10" + ".1.2.3';", "a private address"),
    ("web/a.js", "var a = '192.168." + "0.9';", "a private address"),
    ("notes.md", "the box is at 192.168." + "1.5.", "a private address"),          # a full stop ends the sentence
    ("notes.md", "at 10." + "0.0.1, and", "a private address"),
    ("web/a.js", "var a = '172" + ".20.0.1';", "a private address"),
    ("web/a.js", "var a = '100" + ".72.5.5';", "a private address"),
    ("web/a.js", "h['x-" + "wool" + "lama-caller'] = 1;", "the caller header"),
    ("web/a.js", "var woollama" + "_token = 'abc123';", "a token assignment"),
    ("notes.md", "curl -H 'Authorization: Bear" + "er realsecret123' x", "a bearer value that is not the fake key or a placeholder"),
    ("notes.md", "bin/resolve-" + "device-ip.py", "a forbidden script name"),
    ("web/a.js", "import x from './y.js';", "an import or export statement"),
    ("web/a.js", "export const a = 1;", "an import or export statement"),
    ("web/a.js", "var m = import('./x.js');", "a dynamic import or a module script"),
    ("web/index.html", '<script type="module" src="a.js"></script>', "a dynamic import or a module script"),
]


def test_each_scan_can_fail_on_a_planted_line(tmp_path):
    missed = []
    for i, (name, line, label) in enumerate(PLANTS):
        repo = _repo_with(tmp_path / str(i), name, line)
        if label not in [w for _, _, w in problems(repo)]:
            missed.append((line, label))
    assert missed == []


def test_the_allowed_forms_pass(tmp_path):
    ok = [
        ("web/a.js", "var a = '127.0.0.1'; var b = '192.0.2.7'; var c = 'http://localhost:8080';"),
        ("notes.md", "curl -H 'Authorization: Bearer test-key-kitchen-0000' x"),
        ("notes.md", "curl -H 'Authorization: Bearer <your key>' x"),
        ("web/state/blocklist.js", "  \"" + "ster" + "ling\","),                           # the copied word list
        ("web/state/src/x.js", "export const a = 1; // the unedited utote copy"),
        ("notes.md", "version 10.1.2.3.4 of it; 1.2.3.4.5"),                      # five numbers are a version, not an address
        ("web/a.js", "var importance = 1; // the export of data is later"),
    ]
    for i, (name, line) in enumerate(ok):
        repo = _repo_with(tmp_path / str(i), name, line)
        assert problems(repo) == [], (line, problems(repo))


def test_a_scan_that_lists_no_file_fails_and_does_not_pass(tmp_path):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    try:
        problems(tmp_path)
    except AssertionError:
        return
    raise AssertionError("an empty file list passed the scan")
