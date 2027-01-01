"""Task 26 (revision 2026-12-31): no mode is named in the page, the server, the page tests or the README.

A page has a configured base address and method per device, not a mode. The layouts under docs/design/layouts stay as they came
and are not scanned.
"""
import pathlib
import re
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]
NAMES = re.compile(r"static[ -]mode|server[ -]mode|detectMode|canRun|mode-switch|needs server", re.I)
SCANNED = ("web/", "bin/", "tests/page/")
SCANNED_FILES = ("README.md",)
NOT_SCANNED = ("web/state/src/",)          # the unedited utote copies


def tracked(root):
    out = subprocess.run(["git", "-C", str(root), "ls-files", "-z"], check=True, capture_output=True).stdout
    return [f for f in out.decode().split("\0") if f]


def hits(root):
    root = pathlib.Path(root)
    found = []
    for name in tracked(root):
        if not (name.startswith(SCANNED) or name in SCANNED_FILES) or name.startswith(NOT_SCANNED):
            continue
        try:
            text = (root / name).read_text(encoding="utf-8")
        except (UnicodeDecodeError, FileNotFoundError):
            continue
        for n, line in enumerate(text.splitlines(), 1):
            m = NAMES.search(line)
            if m:
                found.append((name, n, m.group(0)))
    return found


def _repo(tmp_path, name, line):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    f = tmp_path / name
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(line + "\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(tmp_path), "add", "-A"], check=True)
    return tmp_path


def test_no_mode_name_in_web_bin_page_tests_or_readme():
    assert hits(ROOT) == []


def test_the_scan_can_fail_on_each_name_in_each_scanned_place(tmp_path):
    missed = []
    i = 0
    for place in ("web/a.js", "bin/ttwui-serve", "tests/page/test_x.py", "README.md"):
        for name in ("static mode", "Server mode", "detectMode", "canRun", "mode-switch", "needs server"):
            i += 1
            repo = _repo(tmp_path / str(i), place, "x " + name + " y")
            if not hits(repo):
                missed.append((place, name))
    assert missed == []


def test_the_layouts_and_the_unedited_copies_are_not_scanned(tmp_path):
    for i, place in enumerate(("docs/design/layouts/FirstRun.html", "web/state/src/adapter.js", "tests/py/test_x.py")):
        assert hits(_repo(tmp_path / str(i), place, "static mode")) == []
