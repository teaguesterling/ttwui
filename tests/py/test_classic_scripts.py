"""Page files are classic scripts (design 5 note, plan "Classic-script layout")."""
import pathlib
import re

WEB = pathlib.Path(__file__).resolve().parents[2] / "web"
EXEMPT_NAMES = {"data.js", "config.js", "utote.classic.js"}


def _files(suffix):
    return [p for p in WEB.rglob(f"*{suffix}") if "state/src" not in p.as_posix()]


def test_no_module_syntax_in_web():
    bad = []
    for p in _files(".js") + _files(".html"):
        text = p.read_text(encoding="utf-8")
        for n, line in enumerate(text.splitlines(), 1):
            if re.match(r"\s*(import |export )", line):
                bad.append(f"{p.name}:{n}")
        if "import(" in text or 'type="module"' in text:
            bad.append(p.name)
    assert not bad, bad


def test_no_mjs_under_web():
    assert not list(WEB.rglob("*.mjs"))


def test_page_files_start_with_the_iife():
    bad = []
    for p in _files(".js"):
        if p.name in EXEMPT_NAMES:
            continue
        if not p.read_text(encoding="utf-8").startswith("(function () {"):
            bad.append(p.relative_to(WEB).as_posix())
    assert not bad, bad


def test_schema_js_is_covered():
    assert (WEB / "tools" / "schema.js").is_file()
