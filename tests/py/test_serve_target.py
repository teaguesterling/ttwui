import json

import pytest

from tests.py.conftest import serve_module
from tests.stub_device import KEY

M = serve_module()

ACCEPTED = {
    "http-name": ("http://kitchen", ("http", "kitchen", 80)),
    "https-port": ("https://kitchen:8443", ("https", "kitchen", 8443)),
    "ipv4-port": ("http://127.0.0.1:8080", ("http", "127.0.0.1", 8080)),
    "ipv6-port": ("http://[::1]:80", ("http", "::1", 80)),
    "ipv6-zone": ("http://[fe80::1%eth0]:80", ("http", "fe80::1%eth0", 80)),
    "https-default-port": ("https://kitchen", ("https", "kitchen", 443)),
}

REJECTED = {
    "missing": None,
    "empty": "",
    "no-scheme": "kitchen",
    "empty-scheme": "//kitchen",
    "ftp": "ftp://kitchen",
    "upper-scheme": "HTTP://kitchen",
    "no-host": "http://",
    "user": "http://user@kitchen",
    "user-password": "http://user:pw@kitchen",
    "trailing-slash": "http://kitchen/",
    "path": "http://kitchen/v1",
    "query": "http://kitchen?x=1",
    "fragment": "http://kitchen#x",
    "port-zero": "http://kitchen:0",
    "port-65536": "http://kitchen:65536",
    "port-letters": "http://kitchen:80a",
    "port-empty": "http://kitchen:",
    "two-targets": "http://kitchen, http://other",
    "space": "http://kit chen",
    "crlf": "http://kitchen\r\nX-Evil: 1",
    "backslash-at": "http://kitchen\\@evil",
    "open-bracket": "http://[::1",
    "bad-v6": "http://[zzz]",
    "bad-v6-zone": "http://[fe80::1%e th]:80",
    "trailing-newline": "http://kitchen\n",
    "too-long": "http://" + "a" * 250,
}


@pytest.mark.parametrize("value,expected", ACCEPTED.values(), ids=ACCEPTED.keys())
def test_accepts(value, expected):
    assert M.parse_target(value) == expected


@pytest.mark.parametrize("value", REJECTED.values(), ids=REJECTED.keys())
def test_rejects(value):
    with pytest.raises(M.BadTarget):
        M.parse_target(value)


def test_proxy_rejects_before_connecting(serve, stub):
    for bad in ("http://kitchen/v1", "ftp://" + stub.addr, "HTTP://" + stub.addr):
        st, _, body = serve.request("GET", "/proxy/kitchen/v1/models",
                                    {"X-Ttwui-Target": bad, "X-Ttwui-Device-Auth": "Bearer " + KEY})
        assert st == 400 and json.loads(body)["error"] == "bad_target", bad
        assert "reason" in json.loads(body)
    st, _, body = serve.request("GET", "/proxy/kitchen/v1/models", {"X-Ttwui-Device-Auth": "Bearer " + KEY})
    assert st == 400 and json.loads(body)["error"] == "bad_target"
    assert stub.requests == []
