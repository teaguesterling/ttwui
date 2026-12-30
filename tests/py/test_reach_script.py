import ast
import json
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from measure import reach  # noqa: E402

KEY = "test-key-kitchen-0000"


def test_summary_omits_key_and_address():
    out = reach.summarize({
        "browser": "chromium", "page": "file", "secure_context": False,
        "crypto_subtle": False, "module_script_loads": True,
        "module_script_error": None, "chat_status": 200, "sse_first_event": True,
        "key": KEY, "device": "127.0.0.1:1",
    })
    text = json.dumps(out)
    assert KEY not in text
    assert "127.0.0.1" not in text
    assert set(out) == {"browser", "page", "secure_context", "crypto_subtle",
                        "module_script_loads", "module_script_error", "chat_status",
                        "sse_first_event"}


def test_main_needs_both_variables(capsys):
    for env in ({}, {"TTWUI_REACH_DEVICE": "x:1"}, {"TTWUI_REACH_KEY": KEY}):
        assert reach.main([], env) == 2
        err = capsys.readouterr().err
        assert "TTWUI_REACH_DEVICE" in err and "TTWUI_REACH_KEY" in err
        assert KEY not in err and "x:1" not in err


def test_script_writes_no_file_but_its_page():
    src = (ROOT / "measure" / "reach.py").read_text()
    tree = ast.parse(src)
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and getattr(node.func, "id", None) == "open":
            mode = ""
            if len(node.args) > 1 and isinstance(node.args[1], ast.Constant):
                mode = str(node.args[1].value)
            for kw in node.keywords:
                if kw.arg == "mode" and isinstance(kw.value, ast.Constant):
                    mode = str(kw.value.value)
            assert not set(mode) & set("wax+"), "open() in write mode"
    assert "tempfile.mkdtemp" in src


@pytest.mark.parametrize("value", [
    pytest.param("http://kitchen", id="scheme"),
    pytest.param("kitchen/x", id="path"),
    pytest.param("kitchen/", id="trailing-slash"),
    pytest.param("user@kitchen", id="userinfo"),
    pytest.param("user:pw@kitchen:80", id="userinfo-with-password"),
    pytest.param("kitchen?x=1", id="query"),
    pytest.param("kitchen#x", id="fragment"),
    pytest.param("kit chen", id="space"),
    pytest.param("kitchen\nX-Evil: 1", id="newline"),
    pytest.param("kitchen\t", id="tab"),
    pytest.param("kitchen:", id="empty-port"),
    pytest.param("kitchen:0", id="port-zero"),
    pytest.param("kitchen:65536", id="port-too-big"),
    pytest.param("kitchen:80a", id="port-not-digits"),
    pytest.param("kitchen:80:81", id="two-ports"),
    pytest.param("kitchen, other", id="list"),
    pytest.param("[::1", id="open-bracket"),
    pytest.param("[zzz]", id="bad-ipv6"),
])
def test_main_rejects_a_device_that_is_not_host_or_host_port(value, capsys):
    assert reach.main([], {"TTWUI_REACH_DEVICE": value, "TTWUI_REACH_KEY": KEY}) == 2
    out = capsys.readouterr()
    assert "TTWUI_REACH_DEVICE" in out.err
    assert KEY not in out.err + out.out


@pytest.mark.parametrize("value", ["kitchen", "kitchen:80", "127.0.0.1:8080", "a-b.c_d:1", "[::1]:80", "[::1]"])
def test_main_accepts_host_or_host_port(value):
    assert reach.check_device(value) == value


def test_harness_checks_that_probe_js_exists(tmp_path):
    # a missing probe.js must stop the run, so a wrong path never looks like a browser block
    with pytest.raises(RuntimeError, match="probe.js"):
        reach.check_files(str(tmp_path))
    reach.write_files(str(tmp_path))
    reach.check_files(str(tmp_path))
