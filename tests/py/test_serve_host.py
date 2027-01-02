import json
import threading

import pytest

from tests.py.conftest import ROOT, serve_module
from tests.stub_device import KEY

M = serve_module()


def _h(stub, host):
    return {"Host": host, "X-Ttwui-Target": "http://" + stub.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY}


BAD = ["evil.example", "evil.example:80", "127.0.0.1.evil.example", "localhost.evil.example",
       "[::2]:80", "0.0.0.0", "127.0.0.2", "localhost@evil.example", "localhost:80:80", ""]


@pytest.mark.parametrize("host", BAD, ids=[b or "empty" for b in BAD])
def test_foreign_host_gets_403_on_every_route(serve, stub, host):
    for path in ("/", "/proxy/", "/proxy/kitchen/v1/models"):
        st, _, body = serve.request("GET", path, _h(stub, host))
        assert st == 403 and json.loads(body) == {"error": "bad_host"}, (host, path)
    assert stub.requests == []                                  # no upstream connection
    import time
    end = time.time() + 5
    while serve.log.getvalue().count("\n") < 3 and time.time() < end:   # the log line follows the answer
        time.sleep(0.02)
    log = serve.log.getvalue()
    assert log.count("\n") == 3 and "403" in log               # one line each: the check is seen
    assert host not in log or host == ""                       # the Host value is not logged


def test_missing_host_header_is_refused(serve):
    import socket
    c = socket.create_connection(("127.0.0.1", serve.port))
    c.sendall(b"GET / HTTP/1.0\r\n\r\n")
    assert b" 403 " in c.recv(4096).split(b"\r\n")[0]
    c.close()


@pytest.mark.parametrize("host", ["localhost", "LOCALHOST:5000", "127.0.0.1", "127.0.0.1:8080", "[::1]", "[::1]:8080"])
def test_loopback_names_work_on_a_loopback_listen(serve, stub, host):
    assert serve.request("GET", "/", {"Host": host})[0] == 200
    st, _, _ = serve.request("GET", "/proxy/kitchen/v1/models", _h(stub, host))
    assert st == 200


def _plain_server(host, **options):
    options.setdefault("log_stream", __import__("io").StringIO())
    s = M.make_server(str(ROOT / "web"), host, 0, **options)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


def _get(server, host_header, path="/", address="127.0.0.1"):
    import http.client
    c = http.client.HTTPConnection(address, server.server_address[1], timeout=10)
    try:
        c.request("GET", path, headers={"Host": host_header})
        return c.getresponse().status
    finally:
        c.close()


def test_the_listen_host_is_allowed():
    s = _plain_server("127.0.0.2")
    try:
        assert _get(s, "127.0.0.2:%d" % s.server_address[1], address="127.0.0.2") == 200
        assert _get(s, "evil.example", address="127.0.0.2") == 403
    finally:
        s.shutdown()
        s.server_close()


def test_allow_host_names_are_allowed_and_nothing_else():
    s = _plain_server("0.0.0.0", allow_hosts=["Kitchen.Example"], allow_targets=["http://kitchen"])   # make_server needs a list off loopback
    try:
        assert _get(s, "kitchen.example") == 200
        assert _get(s, "KITCHEN.example:8443") == 200
        assert _get(s, "localhost") == 403            # not loopback: loopback names are not implied
        assert _get(s, "0.0.0.0") == 403              # the wildcard is not a name a client uses
        assert _get(s, "evil.example") == 403
    finally:
        s.shutdown()
        s.server_close()


def test_allow_host_adds_to_a_loopback_listen(start_serve):
    s = start_serve(allow_hosts=["kitchen.example"])
    assert s.request("GET", "/", {"Host": "kitchen.example"})[0] == 200
    assert s.request("GET", "/", {"Host": "localhost"})[0] == 200
    assert s.request("GET", "/", {"Host": "evil.example"})[0] == 403


def test_allow_host_flag_repeats():
    args = M.parse_args(["--allow-host", "a.example", "--allow-host", "b.example"])
    assert args.allow_host == ["a.example", "b.example"]
    server, rc = M.server_from_args(["--port", "0", "--allow-host", "a.example"])
    assert rc is None
    try:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        assert _get(server, "a.example") == 200 and _get(server, "evil.example") == 403
    finally:
        server.shutdown()
        server.server_close()


def test_host_is_checked_before_the_page_password(start_serve):
    s = start_serve(password="test-password-1")
    st, h, _ = s.request("GET", "/", {"Host": "evil.example"})
    assert st == 403 and "WWW-Authenticate" not in h
