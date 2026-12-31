"""The device key travels in X-Ttwui-Device-Auth, with or without a page password.

On /proxy/ the server drops any client Authorization (it may hold the page password),
sets Authorization from X-Ttwui-Device-Auth, and forwards no X-Ttwui-Device-Auth.
"""
import base64
import json

import pytest

from tests.py.conftest import OpenAllowlist
from tests.stub_device import KEY

PASSWORD = "test-password-1"
MARKER = "MARKER-DEVKEY-0000"
BASIC = "Basic " + base64.b64encode(b"u:" + PASSWORD.encode()).decode()
MODELS = "/proxy/kitchen/v1/models"


def _h(stub, **extra):
    h = {"X-Ttwui-Target": "http://" + stub.addr}
    h.update(extra)
    return h


@pytest.fixture(params=["no password", "password"])
def served(request, start_serve):
    if request.param == "password":
        return start_serve(password=PASSWORD), {"Authorization": BASIC}
    return start_serve(), {}


def test_the_key_in_the_device_header_reaches_the_device_as_authorization(served, stub):
    s, page = served
    h = _h(stub, **page)
    h["X-Ttwui-Device-Auth"] = "Bearer " + KEY
    st, _, _ = s.request("GET", MODELS, h)
    assert st == 200
    assert stub.last_auth == "Bearer " + KEY


def test_the_device_never_sees_the_page_password(served, stub):
    s, page = served
    h = _h(stub, **page)
    h["X-Ttwui-Device-Auth"] = "Bearer " + KEY
    s.request("GET", MODELS, h)
    seen = json.dumps(stub.last_headers)
    assert PASSWORD not in seen and base64.b64encode(b"u:" + PASSWORD.encode()).decode() not in seen


def test_the_device_gets_no_device_auth_header(served, stub):
    s, page = served
    h = _h(stub, **page)
    h["X-Ttwui-Device-Auth"] = "Bearer " + KEY
    s.request("GET", MODELS, h)
    assert "x-ttwui-device-auth" not in stub.last_headers
    assert "x-ttwui-target" not in stub.last_headers


def test_a_client_authorization_without_the_device_header_reaches_the_device_as_nothing(served, stub):
    s, page = served
    h = _h(stub, **page)
    h["Authorization"] = page.get("Authorization", "Bearer " + KEY)   # a client Authorization, no device header
    s.request("GET", MODELS, h)
    assert stub.last_auth is None
    assert stub.requests[-1]["had_auth"] is False


def test_a_device_header_that_is_not_a_bearer_value_is_not_forwarded(served, stub):
    s, page = served
    for bad in ("Basic abc", KEY, "Bearer", ""):
        h = _h(stub, **page)
        h["X-Ttwui-Device-Auth"] = bad
        s.request("GET", MODELS, h)
        assert stub.last_auth is None, bad


def test_the_device_key_is_in_no_log_line_and_no_response(start_serve, stub, capfd):
    s = start_serve(password=PASSWORD)
    h = _h(stub, Authorization=BASIC)
    h["X-Ttwui-Device-Auth"] = "Bearer " + MARKER
    st, headers, body = s.request("GET", MODELS, h)
    s.request("GET", "/proxy/kitchen/v1/models?x=1", h)
    s.request("GET", "/proxy/kitchen/not-allowed", h)
    s.request("GET", "/proxy/Bad.id/v1/models", h)
    out, err = capfd.readouterr()
    everything = s.log.getvalue() + out + err
    assert MARKER not in everything
    assert MARKER not in body.decode("latin-1") and MARKER not in json.dumps(dict(headers))
    assert PASSWORD not in everything


def test_the_device_key_is_not_sent_back_in_an_error_answer(start_serve, capfd):
    s = start_serve()
    h = {"X-Ttwui-Target": "http://127.0.0.1:1", "X-Ttwui-Device-Auth": "Bearer " + MARKER}
    st, headers, body = s.request("GET", MODELS, h)     # nothing listens there: 502
    assert st == 502
    out, err = capfd.readouterr()
    assert MARKER not in body.decode("latin-1") + s.log.getvalue() + out + err


def test_a_redirect_hop_keeps_the_key_header_rule(start_serve, stub):
    s = start_serve(allowlist=OpenAllowlist())
    h = _h(stub)
    h["X-Ttwui-Device-Auth"] = "Bearer " + KEY
    st, _, _ = s.request("GET", "/proxy/kitchen/__test/redirect?to=/v1/models", h)
    assert st == 200
    assert stub.last_auth == "Bearer " + KEY
