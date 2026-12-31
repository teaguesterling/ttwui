import http.client
import json
import threading
import time

from tests.stub_device import KEY


def _hdr(stub, **extra):
    h = {"X-Ttwui-Target": "http://" + stub.addr, "X-Ttwui-Device-Auth": "Bearer " + KEY}
    h.update(extra)
    return h


def test_serves_index_file(serve):
    st, h, body = serve.request("GET", "/")
    assert st == 200 and b"<title>ttwui</title>" in body
    assert h["Content-Type"].startswith("text/html")


def test_static_path_cannot_escape(serve):
    for p in ("/../bin/ttwui-serve", "/%2e%2e/bin/ttwui-serve", "/..%2fbin/ttwui-serve"):
        st, _, body = serve.request("GET", p)
        assert st == 404 and b"ttwui_serve" not in body and b"make_server" not in body, p


def test_proxy_probe_answers(serve):
    st, _, body = serve.request("GET", "/proxy/")
    assert st == 200 and json.loads(body) == {"ttwui_serve": "ok"}


def test_forwards_get_with_authorization_unchanged(serve, stub):
    st, _, body = serve.request("GET", "/proxy/kitchen/v1/models", _hdr(stub))
    assert st == 200 and json.loads(body)["object"] == "list"
    assert stub.last_auth == "Bearer test-key-kitchen-0000"


def test_forwards_post_and_streams(serve, stub):
    # stall/model sends one event, then blocks until release_slow()
    body = json.dumps({"model": "stall/model", "stream": True, "messages": []})
    c = serve.conn()
    c.request("POST", "/proxy/kitchen/v1/chat/completions", body=body,
              headers=_hdr(stub, **{"Content-Type": "application/json"}))
    r = c.getresponse()
    assert r.status == 200 and r.getheader("Content-Type") == "text/event-stream"
    first = r.fp.readline()           # arrives while the stub is still blocked
    assert first.startswith(b"data: ") and b'"hi"' in first
    assert not stub._slow.is_set()
    stub.release_slow()
    rest = r.read()
    assert b"[DONE]" in rest
    c.close()


def test_bad_backend_id_is_400(serve, stub):
    for bid in ("bad%20id", "a" * 65, "x.y"):
        st, _, _ = serve.request("GET", "/proxy/%s/v1/models" % bid, _hdr(stub))
        assert st == 400, bid
    assert stub.requests == []
