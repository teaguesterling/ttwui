import base64
import http.client
import shutil
import ssl
import subprocess
import time

import pytest

from tests.py.conftest import OpenAllowlist, serve_module
from tests.stub_device import KEY

M = serve_module()
PW = "test-password-1"


def _basic(pw, user="anyone"):
    return {"Authorization": "Basic " + base64.b64encode(("%s:%s" % (user, pw)).encode()).decode()}


@pytest.mark.parametrize("host", ["127.0.0.1", "::1", "localhost", "127.5.0.9"])
def test_loopback_hosts(host):
    assert M.is_loopback(host) is True


@pytest.mark.parametrize("host", ["0.0.0.0", "192.0.2.7", "::", "kitchen", ""])
def test_other_hosts_are_not_loopback(host):
    assert M.is_loopback(host) is False


def test_non_loopback_host_names_the_three_flags(capsys):
    assert M.main(["--host", "0.0.0.0"]) == 2
    err = capsys.readouterr().err
    for flag in ("--cert", "--key-file", "--password-file"):
        assert flag in err


def test_cert_and_key_without_password_still_refused(capsys):
    assert M.main(["--host", "0.0.0.0", "--cert", "x", "--key-file", "y"]) == 2
    err = capsys.readouterr().err
    missing = err.split("missing:")[1]
    assert "--password-file" in missing and "--cert" not in missing and "--key-file" not in missing


def test_cert_without_key_file_is_refused_on_loopback(capsys):
    assert M.main(["--cert", "x"]) == 2
    assert "--key-file" in capsys.readouterr().err


def test_empty_password_file_is_refused(tmp_path, capsys):
    f = tmp_path / "pw"
    f.write_text("\n")
    assert M.main(["--port", "0", "--password-file", str(f)]) == 2
    assert "--password-file" in capsys.readouterr().err


def test_defaults_are_loopback_and_8080():
    args = M.parse_args([])
    assert (args.host, args.port) == ("127.0.0.1", 8080)


def test_password_gate_on_pages(start_serve):
    s = start_serve(password=PW)
    st, h, _ = s.request("GET", "/")
    assert st == 401 and h["WWW-Authenticate"].startswith("Basic")
    assert s.request("GET", "/", _basic("wrong"))[0] == 401
    assert s.request("GET", "/", _basic(PW[:-1]))[0] == 401
    assert s.request("GET", "/", {"Authorization": "Basic !!!not-base64"})[0] == 401
    assert s.request("GET", "/", {"Authorization": "Bearer " + PW})[0] == 401
    assert s.request("GET", "/", _basic("pässword-ü"))[0] == 401
    assert s.request("GET", "/", _basic(PW))[0] == 200
    assert s.request("GET", "/", _basic(PW, user="someone-else"))[0] == 200


def test_password_gate_on_proxy_before_any_connection(start_serve, stub):
    s = start_serve(password=PW)
    h = {"X-Ttwui-Target": "http://" + stub.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY}
    assert s.request("GET", "/proxy/", {})[0] == 401
    assert s.request("GET", "/proxy/kitchen/v1/models", h)[0] == 401
    assert stub.requests == []


def test_page_password_is_not_forwarded_to_the_device(start_serve, stub):
    s = start_serve(password=PW, allowlist=OpenAllowlist())   # the stub aid path is in no tool record
    h = {"X-Ttwui-Target": "http://" + stub.addr}
    h.update(_basic(PW))
    st, _, _ = s.request("GET", "/proxy/kitchen/__test/redirect?to=%2Fx", h)
    assert len(stub.requests) == 1 and stub.requests[0]["had_auth"] is False


def test_password_is_not_in_the_log(start_serve, capfd):
    s = start_serve(password=PW)
    s.request("GET", "/", _basic(PW))
    s.request("GET", "/", _basic("wrong-password-9"))
    s.request("GET", "/")
    # the server writes its log line after the response, so wait for the third line (no sleep)
    deadline = time.monotonic() + 5
    while s.log.getvalue().count("\n") < 3 and time.monotonic() < deadline:
        time.sleep(0.01)
    text = s.log.getvalue()
    out, err = capfd.readouterr()
    assert text.count("\n") == 3                         # a log that is empty proves nothing
    for t in (text, out, err):
        assert PW not in t and "wrong-password-9" not in t
        assert base64.b64encode(("anyone:" + PW).encode()).decode() not in t


def test_args_build_a_server_with_the_password_file(tmp_path):
    f = tmp_path / "pw"
    f.write_text(PW + "\nignored second line\n")
    server, rc = M.server_from_args(["--port", "0", "--password-file", str(f)])
    assert rc is None
    try:
        import threading
        threading.Thread(target=server.serve_forever, daemon=True).start()
        port = server.server_address[1]
        for pw, want in ((PW, 200), ("ignored second line", 401)):
            c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
            c.request("GET", "/", headers=_basic(pw))
            assert c.getresponse().status == want
            c.close()
    finally:
        server.shutdown()
        server.server_close()


@pytest.mark.skipif(not shutil.which("openssl"), reason="needs the openssl command")
def test_https_with_cert_and_key(tmp_path):
    cert, key = tmp_path / "cert.pem", tmp_path / "key.pem"
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
                    "-keyout", str(key), "-out", str(cert)], check=True, capture_output=True)
    server, rc = M.server_from_args(["--port", "0", "--cert", str(cert), "--key-file", str(key)])
    assert rc is None
    try:
        import threading
        threading.Thread(target=server.serve_forever, daemon=True).start()
        ctx = ssl.create_default_context(cafile=str(cert))
        c = http.client.HTTPSConnection("127.0.0.1", server.server_address[1], timeout=10, context=ctx)
        c.request("GET", "/proxy/")
        assert c.getresponse().status == 200
        c.close()
        plain = http.client.HTTPConnection("127.0.0.1", server.server_address[1], timeout=3)
        with pytest.raises((OSError, http.client.HTTPException)):
            plain.request("GET", "/proxy/")
            plain.getresponse().read()
    finally:
        server.shutdown()
        server.server_close()
