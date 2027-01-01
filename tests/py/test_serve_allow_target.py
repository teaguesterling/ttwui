"""Task 27: the operator target list (--allow-target). Item 1: the flag and the startup refusal."""
import shutil
import subprocess

import pytest

from tests.py.conftest import serve_module

M = serve_module()


@pytest.fixture
def no_bind(monkeypatch):
    """Replace make_server: a test of the startup rules must never bind a socket. Returns the calls."""
    calls = []

    def fake(web, host, port, **options):
        calls.append((host, options))
        return "server"

    monkeypatch.setattr(M, "make_server", fake)
    return calls


@pytest.fixture
def cert_files(tmp_path):
    if not shutil.which("openssl"):
        pytest.skip("needs the openssl command")
    cert, key = tmp_path / "cert.pem", tmp_path / "key.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-subj", "/CN=kitchen", "-keyout", str(key), "-out", str(cert)],
                   check=True, capture_output=True)
    pw = tmp_path / "pw"
    pw.write_text("test-password-1\n")
    return ["--cert", str(cert), "--key-file", str(key), "--password-file", str(pw)]


def test_non_loopback_without_allow_target_is_refused_before_it_binds(no_bind, cert_files, capsys):
    assert M.main(["--host", "192.0.2.7"] + cert_files) == 2
    assert "--allow-target" in capsys.readouterr().err
    assert no_bind == []


def test_non_loopback_names_every_missing_flag_in_one_run(no_bind, capsys):
    assert M.main(["--host", "192.0.2.7"]) == 2
    err = capsys.readouterr().err
    for flag in ("--cert", "--key-file", "--password-file", "--allow-target"):
        assert flag in err
    assert no_bind == []


def test_non_loopback_with_allow_target_and_the_other_flags_binds(no_bind, cert_files):
    server, rc = M.server_from_args(["--host", "192.0.2.7", "--allow-target", "http://kitchen:8080"] + cert_files)
    assert (server, rc) == ("server", None)
    assert no_bind[0][0] == "192.0.2.7" and list(no_bind[0][1]["allow_targets"]) == ["http://kitchen:8080"]


def test_non_loopback_with_allow_target_still_needs_cert_and_password(no_bind, capsys):
    assert M.main(["--host", "192.0.2.7", "--allow-target", "http://kitchen"]) == 2
    missing = capsys.readouterr().err.split("missing:")[1]
    assert "--cert" in missing and "--allow-target" not in missing
    assert no_bind == []


def test_loopback_without_allow_target_keeps_today_behaviour(no_bind):
    server, rc = M.server_from_args(["--port", "0"])
    assert (server, rc) == ("server", None)
    assert not no_bind[0][1]["allow_targets"]


def test_loopback_with_allow_target_passes_the_list(no_bind):
    M.server_from_args(["--port", "0", "--allow-target", "http://kitchen", "--allow-target", "https://192.0.2.7:8443"])
    assert list(no_bind[0][1]["allow_targets"]) == ["http://kitchen", "https://192.0.2.7:8443"]


@pytest.mark.parametrize("bad", ["kitchen", "http://", "ftp://kitchen", "http://kitchen/v1", "http://user@kitchen",
                                 "http://kitchen:0", "HTTP://kitchen", ""])
def test_a_bad_allow_target_entry_is_refused_at_startup(bad, no_bind, capsys):
    assert M.main(["--port", "0", "--allow-target", bad]) == 2
    assert "--allow-target" in capsys.readouterr().err
    assert no_bind == []
