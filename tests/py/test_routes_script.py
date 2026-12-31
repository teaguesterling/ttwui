import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from measure import routes  # noqa: E402
from tests.stub_device import KEY  # noqa: E402

FIELDS = {"browser", "page", "method", "route", "cors_account", "status"}


def test_routes_output_holds_no_key_and_no_address(capsys):
    assert routes.main(["--browsers", "chromium"], {}) == 0
    out = capsys.readouterr().out
    rows = [json.loads(line) for line in out.splitlines()]
    assert len(rows) == 3 * 2 * 2 * 4          # pages x methods x cors profiles x routes
    for r in rows:
        assert set(r) == FIELDS
        assert r["status"] == "blocked" or r["status"] == "timeout" or isinstance(r["status"], int)
    assert KEY not in out and "127.0.0.1" not in out and "test-key" not in out
    # a run that blocks everything proves nothing: the same-origin serve rows are answered
    same = [r for r in rows if r["page"] == "http-localhost" and r["method"] == "serve"]
    assert same and all(r["status"] == 200 for r in same), same     # a 403 from the allowlist is an answer too


def test_main_takes_no_variable_against_the_stub(capsys):
    # reach.py needs TTWUI_REACH_DEVICE and TTWUI_REACH_KEY; against the stub this script takes none,
    # and it does not print them when they are set
    env = {"TTWUI_REACH_DEVICE": "x:1", "TTWUI_REACH_KEY": "other-fake-key-1"}
    assert routes.main(["--browsers", "chromium"], env) == 0
    out = capsys.readouterr().out
    assert out.strip() and "other-fake-key-1" not in out and "x:1" not in out


def test_unknown_argument_is_refused(capsys):
    assert routes.main(["--real"], {}) == 2
    assert "usage" in capsys.readouterr().err
