import json
from urllib.parse import quote

import pytest

from tests.stub_device import KEY, StubDevice


@pytest.fixture
def other():
    s = StubDevice()
    s.addr = s.start()
    try:
        yield s
    finally:
        s.stop()


def _get(serve, stub, path, key=True):
    h = {"X-Ttwui-Target": "http://" + stub.addr}
    if key:
        h["Authorization"] = "Bearer " + KEY
    return serve.request("GET", "/proxy/kitchen" + path, h)


def _chain(n):
    loc = "/v1/models"
    for _ in range(n):
        loc = "/__test/redirect?to=" + quote(loc, safe="")
    return loc


def _refused(st, body):
    assert st == 502 and json.loads(body) == {"error": "redirect_refused"}


def test_same_host_redirect_is_followed(serve, stub):
    st, _, body = _get(serve, stub, "/api/v1/models")
    assert st == 200 and json.loads(body)["models"]
    assert [r["path"] for r in stub.requests] == ["/api/v1/models", "/api/v1/models/"]
    assert all(r["had_auth"] for r in stub.requests)


def test_three_hops_are_followed(serve, stub):
    st, _, body = _get(serve, stub, _chain(3))
    assert st == 200 and json.loads(body)["object"] == "list"


def test_other_host_redirect_with_key_is_refused(serve, stub, other):
    to = "http://localhost:%s/x" % other.addr.split(":")[1]
    st, _, body = _get(serve, stub, "/__test/redirect?to=" + quote(to, safe=""))
    _refused(st, body)
    assert other.requests == []


def test_other_port_counts_as_other_host(serve, stub, other):
    to = "http://%s/x" % other.addr   # same host name, other port
    st, _, body = _get(serve, stub, "/__test/redirect?to=" + quote(to, safe=""))
    _refused(st, body)
    assert other.requests == []


def test_other_scheme_is_refused(serve, stub):
    to = "https://%s/x" % stub.addr
    st, _, body = _get(serve, stub, "/__test/redirect?to=" + quote(to, safe=""))
    _refused(st, body)
    assert len(stub.requests) == 1


def test_user_part_in_location_is_refused(serve, stub):
    to = "http://user@%s/x" % stub.addr
    st, _, body = _get(serve, stub, "/__test/redirect?to=" + quote(to, safe=""))
    _refused(st, body)


def test_more_than_three_hops_is_refused(serve, stub):
    st, _, body = _get(serve, stub, _chain(4))
    _refused(st, body)


def test_redirect_without_key_is_passed_through(serve, stub, other):
    to = "http://%s/x" % other.addr
    st, h, _ = _get(serve, stub, "/__test/redirect?to=" + quote(to, safe=""), key=False)
    assert st == 302 and h["Location"] == to
    assert other.requests == [] and len(stub.requests) == 1
