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


# ---- item 2: the request check -------------------------------------------------------------------------------
import json
from urllib.parse import quote

from tests.py.conftest import OpenAllowlist
from tests.stub_device import KEY, StubDevice


def _same(listed, asked):
    """True when a request for `asked` passes a list that holds `listed`: the two targets, parsed and normalised."""
    return M.normalize_target(*M.parse_target(asked)) in M.parse_allow_targets([listed])


SAME = {
    "host-case": ("http://kitchen", "http://KITCHEN"),
    "list-case": ("http://KiTcHeN", "http://kitchen"),
    "default-port-http": ("http://kitchen", "http://kitchen:80"),
    "default-port-http-listed": ("http://kitchen:80", "http://kitchen"),
    "default-port-https": ("https://kitchen", "https://kitchen:443"),
    "trailing-dot": ("http://kitchen", "http://kitchen."),
    "trailing-dot-listed": ("http://kitchen.", "http://kitchen"),
    "ipv4": ("http://192.0.2.7:8080", "http://192.0.2.7:8080"),
    "ipv6-brackets": ("http://[::1]:8080", "http://[::1]:8080"),
    "ipv6-long-form": ("http://[::1]:8080", "http://[0:0:0:0:0:0:0:1]:8080"),
    "ipv6-case": ("http://[2001:db8::a]", "http://[2001:DB8::A]"),
}

DIFFERENT = {
    "prefix-host": ("http://kitchen", "http://kitchen2"),
    "prefix-domain": ("http://kitchen", "http://kitchen.example"),
    "suffix-host": ("http://kitchen", "http://xkitchen"),
    "suffix-domain": ("http://kitchen", "http://evil.kitchen"),
    "prefix-ip": ("http://192.0.2.7", "http://192.0.2.70"),
    "prefix-ip-port": ("http://192.0.2.7:80", "http://192.0.2.7:8080"),
    "other-port": ("http://kitchen:8080", "http://kitchen:8081"),
    "port-vs-default": ("http://kitchen", "http://kitchen:8080"),
    "other-scheme": ("http://kitchen", "https://kitchen"),
    "other-scheme-same-port": ("http://kitchen:443", "https://kitchen:443"),
    "two-trailing-dots": ("http://kitchen", "http://kitchen.."),
    "ipv6-other": ("http://[::1]", "http://[::2]"),
    "ipv6-vs-ipv4": ("http://[::1]", "http://127.0.0.1"),
    "ipv6-other-zone": ("http://[fe80::1%eth0]", "http://[fe80::1%eth1]"),
    "ipv6-zone-vs-none": ("http://[fe80::1]", "http://[fe80::1%eth0]"),
}


@pytest.mark.parametrize("name", sorted(SAME))
def test_these_targets_are_the_same_target(name):
    assert _same(*SAME[name])


@pytest.mark.parametrize("name", sorted(DIFFERENT))
def test_these_targets_are_not_the_same_target(name):
    assert not _same(*DIFFERENT[name])


@pytest.fixture
def other():
    s = StubDevice()
    s.addr = s.start()
    try:
        yield s
    finally:
        s.stop()


def _proxy(serve, target, path="/v1/models", key=True):
    h = {"X-Ttwui-Target": target}
    if key:
        h["X-Ttwui-Device-Auth"] = "Bearer " + KEY
    return serve.request("GET", "/proxy/kitchen" + path, h)


def _refused_403(st, body, target):
    assert st == 403 and json.loads(body) == {"error": "target_not_allowed"}
    assert target.encode() not in body      # the answer does not echo the value


def test_a_target_outside_the_list_gets_403_and_no_outbound_request(start_serve, stub, other):
    s = start_serve(allow_targets=["http://" + other.addr])
    target = "http://" + stub.addr
    st, _, body = _proxy(s, target)
    _refused_403(st, body, target)
    assert stub.requests == [] and other.requests == []


def test_a_target_in_the_list_is_relayed(start_serve, stub):
    s = start_serve(allow_targets=["http://" + stub.addr])
    st, _, body = _proxy(s, "http://" + stub.addr)
    assert st == 200 and json.loads(body)["object"] == "list"
    assert len(stub.requests) == 1


def test_the_list_holds_more_than_one_target(start_serve, stub, other):
    s = start_serve(allow_targets=["http://" + other.addr, "http://" + stub.addr])
    assert _proxy(s, "http://" + stub.addr)[0] == 200 and _proxy(s, "http://" + other.addr)[0] == 200


def test_the_list_applies_on_a_loopback_listen_when_it_is_given(start_serve, stub):
    # start_serve listens on 127.0.0.1: a given list is enforced there too
    s = start_serve(allow_targets=["http://192.0.2.7"])
    st, _, body = _proxy(s, "http://" + stub.addr)
    assert st == 403 and stub.requests == []


def test_no_list_keeps_today_behaviour(start_serve, stub):
    s = start_serve()
    assert _proxy(s, "http://" + stub.addr)[0] == 200


def test_host_case_does_not_change_the_answer(start_serve, stub):
    port = stub.addr.split(":")[1]
    s = start_serve(allow_targets=["http://localhost:" + port])
    assert _proxy(s, "http://LOCALHOST:" + port)[0] == 200
    assert len(stub.requests) == 1


