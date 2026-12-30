import ast
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from measure import reach  # noqa: E402

KEY = "test-key-kitchen-0000"


def test_page_holds_no_key_or_address():
    page = reach.build_page()
    assert KEY not in page
    assert "127.0.0.1" not in page


def test_summary_omits_key_and_address():
    out = reach.summarize({
        "browser": "chromium", "page": "file", "secure_context": False,
        "crypto_subtle": False, "module_script_loads": True,
        "chat_status": 200, "sse_first_event": True,
        "key": KEY, "device": "127.0.0.1:1",
    })
    text = json.dumps(out)
    assert KEY not in text
    assert "127.0.0.1" not in text
    assert set(out) == {"browser", "page", "secure_context", "crypto_subtle",
                        "module_script_loads", "chat_status", "sse_first_event"}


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
