"""Where the key goes. One real run of reach.main() against the stub, in two browsers,
then every place the key could land is read: files, output, rows, error text."""
import contextlib
import io
import json
import os
import pathlib
import sys
import tempfile

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from measure import reach  # noqa: E402
from tests.stub_device import KEY, StubDevice  # noqa: E402


def _tree_text(root):
    for dirpath, _, names in os.walk(root):
        for n in names:
            yield os.path.join(dirpath, n), pathlib.Path(dirpath, n).read_bytes()


@pytest.fixture(scope="module")
def run(tmp_path_factory):
    stub = StubDevice()
    addr = stub.start()
    base = tmp_path_factory.mktemp("keypath")
    cwd, tmpdir = base / "cwd", base / "tmp"
    cwd.mkdir()
    tmpdir.mkdir()
    out, err = io.StringIO(), io.StringIO()
    mp = pytest.MonkeyPatch()
    mp.chdir(cwd)
    mp.setattr(tempfile, "tempdir", str(tmpdir))
    mp.setenv("TMPDIR", str(tmpdir))  # a write to $TMPDIR lands in the scanned tree too
    mp.setattr(reach.shutil, "rmtree", lambda *a, **k: None)  # keep the temp tree so it can be read
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = reach.main([], {"TTWUI_REACH_DEVICE": addr, "TTWUI_REACH_KEY": KEY})
    finally:
        mp.undo()
        stub.stop()
    rows = [json.loads(l) for l in out.getvalue().splitlines() if l.startswith("{")]
    return dict(code=code, out=out.getvalue(), err=err.getvalue(), rows=rows, addr=addr,
                base=base, requests=list(stub.requests))


def test_run_gave_four_rows(run):
    assert run["code"] == 0
    assert [(r["browser"], r["page"]) for r in run["rows"]] == [
        ("chromium", "file"), ("chromium", "http-localhost"),
        ("firefox", "file"), ("firefox", "http-localhost")]


def test_key_and_address_are_in_no_file(run):
    files = list(_tree_text(run["base"]))
    assert any(p.endswith("index.html") for p, _ in files), "the page file was not found"
    for path, data in files:
        assert KEY.encode() not in data, "key written to " + os.path.basename(path)
        assert run["addr"].encode() not in data, "address written to " + os.path.basename(path)


def test_key_and_address_are_not_printed(run):
    for text in (run["out"], run["err"]):
        assert KEY not in text and run["addr"] not in text


def test_rows_hold_only_the_named_fields(run):
    assert all(set(r) == set(reach.FIELDS) for r in run["rows"])


def test_the_key_reaches_only_the_device(run):
    assert run["requests"], "the stub saw nothing"
    assert KEY not in str(run["requests"])
    assert any(r["had_auth"] for r in run["requests"])


def test_exception_text_holds_no_key_or_address(monkeypatch, capsys):
    addr = "127.0.0.1:9"

    def boom(*a, **k):
        raise RuntimeError("failed for %s with key %s" % (addr, KEY))

    monkeypatch.setattr(reach, "_measure", boom)
    code = reach.main([], {"TTWUI_REACH_DEVICE": addr, "TTWUI_REACH_KEY": KEY})
    out = capsys.readouterr()
    assert code == 1
    assert KEY not in out.out + out.err and addr not in out.out + out.err
    assert "RuntimeError" in out.err


def test_module_script_rows_say_why(run):
    by = {(r["browser"], r["page"]): r for r in run["rows"]}
    blocked = by[("chromium", "file")]
    assert blocked["module_script_loads"] is False
    assert "CORS" in (blocked["module_script_error"] or "")
    for k in (("chromium", "http-localhost"), ("firefox", "file"), ("firefox", "http-localhost")):
        assert by[k]["module_script_loads"] is True and by[k]["module_script_error"] is None


def test_classic_script_loads_in_every_case(run):
    # the oracle of the new page layout: a classic script sets a global on a file page too
    assert [r["classic_script_loads"] for r in run["rows"]] == [True, True, True, True]