def test_a_longer_or_shorter_host_is_not_the_listed_host(start_serve, stub):
    port = stub.addr.split(":")[1]
    s = start_serve(allow_targets=["http://127.0.0.1:" + port])
    for t in ("http://127.0.0.10:" + port, "http://127.0.0.1.example:" + port, "http://1127.0.0.1:" + port):
        assert _proxy(s, t)[0] == 403
    assert stub.requests == []


def test_a_port_prefix_is_not_the_listed_port(start_serve, stub):
    port = stub.addr.split(":")[1]
    s = start_serve(allow_targets=["http://127.0.0.1:" + port])
    assert _proxy(s, "http://127.0.0.1:" + port + "0")[0] in (400, 403)   # 400 when it passes 65535
    assert _proxy(s, "http://127.0.0.1:" + port[:-1])[0] == 403
    assert stub.requests == []


@pytest.mark.parametrize("target", ["http://user@127.0.0.1:1", "http://127.0.0.1:1@192.0.2.7",
                                    "http://192.0.2.7@127.0.0.1:1", "http://user:pw@192.0.2.7"])
def test_a_target_with_user_info_is_refused_and_nothing_is_sent(start_serve, stub, target):
    s = start_serve(allow_targets=["http://192.0.2.7", "http://127.0.0.1:1"])
    st, _, body = _proxy(s, target)
    assert st == 400 and json.loads(body)["error"] == "bad_target"   # it never reaches the list
    assert stub.requests == []


def test_a_redirect_to_a_listed_target_is_still_refused(start_serve, stub, other):
    s = start_serve(allow_targets=["http://" + stub.addr, "http://" + other.addr], allowlist=OpenAllowlist())
    to = "http://%s/x" % other.addr
    st, _, body = _proxy(s, "http://" + stub.addr, "/__test/redirect?to=" + quote(to, safe=""))
    assert st == 502 and json.loads(body) == {"error": "redirect_refused"}
    assert other.requests == []


def test_a_redirect_to_a_target_outside_the_list_is_refused(start_serve, stub, other):
    s = start_serve(allow_targets=["http://" + stub.addr], allowlist=OpenAllowlist())
    to = "http://%s/x" % other.addr
    st, _, body = _proxy(s, "http://" + stub.addr, "/__test/redirect?to=" + quote(to, safe=""))
    assert st == 502 and json.loads(body) == {"error": "redirect_refused"}
    assert other.requests == [] and len(stub.requests) == 1


def test_the_target_check_comes_before_the_request_body_is_read(start_serve, stub):
    s = start_serve(allow_targets=["http://192.0.2.7"])
    h = {"X-Ttwui-Target": "http://" + stub.addr, "Content-Length": "5"}
    st, _, body = s.request("POST", "/proxy/kitchen/v1/chat/completions", h, b"{}")
    assert st == 403 and stub.requests == []


def test_the_request_check_itself_refuses_a_listed_host_and_port_with_another_scheme(start_serve, stub):
    # the handler, not only normalize_target: an https entry must not let an http request through
    s = start_serve(allow_targets=["https://" + stub.addr])
    target = "http://" + stub.addr
    st, _, body = _proxy(s, target)
    _refused_403(st, body, target)
    assert stub.requests == []


# ---- CISO PR 16 Low 2: the relay connects with the host that matched the list, not the raw one -----------------
import http.client


@pytest.fixture
def connects(monkeypatch):
    """The hosts the relay passes to HTTPConnection, except the test's own client (127.0.0.1)."""
    seen = []
    real = http.client.HTTPConnection

    class Recording(real):
        def __init__(self, host, *a, **kw):
            if host != "127.0.0.1":
                seen.append(host)
            super().__init__(host, *a, **kw)

    monkeypatch.setattr(http.client, "HTTPConnection", Recording)
    return seen


def test_a_trailing_dot_target_connects_to_the_listed_form(start_serve, stub, connects):
    port = stub.addr.split(":")[1]
    s = start_serve(allow_targets=["http://localhost:" + port])
    assert _proxy(s, "http://localhost.:" + port)[0] == 200
    assert connects == ["localhost"]


def test_an_upper_case_host_connects_to_the_listed_form(start_serve, stub, connects):
    port = stub.addr.split(":")[1]
    s = start_serve(allow_targets=["http://localhost:" + port])
    assert _proxy(s, "http://LocalHost:" + port)[0] == 200
    assert connects == ["localhost"]


def test_an_upper_case_ipv6_zone_connects_to_the_listed_form(start_serve, connects):
    s = start_serve(allow_targets=["http://[fe80::1%eth0]:9"])
    st, _, body = _proxy(s, "http://[FE80::1%ETH0]:9")
    assert st == 502 and json.loads(body) == {"error": "upstream_unreachable"}   # nothing listens there
    assert connects == ["fe80::1%eth0"]


# ---- CISO PR 16 Low 4: make_server itself refuses a non-loopback address with no list -------------------------
@pytest.mark.parametrize("host", ["0.0.0.0", "192.0.2.7", "::", "kitchen"])
def test_make_server_refuses_a_non_loopback_address_with_no_list(host):
    with pytest.raises(ValueError, match="allow_targets"):
        M.make_server("web", host, 0)
    with pytest.raises(ValueError, match="allow_targets"):
        M.make_server("web", host, 0, allow_targets=[])


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "::1"])
def test_make_server_on_loopback_needs_no_list(host):
    s = M.make_server("web", host, 0, log_stream=__import__("io").StringIO())
    try:
        assert s.allow_targets is None
    finally:
        s.server_close()
