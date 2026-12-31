import pathlib
import re
import shutil

from tests.py.conftest import ROOT

WEB = ROOT / "web"
PATTERNS = [re.compile(p) for p in (r"fonts\.googleapis", r"fonts\.gstatic", r"@import", r"url\(\s*['\"]?https?:", r"url\(\s*['\"]?//")]


def scan(web_dir):
    hits = []
    for p in pathlib.Path(web_dir).rglob("*"):
        if p.suffix not in (".css", ".html", ".js") or "state/src" in p.as_posix():
            continue
        text = p.read_text(encoding="utf-8")
        for rx in PATTERNS:
            if rx.search(text):
                hits.append("%s: %s" % (p.name, rx.pattern))
    return hits


def test_the_stylesheet_is_the_unedited_copy_of_the_layout_stylesheet():
    assert (WEB / "ttwui.css").read_bytes() == (ROOT / "docs" / "design" / "layouts" / "ttwui.css").read_bytes()


def test_no_file_under_web_loads_a_font_or_stylesheet_from_another_origin():
    assert scan(WEB) == []


def test_the_fonts_check_fails_on_a_planted_case(tmp_path):
    copy = tmp_path / "web"
    shutil.copytree(WEB, copy)
    css = copy / "ttwui.css"
    css.write_text("@import url(https://fonts.googleapis.com/css2);\n" + css.read_text(encoding="utf-8"), encoding="utf-8")
    assert scan(copy), "the planted @import was not found"


def test_every_request_of_the_page_is_to_its_own_origin_or_the_device(session):
    session.goto()
    session.first_run()
    assert any(u.endswith("/data.js") or "/v1/models" in u for u in session.requests), "positive control: the listener saw nothing"
    assert session.origin == "file" and session.name == "firefox" or any(u.endswith("/data.js") for u in session.requests)
    own = session.url.rsplit("/", 1)[0] if session.origin != "serve" else session.url.rstrip("/")
    for u in session.requests:
        ok = u.startswith(own) or u.startswith("file://") or u.startswith("data:") or u.startswith("blob:") or u.startswith(session.device_url)
        assert ok, u
