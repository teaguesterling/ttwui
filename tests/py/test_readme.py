"""Task 26: the README says what a reader must know before the first run. It names no host, address, key or mode."""
import pathlib
import re

README = pathlib.Path(__file__).resolve().parents[2] / "README.md"


def _text():
    return re.sub(r"\s+", " ", README.read_text(encoding="utf-8").replace("`", ""))


def test_readme_states_the_allow_target_rule_and_no_stop_gap_is_left():
    t = _text()
    assert "stop-gap" not in t and "is for the loopback address only" not in t
    assert "--allow-target" in t
    i = t.index("--allow-target")
    rule = t[i:i + 900]
    # a non-loopback listen needs one; a target outside the list gets 403; the list applies on loopback too
    assert "that is not loopback" in t and "at least one" in t
    assert "403" in rule and "loopback" in rule and "whole" in rule.lower()


def test_readme_gives_one_allow_target_example_with_kitchen_and_a_documentation_address():
    t = _text()
    lines = [l for l in README.read_text(encoding="utf-8").splitlines() if "--allow-target" in l and "ttwui-serve " in l]
    assert len(lines) == 1, lines
    assert "kitchen" in lines[0] and "192.0.2.7" in lines[0]


def test_readme_says_how_to_open_the_page_and_how_to_run_the_tests():
    t = _text()
    assert "web/index.html" in t and "bin/ttwui-serve" in t
    assert "node --test tests/js/" in t and "pytest tests/py" in t and "pytest tests/page" in t


def test_readme_states_what_was_not_measured():
    assert "Not measured: a real device" in _text()


def test_readme_says_a_redirect_is_followed_for_a_keyed_request_only():
    # CISO PR 16 Low 1: the server follows a redirect only when the request carries a device key, and only to the same
    # scheme, host and port. An unkeyed 3xx and its Location go to the browser as they are (test_serve_redirect.py).
    t = _text()
    assert "never leaves the list" not in t
    i = t.index("A redirect")
    rule = t[i:i + 500]
    assert "keyed request" in rule and "same scheme, host and port" in rule
    assert "without a key" in rule and "Location" in rule and "browser" in rule
