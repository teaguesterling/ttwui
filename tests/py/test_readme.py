"""Task 26: the README says what a reader must know before the first run. It names no host, address, key or mode."""
import pathlib
import re

README = pathlib.Path(__file__).resolve().parents[2] / "README.md"


def _text():
    return re.sub(r"\s+", " ", README.read_text(encoding="utf-8").replace("`", ""))


def test_readme_says_ttwui_serve_is_for_the_loopback_address_only_and_that_this_is_a_stop_gap():
    t = _text()
    assert "ttwui-serve is for the loopback address only" in t
    i = t.index("ttwui-serve is for the loopback address only")
    assert "stop-gap" in t[i:i + 200], "the sentence must say it is a stop-gap, not a guard"


def test_readme_says_how_to_open_the_page_and_how_to_run_the_tests():
    t = _text()
    assert "web/index.html" in t and "bin/ttwui-serve" in t
    assert "node --test tests/js/" in t and "pytest tests/py" in t and "pytest tests/page" in t


def test_readme_states_what_was_not_measured():
    assert "Not measured: a real device" in _text()
